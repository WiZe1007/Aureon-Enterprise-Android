import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import { createHmac } from 'node:crypto';
import { createTelegramNotificationDrain, createTelegramConnectionTest, telegramFailureCode, telegramNotificationConfig, telegramReviewMessage } from '../server/telegram-notifications.mjs';
import { createCloudflareApiWorker } from '../../cloudflare/api-worker.mjs';
import { createWorkerApi } from '../server/worker-api.mjs';
import { D1StoreAdapter } from '../server/worker-db.mjs';
import { digest } from '../server/worker-security.mjs';

const schema = await readFile(new URL('../../drizzle/0000_aureon.sql', import.meta.url), 'utf8');
const migration = await readFile(new URL('../../cloudflare/migrations/telegram-notifications.sql', import.meta.url), 'utf8');
const origin = 'https://platform.aureon.example';
const token = '123456789:local_test_token_not_a_real_secret_12345';
const stamp = '2026-12-10T10:00:00.000Z';
test('Cloudflare deployment opts into the redirect rejection mode required by Telegram delivery', async () => {
  for (const file of ['../../cloudflare/wrangler-api.toml', '../../cloudflare/wrangler-api.toml.template']) {
    const config = await readFile(new URL(file, import.meta.url), 'utf8');
    const flags = config.match(/^compatibility_flags\s*=\s*\[([^\]]*)\]/m)?.[1];
    assert.match(flags || '', /"fetch_redirect_error"/);
  }
});
const settings = {
  AUREON_TELEGRAM_BOT_TOKEN: token, AUREON_TELEGRAM_CHAT_ID: '-1001234567890',
  AUREON_TELEGRAM_STARTED_AT: stamp, AUREON_TELEGRAM_PLATFORM_ORIGIN: origin
};

