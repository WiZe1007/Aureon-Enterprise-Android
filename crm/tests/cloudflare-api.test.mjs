import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import { createHmac } from 'node:crypto';
import { createCloudflareApiWorker } from '../../cloudflare/api-worker.mjs';
import { hashPassword } from '../server/worker-security.mjs';

const origin = 'https://platform.aureon.example';
const upstream = 'https://aureon-platform-api.owner.workers.dev';
const secret = 'test-only-cloudflare-gateway-secret-not-a-real-key';
const schema = await readFile(new URL('../../drizzle/0000_aureon.sql', import.meta.url), 'utf8');

class Statement {
  constructor(db, sql, values = []) { Object.assign(this, { db, sql, values }); }
  bind(...values) { return new Statement(this.db, this.sql, values); }
  async first() { this.db.reads++; return this.db.sqlite.prepare(this.sql).get(...this.values) || null; }
  async all() { this.db.reads++; return this.execute(); }
  execute() {
    const statement = this.db.sqlite.prepare(this.sql);
    if (statement.columns().length) {
      return { success: true, results: statement.all(...this.values), meta: { changes: 0 } };
    }
    return { success: true, results: [], meta: { changes: Number(statement.run(...this.values).changes) } };
  }
}
class D1 {
  constructor() {
    this.sqlite = new DatabaseSync(':memory:');
    this.sqlite.exec(`PRAGMA foreign_keys=ON; ${schema}`);
    this.reads = 0;
    this.writes = 0;
  }
  withSession() { return this; }
  prepare(sql) { return new Statement(this, sql); }
  async batch(statements) {
    this.writes++;
    this.sqlite.exec('BEGIN IMMEDIATE');
    try { const results = statements.map(statement => statement.execute()); this.sqlite.exec('COMMIT'); return results; }
    catch (error) { this.sqlite.exec('ROLLBACK'); throw error; }
  }
}
function setup(t) {
  const DB = new D1();
  t.after(() => DB.sqlite.close());
  return { DB, BUCKET: { async get() { return null; }, async put() {}, async delete() {} },
    AUREON_PUBLIC_ORIGIN: origin, AUREON_PROXY_SECRET: secret };
}
function request(path = '/api/auth/session', { method = 'GET', headers = {}, body, signed = true, age = 0 } = {}) {
  const values = new Headers({ Origin: origin, ...headers });
  if (headers.Origin === null) values.delete('Origin');
  const stamp = String(Date.now() - age);
  if (signed) {
    values.set('x-aureon-proxy-ip', '203.0.113.10');
    values.set('x-aureon-proxy-time', stamp);
    values.set('x-aureon-proxy-signature', createHmac('sha256', secret)
      .update(`${stamp}\n203.0.113.10\n${method}\n${path}`).digest('hex'));
  }
  if (body !== undefined) values.set('Content-Type', 'application/json');
  return new Request(`${upstream}${path}`, { method, headers: values, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}

test('own API gateway rejects unsigned, stale and tampered calls before any database access', async t => {
  const env = setup(t);
  const worker = createCloudflareApiWorker();
  const forged = request(); forged.headers.set('x-aureon-proxy-signature', '0'.repeat(64));
  for (const input of [request(undefined, { signed: false }), request(undefined, { age: 61000 }), forged]) {
    const response = await worker.fetch(input, env);
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, 'proxy_required');
    assert.equal(response.headers.get('access-control-allow-origin'), null);
  }
  assert.equal(env.DB.reads, 0); assert.equal(env.DB.writes, 0);
});

test('missing storage, unsafe public origins and missing secrets fail closed', async t => {
  const env = setup(t);
  const worker = createCloudflareApiWorker();
  for (const changes of [{ DB: null }, { BUCKET: null }, { AUREON_PROXY_SECRET: '' }, { AUREON_PUBLIC_ORIGIN: '' },
    { AUREON_PUBLIC_ORIGIN: 'http://platform.aureon.example' }, { AUREON_PUBLIC_ORIGIN: 'https://platform.aureon.example/path' },
    { AUREON_PUBLIC_ORIGIN: 'https://*.pages.dev' }, { AUREON_PUBLIC_ORIGIN: `${origin},` },
    { AUREON_PUBLIC_ORIGIN: 'https://user:password@platform.aureon.example' }]) {
    const response = await worker.fetch(request(), { ...env, ...changes });
    assert.equal(response.status, 503, JSON.stringify(changes));
    assert.match(response.headers.get('cache-control'), /no-store/);
  }
  assert.equal(env.DB.reads, 0); assert.equal(env.DB.writes, 0);
});

test('gateway refuses unrelated origins and cross-site requests even with a valid signature', async t => {
  const env = setup(t);
  const worker = createCloudflareApiWorker();
  for (const headers of [{ Origin: upstream }, { Origin: `${origin}.attacker.example` }, { 'Sec-Fetch-Site': 'cross-site' }]) {
    const response = await worker.fetch(request('/api/health', { headers }), env);
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, 'origin_rejected');
  }
  assert.equal(env.DB.reads, 0); assert.equal(env.DB.writes, 0);
});

