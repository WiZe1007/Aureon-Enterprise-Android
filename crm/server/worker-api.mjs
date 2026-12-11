import { Buffer } from 'node:buffer';
import { avatarData, checkAvatarVersion } from './avatar-data.mjs';
import { transaction, activity, newId, nowIso, businessDate, publicUser, publicConsole, publicApplication, publicPayment, listActivity, listNotes, listAttachments, notifications, notificationScope } from './worker-store.mjs';
import { ApiError, invalid, text, email, choice, date, money, safeUrl, tronAddress, hashPassword, verifyPassword, token, digest, equals, readJson, allowFields, attachmentData } from './worker-security.mjs';
import { verifiedProxyIp } from './worker-proxy.mjs';
import { telegramFailureCode } from './telegram-notifications.mjs';
import { submissionUrl, submissionScreenshot, requireSubmissionEvidence, submissionContact, consoleIdentityKeys as identityKeys } from './submission-evidence.mjs';

const accountStatuses = ['account_review', 'account_approved', 'account_rejected'];
const appStatuses = ['app_preparing', 'app_moderation', 'app_live', 'app_rejected', 'app_banned'];
const paymentMethods = ['usdt_trc20', 'paypal'];
const cookieName = 'aureon_crm_session';
const has = (object, key) => Object.hasOwn(object, key);
const notFound = () => { throw new ApiError(404, 'not_found', 'The requested record was not found.'); };
const submissionFields = ['name', 'googlePlayId', 'consoleUrl', 'accountEmail', 'country', 'accountType', 'createdDate', 'dealType', 'submissionScreenshot', 'contactMethod', 'contactValue'];
const applicationFields = ['name', 'packageName', 'storeUrl', 'version', 'status', 'reviewDate', 'liveDate', 'updateDate', 'bannedDate', 'reviewNote', 'updatedAt'];
const nextStamp = previous => { const stamp = nowIso(); return previous && stamp <= previous ? new Date(Date.parse(previous) + 1).toISOString() : stamp; };

function decodeDeveloper(value) { try { return decodeURIComponent(value); } catch { invalid('consoleUrl', 'Enter a valid console URL.'); } }