class Statement {
  constructor(db, sql, values = []) { Object.assign(this, { db, sql, values }); }
  bind(...values) { return new Statement(this.db, this.sql, values); }
  async first() { return this.db.sqlite.prepare(this.sql).get(...this.values) || null; }
  async all() { return this.execute(); }
  execute() {
    const statement = this.db.sqlite.prepare(this.sql);
    if (statement.columns().length) {
      const results = statement.all(...this.values).map(row => ({ ...row }));
      const changes = /^(?:SELECT|PRAGMA)\b/i.test(this.sql.trim()) ? 0
        : Number(this.db.sqlite.prepare('SELECT changes() AS count').get().count);
      return { success: true, results, meta: { changes } };
    }
    return { success: true, results: [], meta: { changes: Number(statement.run(...this.values).changes) } };
  }
}
class D1 {
  constructor() {
    this.sqlite = new DatabaseSync(':memory:');
    this.sqlite.exec(`PRAGMA foreign_keys=ON; ${schema} ${migration}`);
  }
  withSession() { return this; }
  prepare(sql) { return new Statement(this, sql); }
  async batch(statements) {
    this.sqlite.exec('BEGIN IMMEDIATE');
    try { const results = statements.map(statement => statement.execute()); this.sqlite.exec('COMMIT'); return results; }
    catch (error) { this.sqlite.exec('ROLLBACK'); throw error; }
  }
}
function database(t) {
  const DB = new D1(); t.after(() => DB.sqlite.close());
  for (const [id, role, demo] of [['client', 'client', 0], ['team', 'team', 0], ['admin', 'team', 0], ['demo-client', 'client', 1], ['demo-team', 'team', 1]]) {
    DB.sqlite.prepare('INSERT INTO users(id,role,name,email,password_hash,is_demo,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(id, role, id === 'client' ? 'Partner <Team>' : id, `${id}@example.test`, 'unused-local-test-hash', demo, stamp);
  }
  return DB;
}
function event(DB, { id = 'event-1', consoleId = `console-${id}`, client = 'client', actor = client, kind = 'console_created', createdAt = stamp, name = 'Studio <Android>' } = {}) {
  DB.sqlite.prepare(`INSERT INTO consoles(id,client_id,name,account_email,country,account_type,deal_type,status,price_period,submitted_at,updated_at)
    VALUES(?,?,?,?,?,'organization','rent','account_review','weekly',?,?)`).run(consoleId, client, name, 'never-send-this@example.test', 'Україна', createdAt, createdAt);
  DB.sqlite.prepare('INSERT INTO activity(id,client_id,console_id,actor_id,kind,message,created_at) VALUES(?,?,?,?,?,?,?)')
    .run(id, client, consoleId, actor, kind, 'A committed activity event.', createdAt);
}
const success = id => Response.json({ ok: true, result: { message_id: id } });

test('unconfigured, invalid and maintenance settings do not query storage or call Telegram', async () => {
  const drain = createTelegramNotificationDrain({ fetchImpl() { assert.fail('No Telegram call is allowed'); } });
  const DB = { prepare() { assert.fail('No storage query is allowed'); }, batch() { assert.fail('No storage write is allowed'); } };
  for (const changes of [
    { AUREON_TELEGRAM_BOT_TOKEN: '' }, { AUREON_TELEGRAM_CHAT_ID: '' }, { AUREON_TELEGRAM_CHAT_ID: '0' },
    { AUREON_TELEGRAM_STARTED_AT: '' }, { AUREON_TELEGRAM_STARTED_AT: '2026-02-30T10:00:00.000Z' },
    { AUREON_TELEGRAM_PLATFORM_ORIGIN: 'https://user:secret@attacker.test' },
    { AUREON_TELEGRAM_PLATFORM_ORIGIN: 'http://platform.test' },
    { AUREON_TELEGRAM_PLATFORM_ORIGIN: `${origin}/untrusted` },
    { AUREON_MAINTENANCE: '1' }, { AUREON_MIGRATION_FREEZE: '1' }
  ]) assert.deepEqual(await drain({ ...settings, DB, ...changes }), { enabled: false, sent: 0, deferred: 0 });
});

test('messages escape untrusted fields, bound their length and use only the configured deep-link origin', () => {
  const message = telegramReviewMessage({
    console_id: '../?x=<malicious>&foo', kind: 'console_resubmitted', event_at: stamp,
    console_name: '<script>&"'.repeat(10000), client_name: '<a href="https://attacker.test">Name</a>'.repeat(1000),
    country: '"<&'.repeat(1000), account_type: 'organization', deal_type: 'rent',
    password: 'not-a-real-google-secret', account_email: 'never-share@example.test', recipient: 'private-payment-address'
  }, telegramNotificationConfig(settings));
  assert.ok(message.text.length < 4096);
  assert.match(message.text, /^<b>AUREON · CONSOLE REVIEW<\/b>\n🟢 <b>/);
  assert.match(message.text, /<code>Account Review<\/code>/);
  assert.match(message.text, /повторно/);
  assert.match(message.text, /&lt;script&gt;/);
  assert.doesNotMatch(message.text, /<script>|<a href=/);
  assert.doesNotMatch(JSON.stringify(message), /not-a-real-google-secret|never-share|private-payment-address/);
  const link = new URL(message.reply_markup.inline_keyboard[0][0].url);
  assert.equal(link.origin, origin);
  assert.equal(link.pathname, '/crm/');
  assert.equal(new URLSearchParams(link.hash.split('?')[1]).get('console'), '../?x=<malicious>&foo');
  assert.deepEqual(message.link_preview_options, { is_disabled: true });
});

test('minimal submissions do not invent account type or country in review messages', () => {
  const base = { console_id: 'minimal-console', console_name: 'Console submission',
    client_name: 'Partner', kind: 'console_created', event_at: stamp, deal_type: 'rent' };
  for (const account_type of ['', null, undefined, 'unknown']) {
    const message = telegramReviewMessage({ ...base, account_type, country: '' }, telegramNotificationConfig(settings));
    assert.match(message.text, /Співпраця · Оренда/);
    assert.match(message.text, /<code>Account Review<\/code>/);
    assert.doesNotMatch(message.text, /Тип акаунту|Фізична особа|Організація|Країна/);
  }
  const omitted = telegramReviewMessage({ ...base, account_type: 'personal', account_type_provided: 0, country: '' }, telegramNotificationConfig(settings));
  assert.doesNotMatch(omitted.text, /Тип акаунту|Фізична особа|Країна/);
  const known = telegramReviewMessage({ ...base, account_type: 'organization', country: 'Україна' }, telegramNotificationConfig(settings));
  assert.match(known.text, /Тип акаунту · Організація/);
  assert.match(known.text, /Країна · Україна/);
});

test('committed review events deliver once across workers and respect activation, demo and event filters', async t => {
  const DB = database(t);
  event(DB);
  event(DB, { id: 'resubmit', kind: 'console_resubmitted' });
  event(DB, { id: 'old', createdAt: '2026-12-09T12:00:00.000Z' });
  event(DB, { id: 'edit', kind: 'console_updated' });
  event(DB, { id: 'demo-owner', client: 'demo-client' });
  event(DB, { id: 'demo-actor', actor: 'demo-team' });
  const sent = [];
  const drain = createTelegramNotificationDrain({ now: () => Date.parse(stamp) + 1000, fetchImpl: async (url, options) => {
    assert.equal(url, `https://api.telegram.org/bot${token}/sendMessage`);
    assert.equal(options.redirect, 'error');
    const message = JSON.parse(options.body); sent.push(message);
    assert.equal(message.chat_id, settings.AUREON_TELEGRAM_CHAT_ID);
    assert.match(message.text, /Partner &lt;Team&gt;/);
    assert.doesNotMatch(options.body, /never-send-this|password_hash/);
    return success(sent.length);
  } });
  assert.deepEqual(await drain({ ...settings, DB }), { enabled: true, sent: 2, deferred: 0 });
  const restarted = createTelegramNotificationDrain({ now: () => Date.parse(stamp) + 120000, fetchImpl() { assert.fail('Sent receipts survive a new worker'); } });
  assert.equal((await restarted({ ...settings, DB })).sent, 0);
  assert.equal(sent.length, 2);
  assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM telegram_notification_deliveries WHERE state='sent'").get().count, 2);
  assert.equal(DB.sqlite.prepare('SELECT version FROM crm_revision WHERE id=1').get().version, 4);
  assert.equal(DB.sqlite.prepare('SELECT COUNT(*) AS count FROM consoles').get().count, 6);
});

test('concurrent drains claim a review event atomically and cannot send it twice', async t => {
  const DB = database(t); event(DB);
  let calls = 0;
  const drain = createTelegramNotificationDrain({ now: () => Date.parse(stamp) + 1000, fetchImpl: async () => { calls++; return success(1); } });
  const results = await Promise.all([drain({ ...settings, DB }), drain({ ...settings, DB })]);
  assert.equal(calls, 1);
  assert.equal(results.reduce((count, result) => count + result.sent, 0), 1);
  assert.equal(DB.sqlite.prepare('SELECT attempt_count FROM telegram_notification_deliveries').get().attempt_count, 1);
});

test('rate limits and network failures retain the event and retry only after the persisted deadline', async t => {
  const DB = database(t); event(DB);
  let clock = Date.parse(stamp) + 1000;
  let calls = 0;
  const drain = createTelegramNotificationDrain({ now: () => clock, fetchImpl: async () => {
    calls++;
    if (calls === 1) return Response.json({ ok: false, error_code: 429, parameters: { retry_after: 180 }, description: 'Do not store this raw response' }, { status: 429 });
    if (calls === 2) throw new Error(`Private fetch URL https://api.telegram.org/bot${token}/sendMessage`);
    return success(77);
  } });
  assert.equal((await drain({ ...settings, DB })).deferred, 1);
  let row = DB.sqlite.prepare('SELECT * FROM telegram_notification_deliveries').get();
  assert.equal(row.state, 'retry'); assert.equal(row.next_attempt_at, clock + 180000);
  assert.equal(row.last_error_code, 'telegram_rate_limited');
  assert.equal((await drain({ ...settings, DB })).sent, 0); assert.equal(calls, 1);
  clock += 180001;
  const failed = await drain({ ...settings, DB });
  assert.equal(failed.deferred, 1);
  row = DB.sqlite.prepare('SELECT * FROM telegram_notification_deliveries').get();
  assert.equal(row.last_error_code, 'telegram_network_failure');
  assert.doesNotMatch(JSON.stringify(row), /Private fetch URL|Do not store|local_test_token/);
  clock = row.next_attempt_at + 1;
  assert.equal((await drain({ ...settings, DB })).sent, 1);
  assert.equal(DB.sqlite.prepare('SELECT telegram_message_id FROM telegram_notification_deliveries').get().telegram_message_id, 77);
});

test('expired claims recover after a worker interruption, while active leases and small batches stay bounded', async t => {
  const DB = database(t); event(DB);
  let clock = Date.parse(stamp) + 1000;
  DB.sqlite.prepare(`INSERT INTO telegram_notification_deliveries(activity_id,state,attempt_count,lease_token,lease_expires_at,next_attempt_at,created_at,updated_at)
    VALUES('event-1','sending',1,'interrupted',?,0,?,?)`).run(clock + 30000, stamp, stamp);
  let calls = 0;
  const drain = createTelegramNotificationDrain({ now: () => clock, fetchImpl: async () => { calls++; return success(calls); } });
  assert.equal((await drain({ ...settings, DB })).sent, 0);
  clock += 30001;
  assert.equal((await drain({ ...settings, DB })).sent, 1);
  assert.equal(DB.sqlite.prepare('SELECT attempt_count FROM telegram_notification_deliveries').get().attempt_count, 2);
  for (let index = 0; index < 7; index++) event(DB, { id: `batch-${index}` });
  assert.equal((await drain({ ...settings, DB }, { limit: 100 })).sent, 3);
  assert.equal(calls, 4);
});

test('missing notification schema and a timed out Telegram call cannot alter console records', async t => {
  const DB = database(t); event(DB);
  const before = DB.sqlite.prepare('SELECT * FROM consoles').all();
  const drain = createTelegramNotificationDrain({ now: () => Date.parse(stamp) + 1000, timeoutMilliseconds: 5,
    fetchImpl: async (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('private-token-bearing-network-error')), { once: true });
    }) });
  assert.equal((await drain({ ...settings, DB })).deferred, 1);
  assert.equal(DB.sqlite.prepare('SELECT last_error_code FROM telegram_notification_deliveries').get().last_error_code, 'telegram_timeout');
  assert.deepEqual(DB.sqlite.prepare('SELECT * FROM consoles').all(), before);
  DB.sqlite.exec('DROP TABLE telegram_notification_deliveries');
  const unavailable = await drain({ ...settings, DB });
  assert.equal(unavailable.error, 'notification_storage_unavailable');
  assert.deepEqual(DB.sqlite.prepare('SELECT * FROM consoles').all(), before);
  assert.equal((await drain({ ...settings, DB: { prepare() {}, batch() {}, withSession() { throw new Error('Session unavailable'); } } })).error, 'notification_storage_unavailable');
});

