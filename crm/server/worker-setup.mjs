import { ApiError, allowFields, digest, email, equals, hashPassword, readJson, text } from './worker-security.mjs';
import { newId, nowIso } from './worker-store.mjs';
import { verifiedProxyIp } from './worker-proxy.mjs';

export function createTeamSetup({ createDb, login, token, setupEmail, expiresAt, publicOrigin, proxySecret }) {
  const allowedOrigins = (publicOrigin || '').split(',').map(value => { try { return new URL(value.trim()).origin; } catch { return ''; } }).filter(Boolean);
  return async request => {
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
    try {
      if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...headers, Allow: 'POST' } });
      if (!allowedOrigins.includes(request.headers.get('origin')) || request.headers.get('sec-fetch-site') === 'cross-site') throw new ApiError(403, 'origin_rejected', 'This request origin is not allowed.');
      const db = createDb();
      await db.rateLimit(`setup:${verifiedProxyIp(request, proxySecret) || request.headers.get('cf-connecting-ip') || 'unknown'}`, 10, 3600000);
      const body = allowFields(await readJson(request), ['token', 'name', 'email', 'password']);
      if (!token || !Number.isFinite(Date.parse(expiresAt)) || Date.now() > Date.parse(expiresAt) || typeof body.token !== 'string' || !equals(digest(body.token), digest(token))) throw new ApiError(403, 'setup_unavailable', 'This setup link is invalid or has expired.');
      const address = email(body.email);
      if (address !== setupEmail) throw new ApiError(403, 'setup_unavailable', 'This setup link is invalid or has expired.');
      const name = text(body.name, 'name', 100, true);
      if (name.length < 2) throw new ApiError(422, 'validation_error', 'Enter at least 2 characters.', { name: 'Enter at least 2 characters.' });
      if (typeof body.password !== 'string' || body.password.length < 10 || body.password.length > 128) throw new ApiError(422, 'validation_error', 'Use a password between 10 and 128 characters.', { password: 'Use a password between 10 and 128 characters.' });
      const hash = await hashPassword(body.password);
      await db.transaction(async () => {
        if (await db.prepare('SELECT id FROM team_setup WHERE id=1').get() || await db.prepare("SELECT id FROM users WHERE role='team' LIMIT 1").get()) throw new ApiError(409, 'setup_completed', 'The team account is already configured. Please sign in.');
        const existing = await db.prepare('SELECT id FROM users WHERE email=?').get(address);
        const id = existing?.id || newId();
        if (existing) {
          await db.prepare("UPDATE users SET role='team',name=?,password_hash=?,is_demo=0 WHERE id=?").run(name, hash, id);
          await db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
        } else await db.prepare("INSERT INTO users(id,role,name,email,password_hash,created_at) VALUES(?,'team',?,?,?,?)").run(id, name, address, hash, nowIso());
        await db.prepare('INSERT INTO team_setup VALUES(1,?,?)').run(id, nowIso());
      });
      const loginHeaders = new Headers(request.headers);
      loginHeaders.delete('content-length');
      return login(new Request(new URL('/api/auth/login', request.url), { method: 'POST', headers: loginHeaders, body: JSON.stringify({ email: address, password: body.password }) }));
    } catch (error) {
      if (!(error instanceof ApiError)) console.error('CRM setup failed:', error.message);
      return new Response(JSON.stringify({ error: { code: error.code || 'internal_error', message: error instanceof ApiError ? error.message : 'Something went wrong. Please try again.', ...(error.fields ? { fields: error.fields } : {}) } }), { status: error.status || 500, headers });
    }
  };
}
