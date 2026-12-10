// The committed activity log is the outbox. Telegram delivery never runs in a
// retryable business transaction and never changes the submitted console.
const reviewKinds = ['console_created', 'console_resubmitted'];
const leaseMilliseconds = 30_000;
const bodyPath = '/crm/';
const revisionSql = 'INSERT INTO crm_revision(id,version) VALUES(1,1) ON CONFLICT(id) DO UPDATE SET version=version+1';
const failureCodes = new Set([
  'telegram_bad_request', 'telegram_unauthorized', 'telegram_forbidden', 'telegram_rate_limited',
  'telegram_unavailable', 'telegram_response_invalid', 'telegram_network_failure', 'telegram_timeout',
  'telegram_chat_not_found', 'telegram_bot_not_member', 'telegram_send_forbidden'
]);

// Only this fixed vocabulary can cross the API boundary. Raw Telegram errors
// can contain identifiers or token-bearing URLs and must never be returned.
export function telegramFailureCode(value) {
  return failureCodes.has(value) ? value : 'telegram_response_invalid';
}

export function telegramNotificationConfig(env = {}) {
  if (env.AUREON_MAINTENANCE === '1' || env.AUREON_MIGRATION_FREEZE === '1') return null;
  const token = typeof env.AUREON_TELEGRAM_BOT_TOKEN === 'string' ? env.AUREON_TELEGRAM_BOT_TOKEN.trim() : '';
  const chatId = typeof env.AUREON_TELEGRAM_CHAT_ID === 'string' ? env.AUREON_TELEGRAM_CHAT_ID.trim() : '';
  const startedAt = env.AUREON_TELEGRAM_STARTED_AT;
  const address = env.AUREON_TELEGRAM_PLATFORM_ORIGIN;
  if (!/^[1-9]\d{4,15}:[A-Za-z0-9_-]{20,200}$/.test(token)
    || !/^-?[1-9]\d{0,18}$/.test(chatId) || !Number.isSafeInteger(Number(chatId))
    || typeof startedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(startedAt)
    || !Number.isFinite(Date.parse(startedAt)) || new Date(startedAt).toISOString() !== startedAt
    || typeof address !== 'string' || address.length > 1024) return null;
  let url;
  try { url = new URL(address); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.hostname.includes('*')
    || ![url.origin, `${url.origin}/`].includes(address)) return null;
  return { token, chatId, startedAt, origin: url.origin };
}

