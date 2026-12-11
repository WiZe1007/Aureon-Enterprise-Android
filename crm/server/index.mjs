import { avatarData, checkAvatarVersion } from './avatar-data.mjs';
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openStore, transaction, activity, newId, nowIso, businessDate, publicUser, publicConsole, publicApplication, publicPayment, listActivity, listNotes, listAttachments, notifications, notificationScope } from './store.mjs';
import { ApiError, invalid, text, email, choice, date, money, safeUrl, tronAddress, hashPassword, verifyPassword, token, digest, equals, readJson, canExposeDemo, canUseDemo, allowFields, attachmentData } from './security.mjs';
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

export function createCrmServer(options = {}) {
  const db = options.db || openStore(options.dbPath);
  const publicDir = resolve(options.publicDir || resolve(import.meta.dirname, '../dist'));
  const configuredOrigins = (options.publicOrigin || process.env.AUREON_PUBLIC_ORIGIN || 'http://localhost:4174').split(',').map(origin => new URL(origin.trim()).origin);
  const allowedHosts = new Set(configuredOrigins.map(origin => new URL(origin).hostname));
  allowedHosts.add('localhost');
  allowedHosts.add('127.0.0.1');
  const secureCookie = configuredOrigins.every(origin => origin.startsWith('https://'));
  const timeZone = options.timeZone || process.env.AUREON_TIME_ZONE || 'Europe/Kyiv';
  const today = () => businessDate(new Date(), timeZone);
  today(); // Reject an invalid configured time zone at startup.
  const requestedDemo = options.demo === true || process.env.AUREON_DEMO === '1';
  const hasDemoUsers = db.prepare('SELECT COUNT(*) AS count FROM users WHERE is_demo=1').get().count > 0;
  const demoContext = request => {
    let hostname = '';
    try { hostname = new URL(`http://${request.headers.host}`).hostname; } catch { /* Invalid hosts never expose demo mode. */ }
    return { requested: requestedDemo, hasDemoUsers, environment: process.env.NODE_ENV,
      listenAddress: server.address()?.address, hostname };
  };
  const localDemo = request => canExposeDemo(demoContext(request));
  const demoAllowed = request => canUseDemo(demoContext(request));
  const limits = new Map();
  let lastCleanup = 0;
  const dummyPassword = hashPassword(token());

  function limit(key, maximum, interval) {
    const now = Date.now();
    let record = limits.get(key);
    if (!record || record.until <= now) { record = { hits: 0, until: now + interval }; limits.set(key, record); }
    record.hits += 1;
    if (limits.size > 5000) for (const [entry, value] of limits) if (value.until <= now) limits.delete(entry);
    if (record.hits > maximum) throw new ApiError(429, 'rate_limited', 'Too many attempts. Please try again later.');
  }

  function headers(response) {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'same-origin');
    response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  }

  function json(response, status, value) {
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(value));
  }

  function sameOrigin(request) {
    if (request.headers['sec-fetch-site'] === 'cross-site') throw new ApiError(403, 'origin_rejected', 'Cross-site requests are not allowed.');
    const origin = request.headers.origin;
    if (!origin) throw new ApiError(403, 'origin_required', 'An Origin header is required.');
    let requestOrigin;
    try {
      const host = new URL(`http://${request.headers.host}`);
      const actualPort = server.address()?.port;
      if (allowedHosts.has(host.hostname) && Number(host.port || 80) === actualPort) requestOrigin = host.origin;
    } catch { /* Only configured origins are accepted for an invalid Host. */ }
    if (!configuredOrigins.includes(origin) && origin !== requestOrigin) throw new ApiError(403, 'origin_rejected', 'This request origin is not allowed.');
  }

  function getSession(request) {
    const raw = (request.headers.cookie || '').split(';').map(item => item.trim()).find(item => item.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
    if (!raw || !/^[\w-]{43}$/.test(raw)) return null;
    return db.prepare('SELECT s.*, u.role FROM sessions s LEFT JOIN users u ON u.id = s.user_id WHERE s.cookie_hash = ? AND s.expires_at > ?').get(digest(raw), Date.now()) || null;
  }

  function makeSession(response, userId = null, oldSession = null, expectedPasswordHash = null, expectedEmail = null) {
    const raw = token();
    const session = { cookie_hash: digest(raw), csrf_token: token(), user_id: userId, expires_at: Date.now() + (userId ? 7 * 86400000 : 3600000) };
    transaction(db, () => {
      if (userId) {
        const fresh = db.prepare('SELECT password_hash,email FROM users WHERE id=?').get(userId);
        if (!fresh || (expectedPasswordHash && fresh.password_hash !== expectedPasswordHash) || (expectedEmail && fresh.email !== expectedEmail)) throw new ApiError(409, 'conflict', 'Your account changed. Sign in again before changing your password.');
      }
      if (oldSession) db.prepare('DELETE FROM sessions WHERE cookie_hash = ?').run(oldSession.cookie_hash);
      db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?)').run(session.cookie_hash, session.csrf_token, userId, session.expires_at, Date.now());
    });
    response.setHeader('Set-Cookie', `${cookieName}=${raw}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${userId ? 604800 : 3600}${secureCookie ? '; Secure' : ''}`);
    return session;
  }

  function userFor(session) { return session?.user_id ? db.prepare('SELECT * FROM users WHERE id = ?').get(session.user_id) : null; }
  function auth(session, request) {
    const user = userFor(session);
    if (!user) throw new ApiError(401, 'auth_required', 'Please sign in to continue.');
    if (user.is_demo && !demoAllowed(request)) throw new ApiError(401, 'demo_local_only', 'Demo accounts are available only on a local, non-production server.');
    return user;
  }
  function team(user) { if (user.role !== 'team') throw new ApiError(403, 'team_required', 'This action is available to the Aureon team only.'); }
  function csrf(request, session) { if (!session || !equals(request.headers['x-csrf-token'], session.csrf_token)) throw new ApiError(403, 'csrf_rejected', 'Your session changed. Refresh the page and try again.'); }
  function ownedConsole(id, user) {
    const row = db.prepare('SELECT * FROM consoles WHERE id = ?').get(id);
    if (!row || (user.role !== 'team' && row.client_id !== user.id)) notFound();
    return row;
  }
  function activeConsole(row) { if (row.archived_at) throw new ApiError(409, 'console_archived', 'Restore this console before changing its records.'); }
  function checkVersion(body, row) { if (has(body, 'updatedAt') && body.updatedAt !== row.updated_at) throw new ApiError(409, 'conflict', 'This record changed. Refresh it before saving your changes.'); }
  function uniqueConsole(data, excludeId = null) {
    const keys = identityKeys(data.googlePlayId, data.consoleUrl);
    for (const row of db.prepare('SELECT id,google_play_id,console_url FROM consoles').all()) {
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

  async function api(request, response, pathname) {
    const method = request.method;
    const ip = request.socket.remoteAddress || 'local';
    let session = getSession(request);
    limit(session?.user_id ? `all:user:${session.user_id}` : `all:ip:${ip}`, 360, 60000);
    if (Date.now() - lastCleanup > 60000) { db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now()); lastCleanup = Date.now(); }
    if (method === 'GET' && pathname === '/api/auth/session') {
      if (request.headers['sec-fetch-site'] === 'cross-site') throw new ApiError(403, 'origin_rejected', 'Cross-site requests are not allowed.');
      if (userFor(session)?.is_demo && !demoAllowed(request)) session = makeSession(response, null, session);
      if (!session) session = makeSession(response);
      const user = publicUser(userFor(session));
      json(response, 200, { user, csrfToken: session.csrf_token, demo: Boolean(user?.isDemo) || localDemo(request) }); return;
    }
    if (!['GET', 'HEAD'].includes(method)) sameOrigin(request);
    if (method === 'POST' && ['/api/auth/register', '/api/auth/login'].includes(pathname)) {
      limit(`auth:${ip}`, 25, 15 * 60000);
      const body = await readJson(request);
      allowFields(body, pathname.endsWith('/register') ? ['name', 'email', 'password'] : ['email', 'password']);
      const address = email(body.email);
      limit(`login:${address}`, 20, 15 * 60000);
      let user;
      if (pathname.endsWith('/register')) {
        limit(`register:${ip}`, 8, 3600000);
        if (has(body, 'role') || has(body, 'isDemo')) invalid('role', 'Registration creates a client account only.');
        const name = text(body.name, 'name', 100, true);
        if (name.length < 2) invalid('name', 'Enter at least 2 characters.');
        const hash = await hashPassword(password(body.password));
        if (db.prepare('SELECT id FROM users WHERE email = ?').get(address)) throw new ApiError(409, 'email_exists', 'An account with this email already exists.');
        const id = newId();
        db.prepare('INSERT INTO users (id,role,name,email,password_hash,created_at) VALUES (?,?,?,?,?,?)').run(id, 'client', name, address, hash, nowIso());
        user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
      } else {
        const rawPassword = password(body.password);
        user = db.prepare('SELECT * FROM users WHERE email = ?').get(address);
        const valid = await verifyPassword(rawPassword, user?.password_hash || await dummyPassword);
        if (!user || !valid) throw new ApiError(401, 'invalid_credentials', 'Email or password is incorrect.');
        if (user.is_demo && !demoAllowed(request)) throw new ApiError(403, 'demo_local_only', 'Demo accounts are available only on a local, non-production server.');
      }
      session = makeSession(response, user.id, session, user.password_hash, user.email);
      json(response, pathname.endsWith('/register') ? 201 : 200, { user: publicUser(user), csrfToken: session.csrf_token, demo: Boolean(user.is_demo) }); return;
    }
    const user = auth(session, request);
    if (!['GET', 'HEAD'].includes(method)) csrf(request, session);
    const avatarMatch = pathname.match(/^\/api\/users\/([^/]+)\/avatar$/);
    if (avatarMatch && ['GET', 'HEAD'].includes(method)) {
      if (user.role !== 'team' && avatarMatch[1] !== user.id) notFound();
      const photo = db.prepare('SELECT mime,size,contents FROM profile_avatars WHERE user_id=?').get(avatarMatch[1]);
      if (!photo) notFound();
      response.writeHead(200, { 'Content-Type': photo.mime, 'Content-Length': String(photo.size), 'Content-Disposition': 'inline', 'Cache-Control': 'private, no-store' });
      response.end(method === 'HEAD' ? undefined : Buffer.from(photo.contents)); return;
    }
    if (pathname === '/api/profile/avatar' && ['PUT', 'DELETE'].includes(method)) {
      limit(`avatar:${user.id}`, 20, 3600000);
      const body = await readJson(request, 1024 * 1024);
      const photo = method === 'PUT' ? avatarData(body, {allowFields, attachmentData, invalid, ApiError}) : null;
      if (!photo) allowFields(body, ['version']);
      transaction(db, () => {
        const freshSession = getSession(request);
        const current = auth(freshSession, request); csrf(request, freshSession);
        if (current.id !== user.id) throw new ApiError(401, 'auth_required', 'Please sign in to continue.');
        checkAvatarVersion(body, current, ApiError);
        if (photo) db.prepare('INSERT INTO profile_avatars(user_id,mime,size,contents,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET mime=excluded.mime,size=excluded.size,contents=excluded.contents,updated_at=excluded.updated_at')
          .run(user.id, photo.mime, photo.bytes.length, photo.bytes, nowIso());
        else db.prepare('DELETE FROM profile_avatars WHERE user_id=?').run(user.id);
        db.prepare('UPDATE users SET avatar_version=? WHERE id=?').run(photo ? newId() : null, user.id);
      });
      json(response, 200, {user: publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(user.id))}); return;
    }
    if (method === 'GET' && pathname === '/api/auth/sessions') {
      const rows = db.prepare('SELECT * FROM sessions WHERE user_id=? AND expires_at>? ORDER BY created_at DESC').all(user.id, Date.now());
      json(response, 200, { sessions: rows.map(row => ({ id: digest(row.cookie_hash), current: row.cookie_hash === session.cookie_hash,
        createdAt: new Date(row.created_at).toISOString(), expiresAt: new Date(row.expires_at).toISOString() })) }); return;
    }
    let sessionMatch = pathname.match(/^\/api\/auth\/sessions\/([a-f0-9]{64})$/);
    if (method === 'DELETE' && sessionMatch) {
      const target = db.prepare('SELECT cookie_hash FROM sessions WHERE user_id=? AND expires_at>?').all(user.id, Date.now()).find(row => digest(row.cookie_hash) === sessionMatch[1]);
      if (!target) notFound();
      if (target.cookie_hash === session.cookie_hash) throw new ApiError(409, 'current_session', 'Use Sign out to close your current session.');
      db.prepare('DELETE FROM sessions WHERE cookie_hash=? AND user_id=?').run(target.cookie_hash, user.id);
      json(response, 200, { ok: true }); return;
    }
    if (method === 'POST' && pathname === '/api/auth/sessions/revoke-others') {
      allowFields(await readJson(request), []);
      const result = db.prepare('DELETE FROM sessions WHERE user_id=? AND cookie_hash<>?').run(user.id, session.cookie_hash);
      json(response, 200, { count: Number(result.changes) }); return;
    }
    if (method === 'POST' && pathname === '/api/auth/password') {
      if (user.is_demo) throw new ApiError(403, 'demo_readonly', 'Password changes are disabled for sample demo accounts.');
      limit(`password:${user.id}`, 8, 15 * 60000);
      const body = allowFields(await readJson(request), ['currentPassword', 'newPassword']);
      const currentPassword = password(body.currentPassword, 'currentPassword');
      const newPassword = password(body.newPassword, 'newPassword');
      if (!await verifyPassword(currentPassword, user.password_hash)) invalid('currentPassword', 'The current password is incorrect.');
      if (currentPassword === newPassword) invalid('newPassword', 'Choose a different new password.');
      const hash = await hashPassword(newPassword);
      const raw = token();
      const csrfToken = token();
      transaction(db, () => {
        const fresh = db.prepare('SELECT password_hash FROM users WHERE id=?').get(user.id);
        if (!fresh || fresh.password_hash !== user.password_hash || !db.prepare('SELECT cookie_hash FROM sessions WHERE cookie_hash=?').get(session.cookie_hash)) throw new ApiError(409, 'conflict', 'Your account changed. Sign in again before changing your password.');
        db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hash, user.id);
        db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
        db.prepare('INSERT INTO sessions VALUES (?,?,?,?,?)').run(digest(raw), csrfToken, user.id, Date.now() + 7 * 86400000, Date.now());
      });
      response.setHeader('Set-Cookie', `${cookieName}=${raw}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${secureCookie ? '; Secure' : ''}`);
      json(response, 200, { user: publicUser(userFor({ user_id: user.id })), csrfToken }); return;
    }
    if (method === 'POST' && pathname === '/api/auth/logout') {
      db.prepare('DELETE FROM sessions WHERE cookie_hash = ?').run(session.cookie_hash);
      response.setHeader('Set-Cookie', `${cookieName}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secureCookie ? '; Secure' : ''}`);
      json(response, 200, { ok: true }); return;
    }
    const clientAccessMatch = pathname.match(/^\/api\/clients\/([^/]+)\/access$/);
    if (method === 'PATCH' && clientAccessMatch) {
      team(user);
      if (user.is_demo) throw new ApiError(403, 'demo_readonly', 'Client access changes are disabled for sample demo accounts.');
      limit(`client-access:${user.id}`, 8, 15 * 60000);
      const body = allowFields(await readJson(request), ['email', 'newPassword', 'currentPassword']);
      const currentPassword = password(body.currentPassword, 'currentPassword');
      const target = db.prepare("SELECT * FROM users WHERE id=? AND role='client'").get(clientAccessMatch[1]);
      if (!target) notFound();
      if (target.is_demo) throw new ApiError(403, 'demo_readonly', 'Client access changes are disabled for sample demo accounts.');
      const address = has(body, 'email') ? email(body.email) : target.email;
      const newPassword = has(body, 'newPassword') ? password(body.newPassword, 'newPassword') : null;
      if (address.trim().toLowerCase() === target.email.trim().toLowerCase() && !newPassword) invalid('email', 'Enter a different email address or set a new password.');
      if (!await verifyPassword(currentPassword, user.password_hash)) invalid('currentPassword', 'The current password is incorrect.');
      const hash = newPassword ? await hashPassword(newPassword) : target.password_hash;
      const updatedClient = transaction(db, () => {
        const freshSession = db.prepare('SELECT * FROM sessions WHERE cookie_hash=?').get(session.cookie_hash);
        const actor = db.prepare('SELECT role,is_demo,password_hash FROM users WHERE id=?').get(user.id);
        if (!freshSession || freshSession.user_id !== user.id || freshSession.expires_at <= Date.now() || !actor || actor.role !== 'team' || actor.is_demo) throw new ApiError(401, 'auth_required', 'Please sign in to continue.');
        csrf(request, freshSession);
        if (actor.password_hash !== user.password_hash) throw new ApiError(409, 'conflict', 'Your account changed. Sign in again before changing client access.');
        const freshTarget = db.prepare("SELECT * FROM users WHERE id=? AND role='client'").get(target.id);
        if (!freshTarget) notFound();
        if (freshTarget.is_demo) throw new ApiError(403, 'demo_readonly', 'Client access changes are disabled for sample demo accounts.');
        if (freshTarget.email !== target.email || freshTarget.password_hash !== target.password_hash) throw new ApiError(409, 'conflict', 'This record changed. Refresh it before saving your changes.');
        if (db.prepare('SELECT id FROM users WHERE email=? AND id<>?').get(address, target.id)) throw new ApiError(409, 'email_exists', 'An account with this email already exists.', {email: 'An account with this email already exists.'});
        db.prepare('UPDATE users SET email=?,password_hash=? WHERE id=?').run(address, hash, target.id);
        db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
        activity(db, target.id, null, user.id, 'client_access_updated', 'Client sign-in details updated.');
        return publicUser({...freshTarget, email: address});
      });
      json(response, 200, {client: updatedClient, sessionsRevoked: true}); return;
    }
    if (method === 'GET' && pathname === '/api/dashboard') {
      const own = user.role === 'team' ? '' : ' WHERE client_id = ?';
      const args = user.role === 'team' ? [] : [user.id];
      const consoles = db.prepare(`SELECT * FROM consoles${own} ORDER BY submitted_at DESC, rowid DESC`).all(...args).map(publicConsole);
      const applications = db.prepare(`SELECT a.* FROM applications a JOIN consoles c ON c.id = a.console_id${user.role === 'team' ? '' : ' WHERE c.client_id = ?'} ORDER BY a.updated_at DESC, a.rowid DESC`).all(...args).map(publicApplication);
      const payments = db.prepare(`SELECT * FROM payments${own} ORDER BY created_at DESC, rowid DESC`).all(...args).map(publicPayment);
      const result = { user: publicUser(user), consoles, applications, payments, activity: listActivity(db, user.role === 'team' ? '' : 'WHERE a.client_id = ?', args), demo: Boolean(user.is_demo), ...notifications(db, user) };
      if (user.role === 'team') result.clients = db.prepare("SELECT * FROM users WHERE role = 'client' ORDER BY name").all().map(publicUser);
      json(response, 200, result); return;
    }
    if (method === 'PATCH' && pathname === '/api/notifications/read') {
      const body = allowFields(await readJson(request), ['all', 'ids']);
      const scope = notificationScope(user);
      let count = 0;
      transaction(db, () => {
        let rows;
        if (body.all === true) rows = db.prepare(`SELECT a.id FROM activity a WHERE ${scope.sql}`).all(...scope.args);
        else {
          if (!Array.isArray(body.ids) || !body.ids.length || body.ids.length > 200 || body.ids.some(id => typeof id !== 'string' || id.length > 100)) invalid('ids', 'Choose between 1 and 200 notifications.');
          const ids = [...new Set(body.ids)];
          rows = db.prepare(`SELECT a.id FROM activity a WHERE ${scope.sql} AND a.id IN (${ids.map(() => '?').join(',')})`).all(...scope.args, ...ids);
          if (rows.length !== ids.length) notFound();
        }
        const write = db.prepare('INSERT INTO notification_reads(user_id,activity_id,read_at) VALUES(?,?,?) ON CONFLICT(user_id,activity_id) DO NOTHING');
        rows.forEach(row => { count += Number(write.run(user.id, row.id, nowIso()).changes); });
      });
      json(response, 200, { updated: count, unreadCount: notifications(db, user).unreadCount }); return;
    }
    if (method === 'PATCH' && pathname === '/api/profile') {
      const body = allowFields(await readJson(request), ['name', 'paymentMethod', 'usdtAddress', 'paypalEmail']);
      const updatedUser = transaction(db, () => {
      const current = db.prepare('SELECT * FROM users WHERE id=?').get(user.id);
      if (!current) notFound();
      const name = has(body, 'name') ? text(body.name, 'name', 100, true) : current.name;
      if (name.length < 2) invalid('name', 'Enter at least 2 characters.');
      const paymentMethod = has(body, 'paymentMethod') ? choice(body.paymentMethod, [null, ...paymentMethods], 'paymentMethod') : current.payment_method;
      const usdtAddress = has(body, 'usdtAddress') ? text(body.usdtAddress, 'usdtAddress', 100) : current.usdt_address;
      const paypalEmail = has(body, 'paypalEmail') ? (body.paypalEmail ? email(body.paypalEmail, 'paypalEmail') : '') : current.paypal_email;
      if (usdtAddress && !tronAddress(usdtAddress)) invalid('usdtAddress', 'Enter a valid TRON (TRC20) address beginning with T.');
      if (paymentMethod === 'usdt_trc20' && !usdtAddress) invalid('usdtAddress', 'Enter the recipient TRC20 address.');
      if (paymentMethod === 'paypal' && !paypalEmail) invalid('paypalEmail', 'Enter the recipient PayPal email.');
      db.prepare('UPDATE users SET name=?,payment_method=?,usdt_address=?,paypal_email=? WHERE id=?').run(name, paymentMethod, usdtAddress, paypalEmail, user.id);
      return publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(user.id));
      });
      json(response, 200, { user: updatedUser }); return;
    }
    if (method === 'POST' && pathname === '/api/consoles') {
      const body = await readJson(request, 7 * 1024 * 1024);
      if (['password', 'googlePassword', 'accountPassword'].some(key => has(body, key))) invalid('accountEmail', 'Never submit your Google account password.');
      allowFields(body, [...submissionFields, 'clientId']);
      let clientId = user.id;
      let clientEmail = user.email;
      if (user.role === 'team') {
        clientId = text(body.clientId, 'clientId', 100, true);
        const selectedClient = db.prepare("SELECT id,email FROM users WHERE id=? AND role='client'").get(clientId);
        if (!selectedClient) invalid('clientId', 'Choose an existing client.');
        clientEmail = selectedClient.email;
      } else if (has(body, 'clientId') && body.clientId !== user.id) throw new ApiError(403, 'ownership_rejected', 'You can submit consoles for your account only.');
      const screenshot = submissionScreenshot(body, { attachmentData, ApiError, invalid });
      const data = submissionData(body, null, clientEmail);
      requireSubmissionEvidence(data, screenshot, false, { ApiError });
      const { name, googlePlayId, consoleUrl, accountEmail, country, accountType, accountTypeProvided, createdDate, dealType, contactMethod, contactValue } = data;
      const id = newId();
      const stamp = nowIso();
      transaction(db, () => {
        uniqueConsole(data);
        db.prepare('INSERT INTO consoles (id,client_id,name,google_play_id,console_url,account_email,country,account_type,account_type_provided,created_date,deal_type,status,price_period,submitted_at,updated_at,contact_method,contact_value) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id, clientId, name, googlePlayId, consoleUrl, accountEmail, country, accountType, accountTypeProvided, createdDate, dealType, 'account_review', dealType === 'rent' ? 'weekly' : 'once', stamp, stamp, contactMethod, contactValue);
        if (screenshot) {
          db.prepare('INSERT INTO attachments VALUES (?,?,?,?,?,?,?,?)').run(newId(), id, user.id, screenshot.name, screenshot.mime, screenshot.bytes.length, screenshot.bytes, stamp);
          activity(db, clientId, id, user.id, 'attachment_added', `${screenshot.name} attached to ${name}.`);
        }
        activity(db, clientId, id, user.id, 'console_created', `${name} submitted for account review.`);
      });
      json(response, 201, { console: publicConsole(db.prepare('SELECT * FROM consoles WHERE id=?').get(id)) }); return;
    }
    let match = pathname.match(/^\/api\/consoles\/([^/]+)$/);
    if (match && method === 'GET') {
      const row = ownedConsole(match[1], user);
      json(response, 200, { console: publicConsole(row), client: publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(row.client_id)),
        applications: db.prepare('SELECT * FROM applications WHERE console_id=? ORDER BY created_at DESC,rowid DESC').all(row.id).map(publicApplication),
        payments: db.prepare('SELECT * FROM payments WHERE console_id=? ORDER BY created_at DESC,rowid DESC').all(row.id).map(publicPayment),
        notes: listNotes(db, row.id), attachments: listAttachments(db, row.id), activity: listActivity(db, 'WHERE a.console_id=?', [row.id]) }); return;
    }
    if (match && method === 'PATCH') {
      team(user);
      const body = allowFields(await readJson(request), ['status', 'price', 'pricePeriod', 'reviewNote', 'updatedAt']);
      const updatedConsole = transaction(db, () => {
      const row = ownedConsole(match[1], user);
      activeConsole(row);
      checkVersion(body, row);
      const status = choice(body.status, accountStatuses, 'status', row.status);
      const priceCents = has(body, 'price') ? money(body.price, 'price', { nullable: true }) : row.price_cents;
      const pricePeriod = choice(body.pricePeriod, ['once', 'weekly', 'monthly'], 'pricePeriod', row.price_period);
      const reviewNote = has(body, 'reviewNote') ? text(body.reviewNote, 'reviewNote', 4000) : row.review_note;
      if (status === 'account_rejected' && !reviewNote) invalid('reviewNote', 'Add a reason for the decision.');
      if (row.status === 'account_approved' && status !== 'account_approved' && db.prepare("SELECT id FROM applications WHERE console_id=? AND status IN ('app_preparing','app_moderation','app_live') LIMIT 1").get(row.id)) throw new ApiError(409, 'console_has_active_apps', 'Resolve active applications before changing this account approval.');
      const stamp = nextStamp(row.updated_at);
      const reviewedAt = status === 'account_review' ? null : row.status === status && row.reviewed_at ? row.reviewed_at : stamp;
      db.prepare('UPDATE consoles SET status=?,price_cents=?,price_period=?,review_note=?,reviewed_at=?,updated_at=? WHERE id=?').run(status, priceCents, pricePeriod, reviewNote, reviewedAt, stamp, row.id);
      activity(db, row.client_id, row.id, user.id, 'console_reviewed', `Account review updated for ${row.name}.`);
      return publicConsole(db.prepare('SELECT * FROM consoles WHERE id=?').get(row.id));
      });
      json(response, 200, { console: updatedConsole }); return;
    }
    match = pathname.match(/^\/api\/consoles\/([^/]+)\/submission$/);
    if (match && method === 'PATCH') {
      const body = allowFields(await readJson(request, 7 * 1024 * 1024), [...submissionFields, 'updatedAt']);
      const screenshot = submissionScreenshot(body, { attachmentData, ApiError, invalid });
      const updatedConsole = transaction(db, () => {
      const row = ownedConsole(match[1], user);
      activeConsole(row);
      checkVersion(body, row);
      if (user.role !== 'team' && (!['account_review', 'account_rejected'].includes(row.status)
        || db.prepare('SELECT id FROM applications WHERE console_id=? LIMIT 1').get(row.id)
        || db.prepare('SELECT id FROM payments WHERE console_id=? LIMIT 1').get(row.id))) throw new ApiError(403, 'submission_locked', 'Ask the Aureon team to update this console submission.');
      const data = submissionData(body, row);
      const existingImage = db.prepare("SELECT id FROM attachments WHERE console_id=? AND mime IN ('image/png','image/jpeg','image/webp') LIMIT 1").get(row.id);
      requireSubmissionEvidence(data, screenshot, existingImage, { ApiError });
      if (screenshot && db.prepare('SELECT COUNT(*) AS count FROM attachments WHERE console_id=?').get(row.id).count >= 20) throw new ApiError(409, 'attachment_limit', 'Each console can have up to 20 attachments.');
      const resubmitted = user.role !== 'team' && row.status === 'account_rejected';
      const stamp = nextStamp(row.updated_at);
      uniqueConsole(data, row.id);
      db.prepare('UPDATE consoles SET name=?,google_play_id=?,console_url=?,account_email=?,country=?,account_type=?,account_type_provided=?,created_date=?,deal_type=?,status=?,review_note=?,reviewed_at=?,updated_at=?,contact_method=?,contact_value=? WHERE id=?')
          .run(data.name, data.googlePlayId, data.consoleUrl, data.accountEmail, data.country, data.accountType, data.accountTypeProvided, data.createdDate, data.dealType,
            resubmitted ? 'account_review' : row.status, resubmitted ? '' : row.review_note, resubmitted ? null : row.reviewed_at, stamp, data.contactMethod, data.contactValue, row.id);
      if (screenshot) {
        db.prepare('INSERT INTO attachments VALUES (?,?,?,?,?,?,?,?)').run(newId(), row.id, user.id, screenshot.name, screenshot.mime, screenshot.bytes.length, screenshot.bytes, stamp);
        activity(db, row.client_id, row.id, user.id, 'attachment_added', `${screenshot.name} attached to ${data.name}.`);
      }
      activity(db, row.client_id, row.id, user.id, resubmitted ? 'console_resubmitted' : 'console_updated', `${row.name} submission ${resubmitted ? 'resubmitted for review' : 'updated'}.`);
      return publicConsole(db.prepare('SELECT * FROM consoles WHERE id=?').get(row.id));
      });
      json(response, 200, { console: updatedConsole }); return;
    }
    match = pathname.match(/^\/api\/consoles\/([^/]+)\/archive$/);
    if (match && method === 'POST') {
      team(user);
      const body = allowFields(await readJson(request), ['archived', 'updatedAt']);
      const updatedConsole = transaction(db, () => {
      const row = ownedConsole(match[1], user);
      checkVersion(body, row);
      if (typeof body.archived !== 'boolean') invalid('archived', 'Choose whether to archive or restore the console.');
      if (Boolean(row.archived_at) !== body.archived) {
        const stamp = nextStamp(row.updated_at);
        db.prepare('UPDATE consoles SET archived_at=?,updated_at=? WHERE id=?').run(body.archived ? stamp : null, stamp, row.id);
        activity(db, row.client_id, row.id, user.id, body.archived ? 'console_archived' : 'console_restored', `${row.name} was ${body.archived ? 'archived' : 'restored'}.`);
      }
      return publicConsole(db.prepare('SELECT * FROM consoles WHERE id=?').get(row.id));
      });
      json(response, 200, { console: updatedConsole }); return;
    }
    match = pathname.match(/^\/api\/consoles\/([^/]+)\/attachments$/);
    if (match && method === 'POST') {
      limit(`upload:${user.id}`, 60, 3600000);
      const data = attachmentData(await readJson(request, 7 * 1024 * 1024));
      const id = newId();
      transaction(db, () => {
        const row = ownedConsole(match[1], user);
        activeConsole(row);
        if (db.prepare('SELECT COUNT(*) AS count FROM attachments WHERE console_id=?').get(row.id).count >= 20) throw new ApiError(409, 'attachment_limit', 'Each console can have up to 20 attachments.');
        db.prepare('INSERT INTO attachments VALUES (?,?,?,?,?,?,?,?)').run(id, row.id, user.id, data.name, data.mime, data.bytes.length, data.bytes, nowIso());
        activity(db, row.client_id, row.id, user.id, 'attachment_added', `${data.name} attached to ${row.name}.`);
      });
      json(response, 201, { attachment: listAttachments(db, match[1]).find(item => item.id === id) }); return;
    }
    match = pathname.match(/^\/api\/attachments\/([^/]+)\/download$/);
    if (match && ['GET', 'HEAD'].includes(method)) {
      const item = db.prepare('SELECT id,console_id FROM attachments WHERE id=?').get(match[1]);
      if (!item) notFound();
      ownedConsole(item.console_id, user);
      const attachment = db.prepare('SELECT * FROM attachments WHERE id=?').get(item.id);
      const fallbackName = attachment.name.replace(/[^\x20-\x7e]|["\\]/g, '_');
      response.writeHead(200, { 'Content-Type': attachment.mime, 'Content-Length': attachment.size,
        'Content-Disposition': `attachment; filename="${fallbackName}"; filename*=UTF-8''${encodeURIComponent(attachment.name)}`, 'Cache-Control': 'no-store' });
      response.end(method === 'HEAD' ? undefined : Buffer.from(attachment.contents)); return;
    }
    match = pathname.match(/^\/api\/attachments\/([^/]+)$/);
    if (match && method === 'DELETE') {
      transaction(db, () => {
      const attachment = db.prepare('SELECT id,console_id,author_id,name FROM attachments WHERE id=?').get(match[1]);
      if (!attachment) notFound();
      const row = ownedConsole(attachment.console_id, user);
      if (user.role !== 'team' && attachment.author_id !== user.id) throw new ApiError(403, 'attachment_forbidden', 'Only the uploader or Aureon team can remove this attachment.');
      db.prepare('DELETE FROM attachments WHERE id=?').run(attachment.id);
      activity(db, row.client_id, row.id, user.id, 'attachment_removed', `${attachment.name} removed from ${row.name}.`);
      });
      json(response, 200, { ok: true }); return;
    }
    match = pathname.match(/^\/api\/consoles\/([^/]+)\/notes$/);
    if (match && method === 'POST') {
      const body = allowFields(await readJson(request), ['body']);
      const note = text(body.body, 'body', 4000, true);
      const id = newId();
      transaction(db, () => {
        const row = ownedConsole(match[1], user);
        activeConsole(row);
        db.prepare('INSERT INTO notes VALUES (?,?,?,?,?)').run(id, row.id, user.id, note, nowIso());
        activity(db, row.client_id, row.id, user.id, 'note_added', `A note was added to ${row.name}.`);
      });
      json(response, 201, { note: listNotes(db, match[1]).find(item => item.id === id) }); return;
    }
    match = pathname.match(/^\/api\/consoles\/([^/]+)\/applications$/);
    if (match && method === 'POST') {
      team(user);
      const data = applicationData(await readJson(request));
      const id = newId();
      const stamp = nowIso();
      transaction(db, () => {
        const row = ownedConsole(match[1], user);
        activeConsole(row);
        if (row.status !== 'account_approved') throw new ApiError(409, 'console_not_approved', 'Approve the account before adding an application.');
        db.prepare('INSERT INTO applications VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id, row.id, data.name, data.packageName, data.storeUrl, data.version, data.status, data.reviewDate, data.liveDate, data.updateDate, data.bannedDate, data.reviewNote, stamp, stamp);
        activity(db, row.client_id, row.id, user.id, 'application_created', `${data.name} added to ${row.name}.`);
      });
      json(response, 201, { application: publicApplication(db.prepare('SELECT * FROM applications WHERE id=?').get(id)) }); return;
    }
    match = pathname.match(/^\/api\/applications\/([^/]+)$/);
    if (match && method === 'PATCH') {
      team(user);
      const body = await readJson(request);
      const updatedApplication = transaction(db, () => {
      const existing = db.prepare('SELECT * FROM applications WHERE id=?').get(match[1]);
      if (!existing) notFound();
      const row = ownedConsole(existing.console_id, user);
      activeConsole(row);
      checkVersion(body, existing);
      const data = applicationData(body, existing);
      db.prepare('UPDATE applications SET name=?,package_name=?,store_url=?,version=?,status=?,review_date=?,live_date=?,update_date=?,banned_date=?,review_note=?,updated_at=? WHERE id=?').run(data.name, data.packageName, data.storeUrl, data.version, data.status, data.reviewDate, data.liveDate, data.updateDate, data.bannedDate, data.reviewNote, nextStamp(existing.updated_at), existing.id);
      activity(db, row.client_id, row.id, user.id, 'application_updated', `${data.name} application details updated.`);
      return publicApplication(db.prepare('SELECT * FROM applications WHERE id=?').get(existing.id));
      });
      json(response, 200, { application: updatedApplication }); return;
    }
    match = pathname.match(/^\/api\/payments(?:\/([^/]+))?$/);
    if (match && ((method === 'POST' && !match[1]) || (method === 'PATCH' && match[1]))) {
      team(user);
      const body = allowFields(await readJson(request), ['consoleId', 'clientId', 'amount', 'currency', 'method', 'recipient', 'status', 'dueDate', 'paidDate', 'reference', 'note', 'updatedAt']);
      const paymentResult = transaction(db, () => {
      const existing = match[1] ? db.prepare('SELECT * FROM payments WHERE id=?').get(match[1]) : null;
      if (match[1] && !existing) notFound();
      if (existing) checkVersion(body, existing);
      if (existing && ((has(body, 'consoleId') && body.consoleId !== existing.console_id) || (has(body, 'clientId') && body.clientId !== existing.client_id))) invalid('consoleId', 'A payment cannot be moved to another console or client.');
      const row = ownedConsole(existing?.console_id || text(body.consoleId, 'consoleId', 100, true), user);
      if (!existing) activeConsole(row);
      const client = db.prepare('SELECT * FROM users WHERE id=?').get(row.client_id);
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
      if (existing) db.prepare('UPDATE payments SET amount_units=?,currency=?,method=?,recipient=?,status=?,due_date=?,paid_date=?,reference=?,note=?,updated_at=? WHERE id=?').run(amountUnits, currency, methodValue, recipient, status, dueDate, paidDate, reference, note, stamp, id);
      else db.prepare('INSERT INTO payments VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id, row.id, row.client_id, amountUnits, currency, methodValue, recipient, status, dueDate, paidDate, reference, note, stamp, stamp);
      activity(db, row.client_id, row.id, user.id, existing ? 'payment_updated' : 'payment_created', `A ${currency} payment record was ${existing ? 'updated' : 'created'} for ${row.name}.`);
      return { created: !existing, payment: publicPayment(db.prepare('SELECT * FROM payments WHERE id=?').get(id)) };
      });
      json(response, paymentResult.created ? 201 : 200, { payment: paymentResult.payment }); return;
    }
    notFound();
  }

  async function serveStatic(request, response, pathname) {
    if (!['GET', 'HEAD'].includes(request.method)) { response.writeHead(405, { Allow: 'GET, HEAD' }); response.end(); return; }
    if (pathname === '/' || pathname === '/crm') { response.writeHead(302, { Location: '/crm/' }); response.end(); return; }
    if (!pathname.startsWith('/crm/')) { response.writeHead(404); response.end('Not found'); return; }
    let relative;
    try { relative = decodeURIComponent(pathname.slice(5)); } catch { response.writeHead(400); response.end('Invalid path'); return; }
    let filename = resolve(publicDir, relative || 'index.html');
    if (!filename.startsWith(`${publicDir}${sep}`)) { response.writeHead(404); response.end('Not found'); return; }
    try { if (!(await stat(filename)).isFile()) throw new Error(); }
    catch { if (extname(relative)) { response.writeHead(404); response.end('Not found'); return; } filename = resolve(publicDir, 'index.html'); }
    let contents;
    try { contents = await readFile(filename); }
    catch { response.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' }); response.end('CRM frontend is not built. Run npm run build in crm/ first.'); return; }
    const type = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2' }[extname(filename)] || 'application/octet-stream';
    response.writeHead(200, { 'Content-Type': type, 'Cache-Control': extname(filename) === '.html' ? 'no-store' : 'public, max-age=86400' });
    response.end(request.method === 'HEAD' ? undefined : contents);
  }

  const server = http.createServer(async (request, response) => {
    headers(response);
    try {
      const pathname = new URL(request.url, 'http://localhost').pathname;
      if (pathname.startsWith('/api/')) await api(request, response, pathname);
      else await serveStatic(request, response, pathname);
    } catch (error) {
      if (response.headersSent) { response.end(); return; }
      if (error instanceof ApiError) {
        if (error.status === 429) response.setHeader('Retry-After', '60');
        json(response, error.status, { error: { code: error.code, message: error.message, ...(error.fields ? { fields: error.fields } : {}) } });
      } else {
        console.error('CRM request failed:', error.message);
        json(response, 500, { error: { code: 'internal_error', message: 'Something went wrong. Please try again.' } });
      }
    }
  });
  server.requestTimeout = 30000;
  server.headersTimeout = 10000;
  server.on('close', () => { if (!options.db) db.close(); });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT || 4174);
  const host = process.env.HOST || '127.0.0.1';
  const server = createCrmServer();
  server.listen(port, host, () => console.log(`Aureon CRM: http://${host}:${port}/crm/`));
  const stop = () => { server.close(); server.closeIdleConnections(); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