test('connection checks send only a static message and sanitize Telegram failures', async () => {
  let calls = 0;
  const connectionTest = createTelegramConnectionTest({ fetchImpl: async (_url, options) => {
    calls++;
    const payload = JSON.parse(options.body);
    assert.match(payload.text, /^<b>AUREON · CONSOLE REVIEW<\/b>\n🟢 <b>Telegram підключено<\/b>/);
    assert.match(payload.text, /Це тестове сповіщення/);
    assert.equal(payload.reply_markup.inline_keyboard[0][0].url, `${origin}/crm/`);
    if (calls === 1) return success(12);
    throw new Error(`Do not disclose https://api.telegram.org/bot${token}/sendMessage`);
  } });
  assert.deepEqual(await connectionTest({}), { status: 'notconfigured' });
  assert.deepEqual(await connectionTest(settings), { status: 'sent' });
  assert.deepEqual(await connectionTest(settings), { status: 'failed', errorCode: 'telegram_network_failure' });
  assert.equal(calls, 2);
});

test('connection diagnostics use a fixed vocabulary for provider errors, malformed results and deadlines', async () => {
  const cases = [
    [400, 'Bad Request: chat not found', 'telegram_chat_not_found'],
    [403, 'Forbidden: bot is not a member of the channel chat', 'telegram_bot_not_member'],
    [400, 'Bad Request: not enough rights to send text messages to the chat', 'telegram_send_forbidden'],
    [401, 'Never return the token or any response description', 'telegram_unauthorized'],
    [403, 'Private channel membership details', 'telegram_forbidden'],
    [429, 'An opaque private response', 'telegram_rate_limited'],
    [400, `A response containing ${token}`, 'telegram_bad_request'],
    [503, 'Proxy details must remain private', 'telegram_unavailable']
  ];
  for (const [status, description, expected] of cases) {
    const testConnection = createTelegramConnectionTest({ fetchImpl: async () => Response.json({
      ok: false, error_code: status, description
    }, { status }) });
    assert.deepEqual(await testConnection(settings), { status: 'failed', errorCode: expected });
  }
  for (const response of [() => new Response('private invalid response'), () => Response.json({ ok: true, result: { message_id: 'private-invalid-id' } })]) {
    assert.deepEqual(await createTelegramConnectionTest({ fetchImpl: async () => response() })(settings),
      { status: 'failed', errorCode: 'telegram_response_invalid' });
  }
  const timeout = createTelegramConnectionTest({ timeoutMilliseconds: 5, fetchImpl: async (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error(`Never return ${token}`)), { once: true });
  }) });
  assert.deepEqual(await timeout(settings), { status: 'failed', errorCode: 'telegram_timeout' });
  assert.equal(telegramFailureCode(`Never expose ${token}`), 'telegram_response_invalid');
  assert.equal(telegramFailureCode({ toString() { throw new Error('Do not inspect arbitrary values'); } }), 'telegram_response_invalid');
});