function field(value, maximum) {
  const plain = Array.from(String(value ?? '').replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim()).slice(0, maximum).join('') || 'Не вказано';
  return plain.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

export function telegramReviewMessage(row, config) {
  const stamp = new Date(row.event_at);
  const submitted = Number.isFinite(stamp.getTime())
    ? new Intl.DateTimeFormat('uk-UA', { timeZone: 'Europe/Kyiv', dateStyle: 'short', timeStyle: 'short' }).format(stamp)
    : 'Не вказано';
  const params = new URLSearchParams({ console: String(row.console_id), tab: 'overview' });
  const text = [
    '<b>AUREON · CONSOLE REVIEW</b>',
    `🟢 <b>${row.kind === 'console_resubmitted' ? 'Консоль повторно на перевірці' : 'Нова консоль на перевірку'}</b>`,
    '',
    `<b>${field(row.console_name, 250)}</b>`,
    `Клієнт · ${field(row.client_name, 150)}`,
    '',
    '<b>Деталі заявки</b>',
    `Співпраця · ${row.deal_type === 'rent' ? 'Оренда' : 'Купівля'}`,
    ...(row.account_type_provided !== 0 && ['personal', 'organization'].includes(row.account_type)
      ? [`Тип акаунту · ${row.account_type === 'organization' ? 'Організація' : 'Фізична особа'}`] : []),
    ...(typeof row.country === 'string' && row.country.trim() ? [`Країна · ${field(row.country, 80)}`] : []),
    '',
    '<b>Статус подання</b> · <code>Account Review</code>',
    `Подано · ${submitted} (Київ)`
  ].join('\n');
  return {
    chat_id: config.chatId, text, parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    reply_markup: { inline_keyboard: [[{ text: 'Відкрити консоль →', url: `${config.origin}${bodyPath}#consoles?${params}` }]] }
  };
}

function retryDelay(attempt, result) {
  const base = ['telegram_unauthorized', 'telegram_forbidden', 'telegram_bad_request', 'telegram_chat_not_found',
    'telegram_bot_not_member', 'telegram_send_forbidden'].includes(result.code)
    ? 30 * 60_000 : Math.min(60 * 60_000, 30_000 * 2 ** Math.min(7, Math.max(0, attempt - 1)));
  return Math.max(base, result.retryAfterMilliseconds || 0);
}

async function send(config, message, fetchImpl, timeoutMilliseconds) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMilliseconds);
  try {
    const response = await fetchImpl(`https://api.telegram.org/bot${config.token}/sendMessage`, {
      method: 'POST', redirect: 'error', signal: controller.signal,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(message)
    });
    let payload;
    try { payload = await response.json(); } catch { return { ok: false, code: 'telegram_response_invalid' }; }
    if (response.ok && payload?.ok === true && Number.isSafeInteger(payload.result?.message_id) && payload.result.message_id >= 0) {
      return { ok: true, messageId: payload.result.message_id };
    }
    const status = Number.isInteger(payload?.error_code) ? payload.error_code : response.status;
    const codes = { 400: 'telegram_bad_request', 401: 'telegram_unauthorized', 403: 'telegram_forbidden', 429: 'telegram_rate_limited' };
    let code = codes[status] || (status >= 500 ? 'telegram_unavailable' : 'telegram_response_invalid');
    const description = typeof payload?.description === 'string' ? payload.description.toLowerCase() : '';
    if (status === 400 && description === 'bad request: chat not found') code = 'telegram_chat_not_found';
    if (status === 403 && ['forbidden: bot is not a member of the channel chat',
      'forbidden: bot was kicked from the channel chat', 'forbidden: bot was kicked from the supergroup chat',
      'forbidden: bot is not a member of the supergroup chat'].includes(description)) code = 'telegram_bot_not_member';
    if ([400, 403].includes(status) && ['bad request: not enough rights to send text messages to the chat',
      'forbidden: bot cannot send messages to the chat', 'forbidden: bot is not an administrator in the channel chat',
      'bad request: chat_write_forbidden'].includes(description)) code = 'telegram_send_forbidden';
    const seconds = payload?.parameters?.retry_after;
    const retryAfterMilliseconds = status === 429 && Number.isSafeInteger(seconds) && seconds > 0
      && Number.isSafeInteger(seconds * 1000) ? seconds * 1000 : 0;
    return { ok: false, code, retryAfterMilliseconds };
  } catch {
    // Fetch errors can contain the token-bearing URL. Never propagate or log
    // the original exception, response payload, message or request URL.
    return { ok: false, code: controller.signal.aborted ? 'telegram_timeout' : 'telegram_network_failure' };
  } finally { clearTimeout(timer); }
}