test('deployed custom and original hostnames accept browser origins without admitting lookalike domains', async t => {
  const config = await readFile(new URL('../../cloudflare/wrangler-api.toml', import.meta.url), 'utf8');
  const origins = config.match(/^AUREON_PUBLIC_ORIGIN = "([^"]+)"/m)?.[1];
  assert.ok(origins, 'The deployed API must have an explicit browser-origin allowlist');
  const env = { ...setup(t), AUREON_PUBLIC_ORIGIN: origins };
  const worker = createCloudflareApiWorker();
  for (const browserOrigin of [
    'https://aureonenterprise-global.com', 'https://www.aureonenterprise-global.com',
    'https://aureon-enterprise-wize1007.pages.dev'
  ]) {
    const response = await worker.fetch(request('/api/health', { headers: { Origin: browserOrigin } }), env);
    assert.equal(response.status, 200, browserOrigin);
    assert.deepEqual(await response.json(), { ok: true });
  }
  const reads = env.DB.reads;
  for (const browserOrigin of [
    'https://aureonenterprise-global.com.attacker.example',
    'https://www.aureonenterprise-global.com.attacker.example',
    'https://other.pages.dev', 'http://aureonenterprise-global.com'
  ]) {
    const response = await worker.fetch(request('/api/health', { headers: { Origin: browserOrigin } }), env);
    assert.equal(response.status, 403, browserOrigin);
    assert.equal((await response.json()).error.code, 'origin_rejected');
  }
  assert.equal(env.DB.reads, reads);
  assert.equal(env.DB.writes, 0);
});

test('maintenance blocks reads and writes and never invokes session cleanup or storage', async t => {
  const env = { ...setup(t), AUREON_MAINTENANCE: '1' };
  const worker = createCloudflareApiWorker();
  for (const input of [request(), request('/api/auth/login', { method: 'POST', body: { email: 'user@example.com', password: 'testpassword' } })]) {
    const response = await worker.fetch(input, env);
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, 'maintenance');
    assert.equal(response.headers.get('retry-after'), '60');
    assert.equal(response.headers.get('set-cookie'), null);
  }
  assert.equal(env.DB.reads, 0); assert.equal(env.DB.writes, 0);
});

test('private readiness endpoint returns only ok and handles storage failure without details', async t => {
  const env = setup(t);
  const worker = createCloudflareApiWorker();
  const response = await worker.fetch(request('/api/health', { headers: { Origin: null } }), env);
  assert.equal(response.status, 200); assert.deepEqual(await response.json(), { ok: true });
  const head = await worker.fetch(request('/api/health', { method: 'HEAD' }), env);
  assert.equal(head.status, 200); assert.equal(await head.text(), '');
  const broken = { ...env, DB: { prepare() { throw new Error('private-storage-id-or-password'); }, batch() {} } };
  const failure = await worker.fetch(request('/api/health'), broken);
  assert.equal(failure.status, 503); assert.doesNotMatch(await failure.text(), /private-storage-id-or-password/);
});

test('new API deployment never exposes team bootstrap or non-API assets', async t => {
  const env = setup(t);
  const worker = createCloudflareApiWorker();
  for (const path of ['/', '/crm/', '/api/auth/setup-team', '/_aureon_migration/v1/manifest']) {
    const response = await worker.fetch(request(path, { method: 'POST', body: { token: 'test' } }), env);
    assert.equal(response.status, 404);
  }
  assert.equal(env.DB.reads, 0); assert.equal(env.DB.writes, 0);
});

test('imported team credentials keep their role and secure session while mutations still require CSRF', async t => {
  const env = setup(t);
  const worker = createCloudflareApiWorker();
  const hash = await hashPassword('Imported-password-123');
  env.DB.sqlite.prepare('INSERT INTO users(id,role,name,email,password_hash,created_at) VALUES(?,?,?,?,?,?)')
    .run('retained-team-id', 'team', 'Aureon team', 'team@example.com', hash, '2026-12-01T00:00:00.000Z');
  const login = await worker.fetch(request('/api/auth/login', { method: 'POST', body: {
    email: 'team@example.com', password: 'Imported-password-123'
  } }), env);
  assert.equal(login.status, 200);
  const authenticated = await login.json();
  assert.equal(authenticated.user.id, 'retained-team-id'); assert.equal(authenticated.user.role, 'team');
  const setCookie = login.headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly/); assert.match(setCookie, /Secure/); assert.doesNotMatch(setCookie, /Domain=/i);
  assert.equal(env.DB.sqlite.prepare('SELECT password_hash FROM users WHERE id=?').get('retained-team-id').password_hash, hash);
  const Cookie = setCookie.split(';')[0];
  const profile = await worker.fetch(request('/api/profile', { method: 'PATCH', headers: { Cookie }, body: { name: 'Changed name' } }), env);
  assert.equal(profile.status, 403); assert.equal((await profile.json()).error.code, 'csrf_rejected');
  const noOrigin = await worker.fetch(request('/api/profile', { method: 'PATCH', headers: {
    Cookie, Origin: null, 'X-CSRF-Token': authenticated.csrfToken
  }, body: { name: 'Changed name' } }), env);
  assert.equal(noOrigin.status, 403); assert.equal((await noOrigin.json()).error.code, 'origin_required');
  assert.equal(env.DB.sqlite.prepare('SELECT name FROM users WHERE id=?').get('retained-team-id').name, 'Aureon team');
});