test('authenticated diagnostic API strips unexpected callback properties and arbitrary error codes', async t => {
  for (const [name, callback, expected] of [
    ['unknown code', async () => ({ status: 'failed', errorCode: `Private ${token}`, token, chatId: settings.AUREON_TELEGRAM_CHAT_ID }), { status: 'failed', errorCode: 'telegram_response_invalid' }],
    ['known code', async () => ({ status: 'failed', errorCode: 'telegram_chat_not_found', raw: token }), { status: 'failed', errorCode: 'telegram_chat_not_found' }],
    ['success', async () => ({ status: 'sent', errorCode: token, raw: token }), { status: 'sent' }],
    ['throw', async () => { throw new Error(`Private ${token}`); }, { status: 'failed', errorCode: 'telegram_unavailable' }]
  ]) await t.test(name, async t => {
    const DB = database(t), raw = 's'.repeat(43), csrf = 'c'.repeat(43);
    DB.sqlite.prepare('INSERT INTO sessions(cookie_hash,csrf_token,user_id,expires_at,created_at) VALUES(?,?,?,?,?)')
      .run(digest(raw), csrf, 'admin', Date.now() + 3600000, Date.now());
    const handle = createWorkerApi({ createDb: () => new D1StoreAdapter(DB), publicOrigin: origin,
      telegramTestAdminEmails: 'admin@example.test', telegramConnectionTest: callback });
    const response = await handle(new Request(`${origin}/api/admin/telegram/test`, { method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: `aureon_crm_session=${raw}`, 'X-CSRF-Token': csrf }, body: '{}' }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), expected);
  });
});