export function createTelegramNotificationDrain({ fetchImpl = globalThis.fetch, now = Date.now, timeoutMilliseconds = 5000 } = {}) {
  return async function drainTelegramNotifications(env = {}, { limit = 3 } = {}) {
    const config = telegramNotificationConfig(env);
    const summary = { enabled: Boolean(config), sent: 0, deferred: 0 };
    if (!config) return summary;
    if (typeof env.DB?.prepare !== 'function' || typeof env.DB?.batch !== 'function') return { ...summary, error: 'notification_storage_unavailable' };
    const batchSize = Math.max(1, Math.min(3, Number.isInteger(limit) ? limit : 3));
    try {
      const db = env.DB.withSession ? env.DB.withSession('first-primary') : env.DB;
      const rows = (await db.prepare(`SELECT a.id AS event_id,a.kind,a.created_at AS event_at,
        c.id AS console_id,c.name AS console_name,c.country,c.account_type,c.account_type_provided,c.deal_type,client.name AS client_name
        FROM activity a JOIN consoles c ON c.id=a.console_id AND c.client_id=a.client_id
        JOIN users client ON client.id=a.client_id JOIN users actor ON actor.id=a.actor_id
        LEFT JOIN telegram_notification_deliveries d ON d.activity_id=a.id
        WHERE a.kind IN (?,?) AND a.created_at>=? AND client.is_demo=0 AND actor.is_demo=0
          AND (d.activity_id IS NULL OR (d.state<>'sent' AND d.next_attempt_at<=? AND d.lease_expires_at<=?))
        ORDER BY a.created_at,a.id LIMIT ?`).bind(...reviewKinds, config.startedAt, now(), now(), batchSize).all()).results;
      for (const row of rows) {
        const claimedAt = now();
        const lease = crypto.randomUUID();
        const stamp = new Date(claimedAt).toISOString();
        const results = await db.batch([
          db.prepare(`INSERT INTO telegram_notification_deliveries
            (activity_id,state,attempt_count,lease_token,lease_expires_at,next_attempt_at,created_at,updated_at)
            VALUES (?,'sending',1,?,?,0,?,?)
            ON CONFLICT(activity_id) DO UPDATE SET state='sending',attempt_count=attempt_count+1,
              lease_token=excluded.lease_token,lease_expires_at=excluded.lease_expires_at,updated_at=excluded.updated_at
            WHERE telegram_notification_deliveries.state<>'sent'
              AND telegram_notification_deliveries.next_attempt_at<=? AND telegram_notification_deliveries.lease_expires_at<=?
            RETURNING attempt_count`).bind(row.event_id, lease, claimedAt + leaseMilliseconds, stamp, stamp, claimedAt, claimedAt),
          db.prepare(revisionSql)
        ]);
        const claimed = results[0]?.results?.[0];
        if (!claimed) continue;
        const result = await send(config, telegramReviewMessage(row, config), fetchImpl, timeoutMilliseconds);
        const finishedAt = now();
        const finishedStamp = new Date(finishedAt).toISOString();
        const statement = result.ok
          ? db.prepare(`UPDATE telegram_notification_deliveries SET state='sent',sent_at=?,telegram_message_id=?,
              lease_token=NULL,lease_expires_at=0,last_error_code='',updated_at=?
              WHERE activity_id=? AND state='sending' AND lease_token=?`)
            .bind(finishedStamp, result.messageId, finishedStamp, row.event_id, lease)
          : db.prepare(`UPDATE telegram_notification_deliveries SET state='retry',next_attempt_at=?,
              lease_token=NULL,lease_expires_at=0,last_error_code=?,updated_at=?
              WHERE activity_id=? AND state='sending' AND lease_token=?`)
            .bind(finishedAt + retryDelay(claimed.attempt_count, result), result.code, finishedStamp, row.event_id, lease);
        const [written] = await db.batch([statement, db.prepare(revisionSql)]);
        if (result.ok && written.meta?.changes) summary.sent += 1;
        else summary.deferred += 1;
      }
      return summary;
    } catch {
      // Submission remains committed. A scheduled invocation can recover any
      // unfinished claim after its lease expires; no client record is changed.
      return { ...summary, error: 'notification_storage_unavailable' };
    }
  };
}

// An authenticated, explicitly allowlisted administrator can verify the actual
// bot/channel without creating a fake client, console or activity event.
export function createTelegramConnectionTest({ fetchImpl = globalThis.fetch, timeoutMilliseconds = 5000 } = {}) {
  return async function testTelegramConnection(env = {}) {
    const config = telegramNotificationConfig(env);
    if (!config) return { status: 'notconfigured' };
    const result = await send(config, {
      chat_id: config.chatId, parse_mode: 'HTML',
      text: [
        '<b>AUREON · CONSOLE REVIEW</b>',
        '🟢 <b>Telegram підключено</b>',
        '',
        'Це тестове сповіщення.',
        'Нові та повторно подані консолі надходитимуть у цей приватний канал команди.',
        '',
        '<b>У кожній заявці</b>',
        'Консоль і клієнт · деталі співпраці · статус і час подання.',
        '',
        'Перевірка й рішення щодо заявок — в Aureon Platform.'
      ].join('\n'),
      link_preview_options: { is_disabled: true },
      reply_markup: { inline_keyboard: [[{ text: 'Відкрити Aureon Platform →', url: `${config.origin}${bodyPath}` }]] }
    }, fetchImpl, timeoutMilliseconds);
    return result.ok ? { status: 'sent' } : { status: 'failed', errorCode: telegramFailureCode(result.code) };
  };
}