export function createWorkerApi(options = {}) {
  const limits = new Map();
  let lastCleanup = 0;
  let dummyPassword;
  return async function handleRequest(request) {
  const db = options.createDb ? options.createDb() : options.db;
  if (!db) throw new Error('The CRM database binding is required.');
  const bucket = options.bucket;
  const configuredOrigins = (options.publicOrigin || new URL(request.url).origin).split(',').map(origin => new URL(origin.trim()).origin);
  const secureCookie = configuredOrigins.every(origin => origin.startsWith('https://'));
  const today = () => businessDate(new Date(), options.timeZone || 'Europe/Kyiv');
  const responseHeaders = new Headers();
  const demoAllowed = () => false;
  const localDemo = () => false;
  async function limit(key, maximum, interval) {
    if (db.rateLimit) return db.rateLimit(key, maximum, interval);
    const now = Date.now();
    let record = limits.get(key);
    if (!record || record.until <= now) { record = { hits: 0, until: now + interval }; limits.set(key, record); }
    record.hits += 1;
    if (limits.size > 5000) for (const [entry, value] of limits) if (value.until <= now) limits.delete(entry);
    if (record.hits > maximum) throw new ApiError(429, 'rate_limited', 'Too many attempts. Please try again later.');
  }

  function headers() {
    responseHeaders.set('X-Content-Type-Options', 'nosniff');
    responseHeaders.set('X-Frame-Options', 'DENY');
    responseHeaders.set('Referrer-Policy', 'same-origin');
    responseHeaders.set('Cross-Origin-Resource-Policy', 'same-origin');
    responseHeaders.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    responseHeaders.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  }
  function json(status, value) {
    responseHeaders.set('Content-Type', 'application/json; charset=utf-8');
    responseHeaders.set('Cache-Control', 'no-store');
    return new Response(JSON.stringify(value), { status, headers: responseHeaders });
  }
  function sameOrigin(request) {
    if (request.headers.get('sec-fetch-site') === 'cross-site') throw new ApiError(403, 'origin_rejected', 'Cross-site requests are not allowed.');
    const origin = request.headers.get('origin');
    if (!origin) throw new ApiError(403, 'origin_required', 'An Origin header is required.');
    if (!configuredOrigins.includes(origin)) throw new ApiError(403, 'origin_rejected', 'This request origin is not allowed.');
  }
  async function cleanObject(objectKey) {
    try {
      if (!bucket) return;
      // A D1 response can fail after the batch committed. Never compensate by
      // deleting an object that already has committed attachment metadata.
      const referenced = await db.prepare('SELECT id FROM attachments WHERE object_key=?').get(objectKey);
      if (!referenced) await bucket.delete(objectKey);
      await db.prepare('DELETE FROM attachment_cleanup WHERE object_key=?').run(objectKey);
    } catch (error) { console.error('CRM attachment cleanup deferred:', objectKey, error.message); }
  }
  async function sweepAttachments() {
    if (!bucket) return;
    const cutoff = new Date(Date.now() - 86400000).toISOString();
    const stale = await db.prepare('SELECT q.object_key FROM attachment_cleanup q LEFT JOIN attachments a ON a.object_key=q.object_key WHERE q.created_at<? AND a.id IS NULL ORDER BY q.created_at LIMIT 5').all(cutoff);
    for (const item of stale) await cleanObject(item.object_key);
  }
  async function getSession(request) {
    const raw = (request.headers.get('cookie') || '').split(';').map(item => item.trim()).find(item => item.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
    if (!raw || !/^[\w-]{43}$/.test(raw)) return null;
    return (await db.prepare('SELECT s.*, u.role FROM sessions s LEFT JOIN users u ON u.id = s.user_id WHERE s.cookie_hash = ? AND s.expires_at > ?').get(digest(raw), Date.now())) || null;
  }

  async function makeSession(userId = null, oldSession = null, expectedPasswordHash = null, expectedEmail = null) {
    const raw = token();
    const session = { cookie_hash: digest(raw), csrf_token: token(), user_id: userId, expires_at: Date.now() + (userId ? 7 * 86400000 : 3600000) };
    (await transaction(db, async () => {
      if (userId) {
        const fresh = await db.prepare('SELECT password_hash,is_demo,email FROM users WHERE id=?').get(userId);
        if (!fresh || fresh.is_demo || (expectedPasswordHash && fresh.password_hash !== expectedPasswordHash) || (expectedEmail && fresh.email !== expectedEmail)) throw new ApiError(409, 'conflict', 'Your account changed. Sign in again before changing your password.');
      }
      if (oldSession) (await db.prepare('DELETE FROM sessions WHERE cookie_hash = ?').run(oldSession.cookie_hash));
      (await db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?)').run(session.cookie_hash, session.csrf_token, userId, session.expires_at, Date.now()));
    }));
    responseHeaders.set('Set-Cookie', `${cookieName}=${raw}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${userId ? 604800 : 3600}${secureCookie ? '; Secure' : ''}`);
    return session;
  }

  async function userFor(session) { return session?.user_id ? (await db.prepare('SELECT * FROM users WHERE id = ?').get(session.user_id)) : null; }
  async function auth(session, request) {
    const user = (await userFor(session));
    if (!user) throw new ApiError(401, 'auth_required', 'Please sign in to continue.');
    if (user.is_demo && !demoAllowed(request)) throw new ApiError(401, 'demo_local_only', 'Demo accounts are available only on a local, non-production server.');
    return user;
  }
  function team(user) { if (user.role !== 'team') throw new ApiError(403, 'team_required', 'This action is available to the Aureon team only.'); }
  function csrf(request, session) { if (!session || !equals(request.headers.get('x-csrf-token'), session.csrf_token)) throw new ApiError(403, 'csrf_rejected', 'Your session changed. Refresh the page and try again.'); }
  async function ownedConsole(id, user) {
    const row = (await db.prepare('SELECT * FROM consoles WHERE id = ?').get(id));
    if (!row || (user.role !== 'team' && row.client_id !== user.id)) notFound();
    return row;
  }
  function activeConsole(row) { if (row.archived_at) throw new ApiError(409, 'console_archived', 'Restore this console before changing its records.'); }
  function checkVersion(body, row) { if (has(body, 'updatedAt') && body.updatedAt !== row.updated_at) throw new ApiError(409, 'conflict', 'This record changed. Refresh it before saving your changes.'); }
  async function uniqueConsole(data, excludeId = null) {
    const keys = identityKeys(data.googlePlayId, data.consoleUrl);
    for (const row of (await db.prepare('SELECT id,google_play_id,console_url FROM consoles').all())) {
      if (row.id === excludeId) continue;
      let existing;
      try { existing = identityKeys(row.google_play_id, row.console_url); } catch { continue; }
      if ([...keys].some(key => existing.has(key))) throw new ApiError(409, 'console_identity_exists', 'This Google Play console is already registered. Contact the Aureon team if you need help.');
    }
  }
  function password(value, field = 'password') {
    if (typeof value !== 'string' || value.length < 10 || value.length > 128) invalid(field, 'Use a password between 10 and 128 characters.');
    return value;
  }
  function actualDate(value, field) {
    const result = date(value, field);
    if (result && result > today()) invalid(field, 'This recorded event cannot be in the future.');
    return result;
  }
  function submissionData(body, row = null, contactEmail = '') {
    const get = (key, dbKey = key) => has(body, key) ? body[key] : row?.[dbKey];
    const result = {
      ...submissionContact(body, row, contactEmail, { text, email, invalid }),
      name: text(get('name'), 'name', 120) || `Google Play Console · ${newId().slice(0, 8)}`, googlePlayId: text(get('googlePlayId', 'google_play_id'), 'googlePlayId', 100),
      consoleUrl: submissionUrl(get('consoleUrl', 'console_url'), get('googlePlayId', 'google_play_id'), { safeUrl, invalid }),
      accountEmail: text(get('accountEmail', 'account_email'), 'accountEmail', 254) ? email(get('accountEmail', 'account_email'), 'accountEmail') : '', country: text(get('country'), 'country', 100),
      accountType: choice(get('accountType', 'account_type'), ['personal', 'organization'], 'accountType', 'personal'),
      accountTypeProvided: has(body, 'accountType') ? 1 : row ? Number(row.account_type_provided !== 0) : 0,
      createdDate: actualDate(get('createdDate', 'created_date'), 'createdDate'),
      dealType: choice(get('dealType', 'deal_type'), ['rent', 'purchase'], 'dealType', 'rent')
    };
    const developer = result.consoleUrl ? new URL(result.consoleUrl).pathname.match(/\/developers\/([^/]+)/)?.[1] : null;
    if (developer && result.googlePlayId && decodeDeveloper(developer).toLowerCase() !== result.googlePlayId.toLowerCase()) invalid('consoleUrl', 'The console URL and developer ID must identify the same account.');
    return result;
  }

  function applicationData(body, existing = null) {
    allowFields(body, applicationFields);
    const get = (key, dbKey = key) => has(body, key) ? body[key] : existing?.[dbKey];
    const status = choice(get('status'), appStatuses, 'status', 'app_preparing');
    const result = {
      name: text(get('name'), 'name', 120, true),
      packageName: text(get('packageName', 'package_name'), 'packageName', 200),
      storeUrl: safeUrl(get('storeUrl', 'store_url'), 'storeUrl', 'play.google.com', '/store/apps/'),
      version: text(get('version'), 'version', 40), status,
      reviewDate: actualDate(get('reviewDate', 'review_date'), 'reviewDate'),
      liveDate: actualDate(get('liveDate', 'live_date'), 'liveDate'),
      updateDate: actualDate(get('updateDate', 'update_date'), 'updateDate'),
      bannedDate: actualDate(get('bannedDate', 'banned_date'), 'bannedDate'),
      reviewNote: text(get('reviewNote', 'review_note'), 'reviewNote', 4000)
    };
    if (result.packageName && !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(result.packageName)) invalid('packageName', 'Use an Android package name, for example com.company.app.');
    const milestone = { app_moderation: 'reviewDate', app_live: 'liveDate', app_banned: 'bannedDate' }[status];
    if (milestone && (!existing || status !== existing.status) && !has(body, milestone) && !result[milestone]) result[milestone] = today();
    if (milestone && !result[milestone]) invalid(milestone, 'This status requires a date.');
    if (existing && has(body, 'version') && result.version !== existing.version && !has(body, 'updateDate')) result.updateDate = today();
    if (result.reviewDate && result.liveDate && result.reviewDate > result.liveDate) invalid('liveDate', 'The live date must be on or after the review date.');
    if (result.liveDate && result.updateDate && result.liveDate > result.updateDate) invalid('updateDate', 'The update date must be on or after the live date.');
    if (result.liveDate && result.bannedDate && result.liveDate > result.bannedDate) invalid('bannedDate', 'The ban date must be on or after the live date.');
    if (result.reviewDate && result.bannedDate && result.reviewDate > result.bannedDate) invalid('bannedDate', 'The ban date must be on or after the review date.');
    if (result.updateDate && result.bannedDate && result.updateDate > result.bannedDate) invalid('updateDate', 'The update date cannot be after the ban date.');
    return result;
  }

  async function api(request, pathname) {
    const method = request.method;
    const ip = verifiedProxyIp(request, options.proxySecret) || request.headers.get('cf-connecting-ip') || 'local';
    let session = (await getSession(request));
    await limit(session?.user_id ? `all:user:${session.user_id}` : `all:ip:${ip}`, 360, 60000);
    if (Date.now() - lastCleanup > 60000) { (await db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now())); lastCleanup = Date.now(); }
    if (method === 'GET' && pathname === '/api/auth/session') {
      if (request.headers.get('sec-fetch-site') === 'cross-site') throw new ApiError(403, 'origin_rejected', 'Cross-site requests are not allowed.');
      if ((await userFor(session))?.is_demo && !demoAllowed(request)) session = (await makeSession(null, session));
      if (!session) session = (await makeSession());
      const user = publicUser((await userFor(session)));
      return json(200, { user, csrfToken: session.csrf_token, demo: Boolean(user?.isDemo) || localDemo(request) });
    }
    if (!['GET', 'HEAD'].includes(method)) sameOrigin(request);
    if (method === 'POST' && ['/api/auth/register', '/api/auth/login'].includes(pathname)) {
      await limit(`auth:${ip}`, 25, 15 * 60000);
      const body = await readJson(request);
      allowFields(body, pathname.endsWith('/register') ? ['name', 'email', 'password'] : ['email', 'password']);
      const address = email(body.email);
      await limit(`login:${address}`, 20, 15 * 60000);
      let user;
      if (pathname.endsWith('/register')) {
        await limit(`register:${ip}`, 8, 3600000);
        if (has(body, 'role') || has(body, 'isDemo')) invalid('role', 'Registration creates a client account only.');
        const name = text(body.name, 'name', 100, true);
        if (name.length < 2) invalid('name', 'Enter at least 2 characters.');
        const hash = await hashPassword(password(body.password));
        const id = newId();
        await transaction(db, async () => {
          if (await db.prepare('SELECT id FROM users WHERE email = ?').get(address)) throw new ApiError(409, 'email_exists', 'An account with this email already exists.');
          await db.prepare('INSERT INTO users (id,role,name,email,password_hash,created_at) VALUES (?,?,?,?,?,?)').run(id, 'client', name, address, hash, nowIso());
        });
        user = await db.prepare('SELECT * FROM users WHERE id = ?').get(id);
      } else {
        const rawPassword = password(body.password);
        user = (await db.prepare('SELECT * FROM users WHERE email = ?').get(address));
        const valid = await verifyPassword(rawPassword, user?.password_hash || await (dummyPassword ||= hashPassword(token())));
        if (!user || !valid) throw new ApiError(401, 'invalid_credentials', 'Email or password is incorrect.');
        if (user.is_demo && !demoAllowed(request)) throw new ApiError(403, 'demo_local_only', 'Demo accounts are available only on a local, non-production server.');
      }
      session = await makeSession(user.id, session, user.password_hash, user.email);
      return json(pathname.endsWith('/register') ? 201 : 200, { user: publicUser(user), csrfToken: session.csrf_token, demo: Boolean(user.is_demo) });
    }
    const user = await auth(session, request);
    if (!['GET', 'HEAD'].includes(method)) csrf(request, session);
    // Request bodies and R2 writes await external work. Recheck the session in
    // every retryable mutation so revocation during that work is respected.
    const mutate = callback => transaction(db, async () => {
      const freshSession = await db.prepare('SELECT user_id,expires_at FROM sessions WHERE cookie_hash=?').get(session.cookie_hash);
      if (!freshSession || freshSession.user_id !== user.id || freshSession.expires_at <= Date.now()) throw new ApiError(401, 'auth_required', 'Please sign in to continue.');
      const freshUser = await db.prepare('SELECT role,is_demo FROM users WHERE id=?').get(user.id);
      if (!freshUser || freshUser.is_demo || freshUser.role !== user.role) throw new ApiError(401, 'auth_required', 'Please sign in to continue.');
      return callback();
    });
    async function withSubmissionScreenshot(body, callback) {
      const screenshot = submissionScreenshot(body, { attachmentData, ApiError, invalid });
      if (!screenshot) return callback(null);
      await limit(`upload:${user.id}`, 60, 3600000);
      if (!bucket) throw new ApiError(503, 'storage_unavailable', 'Attachment storage is temporarily unavailable.');
      const id = newId();
      const objectKey = `attachments/${id}`;
      await sweepAttachments();
      await db.prepare('INSERT INTO attachment_cleanup(object_key,created_at) VALUES(?,?)').run(objectKey, nowIso());
      try {
        await bucket.put(objectKey, screenshot.bytes, { httpMetadata: { contentType: screenshot.mime } });
        return await callback({ ...screenshot, id, objectKey });
      } catch (error) { await cleanObject(objectKey); throw error; }
    }
    const avatarMatch = pathname.match(/^\/api\/users\/([^/]+)\/avatar$/);
    if (avatarMatch && ['GET', 'HEAD'].includes(method)) {
      if (user.role !== 'team' && avatarMatch[1] !== user.id) notFound();
      const photo = await db.prepare('SELECT mime,size,contents FROM profile_avatars WHERE user_id=?').get(avatarMatch[1]);
      if (!photo) notFound();
      responseHeaders.set('Content-Type', photo.mime);
      responseHeaders.set('Content-Length', String(photo.size));
      responseHeaders.set('Content-Disposition', 'inline');
      responseHeaders.set('Cache-Control', 'private, no-store');
      return new Response(method === 'HEAD' ? null : Buffer.from(photo.contents), {status: 200, headers: responseHeaders});
    }
    if (pathname === '/api/profile/avatar' && ['PUT', 'DELETE'].includes(method)) {
      await limit(`avatar:${user.id}`, 20, 3600000);
      const body = await readJson(request, 1024 * 1024);
      const photo = method === 'PUT' ? avatarData(body, {allowFields, attachmentData, invalid, ApiError}) : null;
      if (!photo) allowFields(body, ['version']);
      await mutate(async () => {
        const current = await db.prepare('SELECT * FROM users WHERE id=?').get(user.id);
        checkAvatarVersion(body, current, ApiError);
        if (photo) await db.prepare('INSERT INTO profile_avatars(user_id,mime,size,contents,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET mime=excluded.mime,size=excluded.size,contents=excluded.contents,updated_at=excluded.updated_at')
          .run(user.id, photo.mime, photo.bytes.length, photo.bytes, nowIso());
        else await db.prepare('DELETE FROM profile_avatars WHERE user_id=?').run(user.id);
        await db.prepare('UPDATE users SET avatar_version=? WHERE id=?').run(photo ? newId() : null, user.id);
      });
      return json(200, {user: publicUser(await db.prepare('SELECT * FROM users WHERE id=?').get(user.id))});
    }
    const telegramConnectionTest = method === 'POST' && pathname === '/api/admin/telegram/test';
    const telegramConnectionStatus = method === 'GET' && pathname === '/api/admin/telegram/status';
    if (telegramConnectionTest || telegramConnectionStatus) {
      const administrators = typeof options.telegramTestAdminEmails === 'string'
        ? options.telegramTestAdminEmails.split(',').map(value => value.trim().toLowerCase()).filter(Boolean) : [];
      const administrator = account => {
        if (account.role !== 'team' || !administrators.includes(account.email.trim().toLowerCase())) {
          throw new ApiError(403, 'admin_required', 'This action is available to an authorized administrator only.');
        }
      };
      administrator(user);
      if (telegramConnectionTest) allowFields(await readJson(request), []);
      const freshSession = await getSession(request);
      if (telegramConnectionTest) csrf(request, freshSession);
      const freshUser = await auth(freshSession, request);
      administrator(freshUser);
      if (telegramConnectionStatus) {
        let enabled = false;
        try { enabled = (await options.telegramConnectionStatus?.())?.enabled === true; } catch {}
        return json(200, { enabled });
      }
      await limit(`telegram-test:${freshUser.id}`, 1, 60000);
      let result = { status: 'notconfigured' };
      try {
        if (typeof options.telegramConnectionTest === 'function') {
          const sent = await options.telegramConnectionTest();
          result = ['sent', 'notconfigured'].includes(sent?.status) ? { status: sent.status }
            : { status: 'failed', errorCode: telegramFailureCode(sent?.errorCode) };
        }
      } catch { result = { status: 'failed', errorCode: 'telegram_unavailable' }; }
      return json(200, result);
    }
    if (method === 'GET' && pathname === '/api/auth/sessions') {
      const rows = (await db.prepare('SELECT * FROM sessions WHERE user_id=? AND expires_at>? ORDER BY created_at DESC').all(user.id, Date.now()));
      return json(200, { sessions: rows.map(row => ({ id: digest(row.cookie_hash), current: row.cookie_hash === session.cookie_hash,
        createdAt: new Date(row.created_at).toISOString(), expiresAt: new Date(row.expires_at).toISOString() })) });
    }
    let sessionMatch = pathname.match(/^\/api\/auth\/sessions\/([a-f0-9]{64})$/);
    if (method === 'DELETE' && sessionMatch) {
      await mutate(async () => {
        const target = (await db.prepare('SELECT cookie_hash FROM sessions WHERE user_id=? AND expires_at>?').all(user.id, Date.now())).find(row => digest(row.cookie_hash) === sessionMatch[1]);
        if (!target) notFound();
        if (target.cookie_hash === session.cookie_hash) throw new ApiError(409, 'current_session', 'Use Sign out to close your current session.');
        await db.prepare('DELETE FROM sessions WHERE cookie_hash=? AND user_id=?').run(target.cookie_hash, user.id);
      });
      return json(200, { ok: true });
    }
    if (method === 'POST' && pathname === '/api/auth/sessions/revoke-others') {
      allowFields(await readJson(request), []);
      const count = await mutate(async () => {
        const remaining = await db.prepare('SELECT COUNT(*) AS count FROM sessions WHERE user_id=? AND cookie_hash<>?').get(user.id, session.cookie_hash);
        await db.prepare('DELETE FROM sessions WHERE user_id=? AND cookie_hash<>?').run(user.id, session.cookie_hash);
        return remaining.count;
      });
      return json(200, { count });
    }
    if (method === 'POST' && pathname === '/api/auth/password') {
      if (user.is_demo) throw new ApiError(403, 'demo_readonly', 'Password changes are disabled for sample demo accounts.');
      await limit(`password:${user.id}`, 8, 15 * 60000);
      const body = allowFields(await readJson(request), ['currentPassword', 'newPassword']);
      const currentPassword = password(body.currentPassword, 'currentPassword');
      const newPassword = password(body.newPassword, 'newPassword');
      if (!await verifyPassword(currentPassword, user.password_hash)) invalid('currentPassword', 'The current password is incorrect.');
      if (currentPassword === newPassword) invalid('newPassword', 'Choose a different new password.');
      const hash = await hashPassword(newPassword);
      const raw = token();
      const csrfToken = token();
      (await mutate(async () => {
        const fresh = (await db.prepare('SELECT password_hash FROM users WHERE id=?').get(user.id));
        if (!fresh || fresh.password_hash !== user.password_hash || !(await db.prepare('SELECT cookie_hash FROM sessions WHERE cookie_hash=?').get(session.cookie_hash))) throw new ApiError(409, 'conflict', 'Your account changed. Sign in again before changing your password.');
        (await db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hash, user.id));
        (await db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id));
        (await db.prepare('INSERT INTO sessions VALUES (?,?,?,?,?)').run(digest(raw), csrfToken, user.id, Date.now() + 7 * 86400000, Date.now()));
      }));
      responseHeaders.set('Set-Cookie', `${cookieName}=${raw}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${secureCookie ? '; Secure' : ''}`);
      return json(200, { user: publicUser((await userFor({ user_id: user.id }))), csrfToken });
    }
    if (method === 'POST' && pathname === '/api/auth/logout') {
      (await db.prepare('DELETE FROM sessions WHERE cookie_hash = ?').run(session.cookie_hash));
      responseHeaders.set('Set-Cookie', `${cookieName}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secureCookie ? '; Secure' : ''}`);
      return json(200, { ok: true });
    }
    const clientAccessMatch = pathname.match(/^\/api\/clients\/([^/]+)\/access$/);
    if (method === 'PATCH' && clientAccessMatch) {
      team(user);
      if (user.is_demo) throw new ApiError(403, 'demo_readonly', 'Client access changes are disabled for sample demo accounts.');
      await limit(`client-access:${user.id}`, 8, 15 * 60000);
      const body = allowFields(await readJson(request), ['email', 'newPassword', 'currentPassword']);
      const currentPassword = password(body.currentPassword, 'currentPassword');
      const target = await db.prepare("SELECT * FROM users WHERE id=? AND role='client'").get(clientAccessMatch[1]);
      if (!target) notFound();
      if (target.is_demo) throw new ApiError(403, 'demo_readonly', 'Client access changes are disabled for sample demo accounts.');
      const address = has(body, 'email') ? email(body.email) : target.email;
      const newPassword = has(body, 'newPassword') ? password(body.newPassword, 'newPassword') : null;
      if (address.trim().toLowerCase() === target.email.trim().toLowerCase() && !newPassword) invalid('email', 'Enter a different email address or set a new password.');
      if (!await verifyPassword(currentPassword, user.password_hash)) invalid('currentPassword', 'The current password is incorrect.');
      const hash = newPassword ? await hashPassword(newPassword) : target.password_hash;
      const updatedClient = await mutate(async () => {
        const freshSession = await db.prepare('SELECT csrf_token FROM sessions WHERE cookie_hash=?').get(session.cookie_hash);
        csrf(request, freshSession);
        const actor = await db.prepare('SELECT password_hash FROM users WHERE id=?').get(user.id);
        if (!actor || actor.password_hash !== user.password_hash) throw new ApiError(409, 'conflict', 'Your account changed. Sign in again before changing client access.');
        const freshTarget = await db.prepare("SELECT * FROM users WHERE id=? AND role='client'").get(target.id);
        if (!freshTarget) notFound();
        if (freshTarget.is_demo) throw new ApiError(403, 'demo_readonly', 'Client access changes are disabled for sample demo accounts.');
        if (freshTarget.email !== target.email || freshTarget.password_hash !== target.password_hash) throw new ApiError(409, 'conflict', 'This record changed. Refresh it before saving your changes.');
        if (await db.prepare('SELECT id FROM users WHERE email=? AND id<>?').get(address, target.id)) throw new ApiError(409, 'email_exists', 'An account with this email already exists.', {email: 'An account with this email already exists.'});
        await db.prepare('UPDATE users SET email=?,password_hash=? WHERE id=?').run(address, hash, target.id);
        await db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
        await activity(db, target.id, null, user.id, 'client_access_updated', 'Client sign-in details updated.');
        return publicUser({...freshTarget, email: address});
      });
      return json(200, {client: updatedClient, sessionsRevoked: true});
    }
    if (method === 'GET' && pathname === '/api/dashboard') {
      const own = user.role === 'team' ? '' : ' WHERE client_id = ?';
      const args = user.role === 'team' ? [] : [user.id];
      const consoles = (await db.prepare(`SELECT * FROM consoles${own} ORDER BY submitted_at DESC, rowid DESC`).all(...args)).map(publicConsole);
      const applications = (await db.prepare(`SELECT a.* FROM applications a JOIN consoles c ON c.id = a.console_id${user.role === 'team' ? '' : ' WHERE c.client_id = ?'} ORDER BY a.updated_at DESC, a.rowid DESC`).all(...args)).map(publicApplication);
      const payments = (await db.prepare(`SELECT * FROM payments${own} ORDER BY created_at DESC, rowid DESC`).all(...args)).map(publicPayment);
      const result = { user: publicUser(user), consoles, applications, payments, activity: (await listActivity(db, user.role === 'team' ? '' : 'WHERE a.client_id = ?', args)), demo: Boolean(user.is_demo), ...(await notifications(db, user)) };
      if (user.role === 'team') result.clients = (await db.prepare("SELECT * FROM users WHERE role = 'client' ORDER BY name").all()).map(publicUser);
      return json(200, result);
    }
    if (method === 'PATCH' && pathname === '/api/notifications/read') {
      const body = allowFields(await readJson(request), ['all', 'ids']);
      const scope = notificationScope(user);
      const count = await mutate(async () => {
        let selected = '';
        const args = [...scope.args];
        if (body.all !== true) {
          if (!Array.isArray(body.ids) || !body.ids.length || body.ids.length > 200 || body.ids.some(id => typeof id !== 'string' || id.length > 100)) invalid('ids', 'Choose between 1 and 200 notifications.');
          const ids = [...new Set(body.ids)];
          selected = ' AND a.id IN (SELECT value FROM json_each(?))';
          args.push(JSON.stringify(ids));
          const found = await db.prepare(`SELECT COUNT(*) AS count FROM activity a WHERE ${scope.sql}${selected}`).get(...args);
          if (found.count !== ids.length) notFound();
        }
        const unread = await db.prepare(`SELECT COUNT(*) AS count FROM activity a LEFT JOIN notification_reads r ON r.activity_id=a.id AND r.user_id=? WHERE ${scope.sql}${selected} AND r.read_at IS NULL`).get(user.id, ...args);
        await db.prepare(`INSERT INTO notification_reads(user_id,activity_id,read_at) SELECT ?,a.id,? FROM activity a WHERE ${scope.sql}${selected} ON CONFLICT(user_id,activity_id) DO NOTHING`).run(user.id, nowIso(), ...args);
        return unread.count;
      });
      return json(200, { updated: count, unreadCount: (await notifications(db, user)).unreadCount });
    }
    if (method === 'PATCH' && pathname === '/api/profile') {
      const body = allowFields(await readJson(request), ['name', 'paymentMethod', 'usdtAddress', 'paypalEmail']);
      const updatedUser = (await mutate(async () => {
      const current = (await db.prepare('SELECT * FROM users WHERE id=?').get(user.id));
      if (!current) notFound();
      const name = has(body, 'name') ? text(body.name, 'name', 100, true) : current.name;
      if (name.length < 2) invalid('name', 'Enter at least 2 characters.');
      const paymentMethod = has(body, 'paymentMethod') ? choice(body.paymentMethod, [null, ...paymentMethods], 'paymentMethod') : current.payment_method;
      const usdtAddress = has(body, 'usdtAddress') ? text(body.usdtAddress, 'usdtAddress', 100) : current.usdt_address;
      const paypalEmail = has(body, 'paypalEmail') ? (body.paypalEmail ? email(body.paypalEmail, 'paypalEmail') : '') : current.paypal_email;
      if (usdtAddress && !tronAddress(usdtAddress)) invalid('usdtAddress', 'Enter a valid TRON (TRC20) address beginning with T.');
      if (paymentMethod === 'usdt_trc20' && !usdtAddress) invalid('usdtAddress', 'Enter the recipient TRC20 address.');
      if (paymentMethod === 'paypal' && !paypalEmail) invalid('paypalEmail', 'Enter the recipient PayPal email.');
      (await db.prepare('UPDATE users SET name=?,payment_method=?,usdt_address=?,paypal_email=? WHERE id=?').run(name, paymentMethod, usdtAddress, paypalEmail, user.id));
      return user.id;
      }));
      return json(200, { user: publicUser(await db.prepare('SELECT * FROM users WHERE id=?').get(updatedUser)) });
    }
    if (method === 'POST' && pathname === '/api/consoles') {
      const body = await readJson(request, 7 * 1024 * 1024);
      if (['password', 'googlePassword', 'accountPassword'].some(key => has(body, key))) invalid('accountEmail', 'Never submit your Google account password.');
      allowFields(body, [...submissionFields, 'clientId']);
      let clientId = user.id;
      let clientEmail = user.email;
      if (user.role === 'team') {
        clientId = text(body.clientId, 'clientId', 100, true);
        const selectedClient = await db.prepare("SELECT id,email FROM users WHERE id=? AND role='client'").get(clientId);
        if (!selectedClient) invalid('clientId', 'Choose an existing client.');
        clientEmail = selectedClient.email;
      } else if (has(body, 'clientId') && body.clientId !== user.id) throw new ApiError(403, 'ownership_rejected', 'You can submit consoles for your account only.');
      const data = submissionData(body, null, clientEmail);
      const { name, googlePlayId, consoleUrl, accountEmail, country, accountType, accountTypeProvided, createdDate, dealType, contactMethod, contactValue } = data;
      const id = newId();
      const stamp = nowIso();
      await withSubmissionScreenshot(body, async screenshot => {
      requireSubmissionEvidence(data, screenshot, false, { ApiError });
      await mutate(async () => {
        (await uniqueConsole(data));
        (await db.prepare('INSERT INTO consoles (id,client_id,name,google_play_id,console_url,account_email,country,account_type,account_type_provided,created_date,deal_type,status,price_period,submitted_at,updated_at,contact_method,contact_value) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id, clientId, name, googlePlayId, consoleUrl, accountEmail, country, accountType, accountTypeProvided, createdDate, dealType, 'account_review', dealType === 'rent' ? 'weekly' : 'once', stamp, stamp, contactMethod, contactValue));
        if (screenshot) {
          await db.prepare('INSERT INTO attachments (id,console_id,author_id,name,mime,size,object_key,created_at) VALUES (?,?,?,?,?,?,?,?)').run(screenshot.id, id, user.id, screenshot.name, screenshot.mime, screenshot.bytes.length, screenshot.objectKey, stamp);
          await activity(db, clientId, id, user.id, 'attachment_added', `${screenshot.name} attached to ${name}.`);
          await db.prepare('DELETE FROM attachment_cleanup WHERE object_key=?').run(screenshot.objectKey);
        }
        (await activity(db, clientId, id, user.id, 'console_created', `${name} submitted for account review.`));
      });
      });
      return json(201, { console: publicConsole((await db.prepare('SELECT * FROM consoles WHERE id=?').get(id))) });
    }
    let match = pathname.match(/^\/api\/consoles\/([^/]+)$/);
    if (match && method === 'GET') {
      const row = (await ownedConsole(match[1], user));
      return json(200, { console: publicConsole(row), client: publicUser((await db.prepare('SELECT * FROM users WHERE id=?').get(row.client_id))),
        applications: (await db.prepare('SELECT * FROM applications WHERE console_id=? ORDER BY created_at DESC,rowid DESC').all(row.id)).map(publicApplication),
        payments: (await db.prepare('SELECT * FROM payments WHERE console_id=? ORDER BY created_at DESC,rowid DESC').all(row.id)).map(publicPayment),
        notes: (await listNotes(db, row.id)), attachments: (await listAttachments(db, row.id)), activity: (await listActivity(db, 'WHERE a.console_id=?', [row.id])) });
    }
    if (match && method === 'PATCH') {
      team(user);
      const body = allowFields(await readJson(request), ['status', 'price', 'pricePeriod', 'reviewNote', 'updatedAt']);
      const updatedConsole = (await mutate(async () => {
      const row = (await ownedConsole(match[1], user));
      activeConsole(row);
      checkVersion(body, row);
      const status = choice(body.status, accountStatuses, 'status', row.status);
      const priceCents = has(body, 'price') ? money(body.price, 'price', { nullable: true }) : row.price_cents;
      const pricePeriod = choice(body.pricePeriod, ['once', 'weekly', 'monthly'], 'pricePeriod', row.price_period);
      const reviewNote = has(body, 'reviewNote') ? text(body.reviewNote, 'reviewNote', 4000) : row.review_note;
      if (status === 'account_rejected' && !reviewNote) invalid('reviewNote', 'Add a reason for the decision.');
      if (row.status === 'account_approved' && status !== 'account_approved' && (await db.prepare("SELECT id FROM applications WHERE console_id=? AND status IN ('app_preparing','app_moderation','app_live') LIMIT 1").get(row.id))) throw new ApiError(409, 'console_has_active_apps', 'Resolve active applications before changing this account approval.');
      const stamp = nextStamp(row.updated_at);
      const reviewedAt = status === 'account_review' ? null : row.status === status && row.reviewed_at ? row.reviewed_at : stamp;
      (await db.prepare('UPDATE consoles SET status=?,price_cents=?,price_period=?,review_note=?,reviewed_at=?,updated_at=? WHERE id=?').run(status, priceCents, pricePeriod, reviewNote, reviewedAt, stamp, row.id));
      (await activity(db, row.client_id, row.id, user.id, 'console_reviewed', `Account review updated for ${row.name}.`));
      return row.id;
      }));
      return json(200, { console: publicConsole(await db.prepare('SELECT * FROM consoles WHERE id=?').get(updatedConsole)) });
    }
    match = pathname.match(/^\/api\/consoles\/([^/]+)\/submission$/);
    if (match && method === 'PATCH') {
      const body = allowFields(await readJson(request, 7 * 1024 * 1024), [...submissionFields, 'updatedAt']);
      // Avoid writing storage for an inaccessible console, then recheck inside
      // the mutation after asynchronous R2 work.
      const initial = await ownedConsole(match[1], user);
      activeConsole(initial);
      checkVersion(body, initial);
      const updatedConsole = await withSubmissionScreenshot(body, screenshot => mutate(async () => {
      const row = (await ownedConsole(match[1], user));
      activeConsole(row);
      checkVersion(body, row);
      if (user.role !== 'team' && (!['account_review', 'account_rejected'].includes(row.status)
        || (await db.prepare('SELECT id FROM applications WHERE console_id=? LIMIT 1').get(row.id))
        || (await db.prepare('SELECT id FROM payments WHERE console_id=? LIMIT 1').get(row.id)))) throw new ApiError(403, 'submission_locked', 'Ask the Aureon team to update this console submission.');
      const data = submissionData(body, row);
      const existingImage = await db.prepare("SELECT id FROM attachments WHERE console_id=? AND mime IN ('image/png','image/jpeg','image/webp') LIMIT 1").get(row.id);
      requireSubmissionEvidence(data, screenshot, existingImage, { ApiError });
      if (screenshot && (await db.prepare('SELECT COUNT(*) AS count FROM attachments WHERE console_id=?').get(row.id)).count >= 20) throw new ApiError(409, 'attachment_limit', 'Each console can have up to 20 attachments.');
      const resubmitted = user.role !== 'team' && row.status === 'account_rejected';
      const stamp = nextStamp(row.updated_at);
      (await uniqueConsole(data, row.id));
      await db.prepare('UPDATE consoles SET name=?,google_play_id=?,console_url=?,account_email=?,country=?,account_type=?,account_type_provided=?,created_date=?,deal_type=?,status=?,review_note=?,reviewed_at=?,updated_at=?,contact_method=?,contact_value=? WHERE id=?')
          .run(data.name, data.googlePlayId, data.consoleUrl, data.accountEmail, data.country, data.accountType, data.accountTypeProvided, data.createdDate, data.dealType,
            resubmitted ? 'account_review' : row.status, resubmitted ? '' : row.review_note, resubmitted ? null : row.reviewed_at, stamp, data.contactMethod, data.contactValue, row.id);
      if (screenshot) {
        await db.prepare('INSERT INTO attachments (id,console_id,author_id,name,mime,size,object_key,created_at) VALUES (?,?,?,?,?,?,?,?)').run(screenshot.id, row.id, user.id, screenshot.name, screenshot.mime, screenshot.bytes.length, screenshot.objectKey, stamp);
        await activity(db, row.client_id, row.id, user.id, 'attachment_added', `${screenshot.name} attached to ${data.name}.`);
        await db.prepare('DELETE FROM attachment_cleanup WHERE object_key=?').run(screenshot.objectKey);
      }
      (await activity(db, row.client_id, row.id, user.id, resubmitted ? 'console_resubmitted' : 'console_updated', `${row.name} submission ${resubmitted ? 'resubmitted for review' : 'updated'}.`));
      return row.id;
      }));
      return json(200, { console: publicConsole(await db.prepare('SELECT * FROM consoles WHERE id=?').get(updatedConsole)) });
    }
    match = pathname.match(/^\/api\/consoles\/([^/]+)\/archive$/);
    if (match && method === 'POST') {
      team(user);
      const body = allowFields(await readJson(request), ['archived', 'updatedAt']);
      const updatedConsole = (await mutate(async () => {
      const row = (await ownedConsole(match[1], user));
      checkVersion(body, row);
      if (typeof body.archived !== 'boolean') invalid('archived', 'Choose whether to archive or restore the console.');
      if (Boolean(row.archived_at) !== body.archived) {
        const stamp = nextStamp(row.updated_at);
        (await db.prepare('UPDATE consoles SET archived_at=?,updated_at=? WHERE id=?').run(body.archived ? stamp : null, stamp, row.id));
        (await activity(db, row.client_id, row.id, user.id, body.archived ? 'console_archived' : 'console_restored', `${row.name} was ${body.archived ? 'archived' : 'restored'}.`));
      }
      return row.id;
      }));
      return json(200, { console: publicConsole(await db.prepare('SELECT * FROM consoles WHERE id=?').get(updatedConsole)) });
    }
    match = pathname.match(/^\/api\/consoles\/([^/]+)\/attachments$/);
    if (match && method === 'POST') {
      await limit(`upload:${user.id}`, 60, 3600000);
      const data = attachmentData(await readJson(request, 7 * 1024 * 1024));
      if (!bucket) throw new ApiError(503, 'storage_unavailable', 'Attachment storage is temporarily unavailable.');
      const initial = await ownedConsole(match[1], user);
      activeConsole(initial);
      const id = newId();
      const objectKey = `attachments/${id}`;
      await sweepAttachments();
      await db.prepare('INSERT INTO attachment_cleanup(object_key,created_at) VALUES(?,?)').run(objectKey, nowIso());
      try {
        await bucket.put(objectKey, data.bytes, { httpMetadata: { contentType: data.mime } });
        await mutate(async () => {
          const row = await ownedConsole(match[1], user);
          activeConsole(row);
          if ((await db.prepare('SELECT COUNT(*) AS count FROM attachments WHERE console_id=?').get(row.id)).count >= 20) throw new ApiError(409, 'attachment_limit', 'Each console can have up to 20 attachments.');
          await db.prepare('INSERT INTO attachments (id,console_id,author_id,name,mime,size,object_key,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id, row.id, user.id, data.name, data.mime, data.bytes.length, objectKey, nowIso());
          await activity(db, row.client_id, row.id, user.id, 'attachment_added', `${data.name} attached to ${row.name}.`);
          await db.prepare('DELETE FROM attachment_cleanup WHERE object_key=?').run(objectKey);
        });
      } catch (error) {
        await cleanObject(objectKey);
        throw error;
      }
      return json(201, { attachment: (await listAttachments(db, match[1])).find(item => item.id === id) });
    }
    match = pathname.match(/^\/api\/attachments\/([^/]+)\/download$/);
    if (match && ['GET', 'HEAD'].includes(method)) {
      const attachment = await db.prepare('SELECT * FROM attachments WHERE id=?').get(match[1]);
      if (!attachment) notFound();
      await ownedConsole(attachment.console_id, user);
      if (!bucket) throw new ApiError(503, 'storage_unavailable', 'Attachment storage is temporarily unavailable.');
      const object = await bucket.get(attachment.object_key);
      if (!object) throw new ApiError(503, 'attachment_unavailable', 'This attachment is temporarily unavailable.');
      const fallbackName = attachment.name.replace(/[^\x20-\x7e]|["\\]/g, '_');
      responseHeaders.set('Content-Type', attachment.mime);
      responseHeaders.set('Content-Length', String(attachment.size));
      responseHeaders.set('Content-Disposition', `attachment; filename="${fallbackName}"; filename*=UTF-8''${encodeURIComponent(attachment.name)}`);
      responseHeaders.set('Cache-Control', 'no-store');
      return new Response(method === 'HEAD' ? null : await object.arrayBuffer(), { status: 200, headers: responseHeaders });
    }
    match = pathname.match(/^\/api\/attachments\/([^/]+)$/);
    if (match && method === 'DELETE') {
      await sweepAttachments();
      const objectKey = await mutate(async () => {
        const attachment = await db.prepare('SELECT id,console_id,author_id,name,object_key FROM attachments WHERE id=?').get(match[1]);
        if (!attachment) notFound();
        const row = await ownedConsole(attachment.console_id, user);
        if (user.role !== 'team' && attachment.author_id !== user.id) throw new ApiError(403, 'attachment_forbidden', 'Only the uploader or Aureon team can remove this attachment.');
        await db.prepare('INSERT INTO attachment_cleanup(object_key,created_at) VALUES(?,?) ON CONFLICT(object_key) DO NOTHING').run(attachment.object_key, nowIso());
        await db.prepare('DELETE FROM attachments WHERE id=?').run(attachment.id);
        await activity(db, row.client_id, row.id, user.id, 'attachment_removed', `${attachment.name} removed from ${row.name}.`);
        return attachment.object_key;
      });
      await cleanObject(objectKey);
      return json(200, { ok: true });
    }
    match = pathname.match(/^\/api\/consoles\/([^/]+)\/notes$/);
    if (match && method === 'POST') {
      const body = allowFields(await readJson(request), ['body']);
      const note = text(body.body, 'body', 4000, true);
      const id = newId();
      (await mutate(async () => {
        const row = (await ownedConsole(match[1], user));
        activeConsole(row);
        (await db.prepare('INSERT INTO notes VALUES (?,?,?,?,?)').run(id, row.id, user.id, note, nowIso()));
        (await activity(db, row.client_id, row.id, user.id, 'note_added', `A note was added to ${row.name}.`));
      }));
      return json(201, { note: (await listNotes(db, match[1])).find(item => item.id === id) });
    }
    match = pathname.match(/^\/api\/consoles\/([^/]+)\/applications$/);
    if (match && method === 'POST') {
      team(user);
      const data = applicationData(await readJson(request));
      const id = newId();
      const stamp = nowIso();
      (await mutate(async () => {
        const row = (await ownedConsole(match[1], user));
        activeConsole(row);
        if (row.status !== 'account_approved') throw new ApiError(409, 'console_not_approved', 'Approve the account before adding an application.');
        (await db.prepare('INSERT INTO applications VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id, row.id, data.name, data.packageName, data.storeUrl, data.version, data.status, data.reviewDate, data.liveDate, data.updateDate, data.bannedDate, data.reviewNote, stamp, stamp));
        (await activity(db, row.client_id, row.id, user.id, 'application_created', `${data.name} added to ${row.name}.`));
      }));
      return json(201, { application: publicApplication((await db.prepare('SELECT * FROM applications WHERE id=?').get(id))) });
    }
    match = pathname.match(/^\/api\/applications\/([^/]+)$/);
    if (match && method === 'PATCH') {
      team(user);
      const body = await readJson(request);
      const updatedApplication = (await mutate(async () => {
      const existing = (await db.prepare('SELECT * FROM applications WHERE id=?').get(match[1]));
      if (!existing) notFound();
      const row = (await ownedConsole(existing.console_id, user));
      activeConsole(row);
      checkVersion(body, existing);
      const data = applicationData(body, existing);
      (await db.prepare('UPDATE applications SET name=?,package_name=?,store_url=?,version=?,status=?,review_date=?,live_date=?,update_date=?,banned_date=?,review_note=?,updated_at=? WHERE id=?').run(data.name, data.packageName, data.storeUrl, data.version, data.status, data.reviewDate, data.liveDate, data.updateDate, data.bannedDate, data.reviewNote, nextStamp(existing.updated_at), existing.id));
      (await activity(db, row.client_id, row.id, user.id, 'application_updated', `${data.name} application details updated.`));
      return existing.id;
      }));
      return json(200, { application: publicApplication(await db.prepare('SELECT * FROM applications WHERE id=?').get(updatedApplication)) });
    }
    match = pathname.match(/^\/api\/payments(?:\/([^/]+))?$/);
    if (match && ((method === 'POST' && !match[1]) || (method === 'PATCH' && match[1]))) {
      team(user);
      const body = allowFields(await readJson(request), ['consoleId', 'clientId', 'amount', 'currency', 'method', 'recipient', 'status', 'dueDate', 'paidDate', 'reference', 'note', 'updatedAt']);
      const paymentResult = (await mutate(async () => {
      const existing = match[1] ? (await db.prepare('SELECT * FROM payments WHERE id=?').get(match[1])) : null;
      if (match[1] && !existing) notFound();
      if (existing) checkVersion(body, existing);
      if (existing && ((has(body, 'consoleId') && body.consoleId !== existing.console_id) || (has(body, 'clientId') && body.clientId !== existing.client_id))) invalid('consoleId', 'A payment cannot be moved to another console or client.');
      const row = (await ownedConsole(existing?.console_id || text(body.consoleId, 'consoleId', 100, true), user));
      if (!existing) activeConsole(row);
      const client = (await db.prepare('SELECT * FROM users WHERE id=?').get(row.client_id));
      const methodValue = choice(body.method, paymentMethods, 'method', existing?.method || client.payment_method);
      const currency = choice(body.currency, ['USDT', 'USD'], 'currency', existing?.currency || (methodValue === 'paypal' ? 'USD' : 'USDT'));
      if ((methodValue === 'paypal' && currency !== 'USD') || (methodValue === 'usdt_trc20' && currency !== 'USDT')) invalid('currency', 'PayPal records use USD; TRC20 records use USDT.');
      const recipient = existing && existing.method === methodValue ? existing.recipient : methodValue === 'paypal' ? client.paypal_email : client.usdt_address;
      if (!recipient) invalid('method', 'The client must first add payment details for this method.');
      const amountUnits = has(body, 'amount') ? money(body.amount, 'amount', { positive: true, decimals: methodValue === 'paypal' ? 2 : 6 }) * (methodValue === 'paypal' ? 10000 : 1) : existing?.amount_units;
      if (!amountUnits) invalid('amount', 'Enter a positive amount.');
      if (methodValue === 'paypal' && amountUnits % 10000 !== 0) invalid('amount', 'PayPal amounts can have no more than 2 decimal places.');
      const status = choice(body.status, ['pending', 'paid', 'cancelled'], 'status', existing?.status || 'pending');
      const dueDate = has(body, 'dueDate') ? date(body.dueDate, 'dueDate') : existing?.due_date || null;
      let paidDate = has(body, 'paidDate') ? actualDate(body.paidDate, 'paidDate') : existing?.paid_date || null;
      if (status === 'paid' && !paidDate && !has(body, 'paidDate')) paidDate = today();
      if (status === 'paid' && !paidDate) invalid('paidDate', 'A paid payment requires its payment date.');
      if (status !== 'paid' && paidDate) invalid('paidDate', 'Only paid payment records can have a payment date.');
      const reference = has(body, 'reference') ? text(body.reference, 'reference', 300) : existing?.reference || '';
      if (status === 'paid' && !reference) invalid('reference', 'Add the transaction hash or payment reference.');
      const note = has(body, 'note') ? text(body.note, 'note', 4000) : existing?.note || '';
      const id = existing?.id || newId();
      const stamp = nextStamp(existing?.updated_at);
      if (existing) (await db.prepare('UPDATE payments SET amount_units=?,currency=?,method=?,recipient=?,status=?,due_date=?,paid_date=?,reference=?,note=?,updated_at=? WHERE id=?').run(amountUnits, currency, methodValue, recipient, status, dueDate, paidDate, reference, note, stamp, id));
      else (await db.prepare('INSERT INTO payments VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id, row.id, row.client_id, amountUnits, currency, methodValue, recipient, status, dueDate, paidDate, reference, note, stamp, stamp));
      (await activity(db, row.client_id, row.id, user.id, existing ? 'payment_updated' : 'payment_created', `A ${currency} payment record was ${existing ? 'updated' : 'created'} for ${row.name}.`));
      return { created: !existing, id };
      }));
      return json(paymentResult.created ? 201 : 200, { payment: publicPayment(await db.prepare('SELECT * FROM payments WHERE id=?').get(paymentResult.id)) });
    }
    notFound();
  }


  headers();
  try {
    const pathname = new URL(request.url).pathname;
    if (!pathname.startsWith('/api/')) return json(404, { error: { code: 'not_found', message: 'The requested record was not found.' } });
    return await api(request, pathname);
  } catch (error) {
    if (error instanceof ApiError || (Number.isInteger(error.status) && error.code)) {
      if (error.status === 429) responseHeaders.set('Retry-After', '60');
      return json(error.status, { error: { code: error.code, message: error.message, ...(error.fields ? { fields: error.fields } : {}) } });
    }
    console.error('CRM worker request failed:', error.message);
    return json(500, { error: { code: 'internal_error', message: 'Something went wrong. Please try again.' } });
  }
  };
}