test('connection test endpoint requires an allowlisted non-demo team account, CSRF, and durable cooldown', async t => {
  const DB = database(t);
  const gatewaySecret = 'test-only-aureon-proxy-secret-at-least-32-characters';
  const sessions = new Map();
  for (const [index, id] of ['client', 'team', 'admin', 'demo-team'].entries()) {
    const raw = String(index + 1).repeat(43), csrf = String(index + 5).repeat(43);
    sessions.set(id, { raw, csrf });
    DB.sqlite.prepare('INSERT INTO sessions(cookie_hash,csrf_token,user_id,expires_at,created_at) VALUES(?,?,?,?,?)')
      .run(digest(raw), csrf, id, Date.now() + 3600000, Date.now());
  }
  const env = { ...settings, DB, AUREON_PUBLIC_ORIGIN: origin, AUREON_PROXY_SECRET: gatewaySecret,
    AUREON_TELEGRAM_ADMIN_EMAILS: 'ADMIN@example.test',
    BUCKET: { async get() { return null; }, async put() {}, async delete() {} } };
  let calls = 0;
  const sender = async (_url, options) => {
    calls++;
    const body = JSON.parse(options.body);
    assert.equal(body.chat_id, settings.AUREON_TELEGRAM_CHAT_ID);
    assert.match(body.text, /тестове/);
    assert.doesNotMatch(options.body, /console@example|never-send-this/);
    return success(123);
  };
  const worker = createCloudflareApiWorker({ fetchImpl: sender });
  function request(id, { csrf, body = {}, method = 'POST', path = '/api/admin/telegram/test' } = {}) {
    const stamp = String(Date.now()), session = sessions.get(id);
    return new Request(`https://api-worker.example${path}`, { method,
      headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: session ? `aureon_crm_session=${session.raw}` : '',
        'X-CSRF-Token': csrf ?? session?.csrf ?? '', 'x-aureon-proxy-ip': '203.0.113.20', 'x-aureon-proxy-time': stamp,
        'x-aureon-proxy-signature': createHmac('sha256', gatewaySecret).update(`${stamp}\n203.0.113.20\n${method}\n${path}`).digest('hex') },
      ...(!['GET', 'HEAD'].includes(method) ? { body: JSON.stringify(body) } : {}) });
  }
  assert.equal((await worker.fetch(request(null), env)).status, 401);
  assert.equal((await worker.fetch(request('client'), env)).status, 403);
  assert.equal((await worker.fetch(request('team'), env)).status, 403);
  assert.equal((await worker.fetch(request('demo-team'), env)).status, 401);
  assert.equal((await worker.fetch(request('admin', { csrf: 'wrong' }), env)).status, 403);
  assert.equal((await worker.fetch(request('admin'), { ...env, AUREON_TELEGRAM_ADMIN_EMAILS: undefined })).status, 403);
  assert.equal((await worker.fetch(request('admin', { body: { chatId: 'attacker-selected-chat' } }), env)).status, 422);
  assert.equal((await worker.fetch(request('admin', { method: 'GET' }), env)).status, 404);
  for (const id of ['client', 'team']) assert.equal((await worker.fetch(request(id, { method: 'GET', path: '/api/admin/telegram/status' }), env)).status, 403);
  const status = await worker.fetch(request('admin', { method: 'GET', path: '/api/admin/telegram/status' }), env);
  assert.equal(status.status, 200);
  assert.deepEqual(await status.json(), { enabled: true });
  const disabled = await worker.fetch(request('admin', { method: 'GET', path: '/api/admin/telegram/status' }), { ...env, AUREON_MIGRATION_FREEZE: '1' });
  assert.equal(disabled.status, 200);
  assert.deepEqual(await disabled.json(), { enabled: false });
  assert.equal(calls, 0);
  const response = await worker.fetch(request('admin'), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'sent' });
  assert.equal(calls, 1);
  const restarted = createCloudflareApiWorker({ fetchImpl: sender });
  const cooldown = await restarted.fetch(request('admin'), env);
  assert.equal(cooldown.status, 429);
  assert.equal(calls, 1);
  assert.equal(DB.sqlite.prepare('SELECT COUNT(*) AS count FROM consoles').get().count, 0);
  assert.equal(DB.sqlite.prepare('SELECT COUNT(*) AS count FROM activity').get().count, 0);
});

test('connection endpoint reports failed or notconfigured without leaking credentials', async t => {
  for (const configured of [false, true]) await t.test(configured ? 'failed' : 'notconfigured', async t => {
    const DB = database(t);
    const gatewaySecret = 'test-only-aureon-proxy-secret-at-least-32-characters';
    const raw = 's'.repeat(43), csrf = 'c'.repeat(43);
    DB.sqlite.prepare('INSERT INTO sessions(cookie_hash,csrf_token,user_id,expires_at,created_at) VALUES(?,?,?,?,?)')
      .run(digest(raw), csrf, 'admin', Date.now() + 3600000, Date.now());
    const env = { ...settings, AUREON_TELEGRAM_BOT_TOKEN: configured ? token : '', DB,
      AUREON_PUBLIC_ORIGIN: origin, AUREON_PROXY_SECRET: gatewaySecret, AUREON_TELEGRAM_ADMIN_EMAILS: 'admin@example.test',
      BUCKET: { async get() { return null; }, async put() {}, async delete() {} } };
    const worker = createCloudflareApiWorker({ fetchImpl: async () => { throw new Error(`Never expose ${token}`); } });
    const path = '/api/admin/telegram/test', stamp = String(Date.now());
    const response = await worker.fetch(new Request(`https://api-worker.example${path}`, { method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: `aureon_crm_session=${raw}`, 'X-CSRF-Token': csrf,
        'x-aureon-proxy-ip': '203.0.113.20', 'x-aureon-proxy-time': stamp,
        'x-aureon-proxy-signature': createHmac('sha256', gatewaySecret).update(`${stamp}\n203.0.113.20\nPOST\n${path}`).digest('hex') },
      body: '{}' }), env);
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.deepEqual(result, configured ? { status: 'failed', errorCode: 'telegram_network_failure' } : { status: 'notconfigured' });
    assert.doesNotMatch(JSON.stringify(result), /Never expose|local_test_token/);
  });
});

test('API submission response does not wait for Telegram; errors do not schedule delivery and cron is gated', async t => {
  const DB = database(t);
  const gatewaySecret = 'test-only-aureon-proxy-secret-at-least-32-characters';
  const raw = 's'.repeat(43), csrf = 'c'.repeat(43);
  DB.sqlite.prepare('INSERT INTO sessions(cookie_hash,csrf_token,user_id,expires_at,created_at) VALUES(?,?,?,?,?)')
    .run(digest(raw), csrf, 'client', Date.now() + 3600000, Date.now());
  const env = { ...settings, DB, AUREON_PUBLIC_ORIGIN: origin, AUREON_PROXY_SECRET: gatewaySecret,
    AUREON_TELEGRAM_STARTED_AT: '2020-01-01T00:00:00.000Z',
    BUCKET: { async get() { return null; }, async put() {}, async delete() {} } };
  let release;
  const gate = new Promise(resolve => { release = resolve; }); t.after(() => release());
  let calls = 0;
  const worker = createCloudflareApiWorker({ fetchImpl: async (_url, options) => {
    calls++;
    const message = JSON.parse(options.body);
    assert.match(message.text, /<code>Account Review<\/code>/);
    assert.doesNotMatch(message.text, /Тип акаунту|Фізична особа|Організація|Країна/);
    await gate; return success(19);
  } });
  const waiting = [];
  const ctx = { waitUntil: promise => waiting.push(promise) };
  function input(body) {
    const path = '/api/consoles', method = 'POST', stamp = String(Date.now());
    return new Request(`https://api-worker.example${path}`, { method,
      headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: `aureon_crm_session=${raw}`,
        'X-CSRF-Token': csrf, 'x-aureon-proxy-ip': '203.0.113.20', 'x-aureon-proxy-time': stamp,
        'x-aureon-proxy-signature': createHmac('sha256', gatewaySecret).update(`${stamp}\n203.0.113.20\n${method}\n${path}`).digest('hex') },
      body: JSON.stringify(body) });
  }
  const data = { consoleUrl: 'https://play.google.com/store/apps/developer?id=Notification+Test+Studio', dealType: 'rent' };
  const response = await worker.fetch(input(data), env, ctx);
  assert.equal(response.status, 201);
  const created = (await response.json()).console;
  assert.equal(created.status, 'account_review');
  assert.equal(waiting.length, 1);
  for (let attempt = 0; attempt < 10 && calls === 0; attempt++) await Promise.resolve();
  assert.equal(calls, 1, 'Telegram is still pending after the successful HTTP response');
  assert.equal(DB.sqlite.prepare("SELECT COUNT(*) AS count FROM activity WHERE kind='console_created'").get().count, 1);
  const duplicate = await worker.fetch(input(data), env, ctx);
  assert.equal(duplicate.status, 409); assert.equal(waiting.length, 1);
  release(); await Promise.all(waiting);
  assert.equal(DB.sqlite.prepare("SELECT state FROM telegram_notification_deliveries").get().state, 'sent');
  assert.deepEqual(await worker.scheduled({}, { ...env, AUREON_MAINTENANCE: '1' }), { enabled: false, sent: 0, deferred: 0 });
  assert.deepEqual(await worker.scheduled({}, { ...env, AUREON_MIGRATION_FREEZE: '1' }), { enabled: false, sent: 0, deferred: 0 });
});
