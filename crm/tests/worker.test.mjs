import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashPassword, digest } from '../server/worker-security.mjs';
import { createWorkerApi } from '../server/worker-api.mjs';
import { D1StoreAdapter } from '../server/worker-db.mjs';
import { businessDate } from '../server/worker-store.mjs';
import { createTeamSetup } from '../server/worker-setup.mjs';
import { clientAccessCases } from './client-access-scenarios.mjs';

// The Worker API runs against real SQLite statements, with D1's asynchronous
// result shapes and atomic batch behavior. No HTTP server or network is used.
class D1StatementDouble {
  constructor(database, sql, bindings = []) {
    this.database = database;
    this.sql = sql;
    this.bindings = bindings;
  }
  bind(...bindings) { return new D1StatementDouble(this.database, this.sql, bindings); }
  async first(column) {
    await this.database.beforeQuery?.({ method: 'first', sql: this.sql, bindings: this.bindings });
    const result = this.database.sqlite.prepare(this.sql).get(...this.bindings);
    return result ? column === undefined ? { ...result } : result[column] ?? null : null;
  }
  async all() {
    await this.database.beforeQuery?.({ method: 'all', sql: this.sql, bindings: this.bindings });
    return this.executeSync();
  }
  async run() {
    await this.database.beforeQuery?.({ method: 'run', sql: this.sql, bindings: this.bindings });
    return this.executeSync();
  }
  async raw({ columnNames = false } = {}) {
    await this.database.beforeQuery?.({ method: 'raw', sql: this.sql, bindings: this.bindings });
    const statement = this.database.sqlite.prepare(this.sql);
    const columns = statement.columns().map(column => column.name);
    const rows = statement.all(...this.bindings).map(row => columns.map(column => row[column]));
    return columnNames ? [columns, ...rows] : rows;
  }
  executeSync() {
    const statement = this.database.sqlite.prepare(this.sql);
    const returnsRows = statement.columns().length > 0;
    let results = [], changes = 0, lastRowId = 0;
    if (returnsRows) {
      results = statement.all(...this.bindings).map(row => ({ ...row }));
      if (!/^\s*(?:SELECT|PRAGMA|EXPLAIN)\b/i.test(this.sql)) {
        const result = this.database.sqlite.prepare('SELECT changes() AS changes, last_insert_rowid() AS last_id').get();
        changes = Number(result.changes); lastRowId = Number(result.last_id);
      }
    } else {
      const result = statement.run(...this.bindings);
      changes = Number(result.changes); lastRowId = Number(result.lastInsertRowid);
    }
    return { success: true, results, meta: { changes, last_row_id: lastRowId, duration: 0,
      served_by: 'sqlite-test-double', rows_read: results.length, rows_written: changes } };
  }
}

class D1DatabaseDouble {
  constructor(filename = ':memory:') {
    this.sqlite = new DatabaseSync(filename);
    this.sqlite.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    this.beforeQuery = null;
    this.afterBatch = null;
  }
  prepare(sql) { return new D1StatementDouble(this, sql); }
  withSession() { return this; }
  getBookmark() { return 'worker-test-bookmark'; }
  async exec(sql) { this.sqlite.exec(sql); return { count: 1, duration: 0 }; }
  async batch(statements) {
    await this.beforeQuery?.({ method: 'batch', sql: statements.map(statement => statement.sql).join('\n') });
    this.sqlite.exec('BEGIN IMMEDIATE');
    let results;
    try {
      results = statements.map(statement => statement.executeSync());
      this.sqlite.exec('COMMIT');
    } catch (error) {
      this.sqlite.exec('ROLLBACK');
      throw error;
    }
    await this.afterBatch?.({ statements, results });
    return results;
  }
  close() { this.sqlite.close(); }
}

class R2BucketDouble {
  constructor() {
    this.objects = new Map();
    this.failNextPut = false;
    this.failNextDelete = false;
    this.afterPut = null;
  }
  async put(key, value, options = {}) {
    if (this.failNextPut) { this.failNextPut = false; throw new Error('R2 test storage is unavailable'); }
    const bytes = typeof value === 'string' ? Buffer.from(value)
      : value instanceof ArrayBuffer ? Buffer.from(value)
      : ArrayBuffer.isView(value) ? Buffer.from(value.buffer, value.byteOffset, value.byteLength)
      : Buffer.from(await new Response(value).arrayBuffer());
    const record = { bytes: Buffer.from(bytes), httpMetadata: { ...(options.httpMetadata || {}) },
      customMetadata: { ...(options.customMetadata || {}) }, etag: createHash('md5').update(bytes).digest('hex') };
    this.objects.set(key, record);
    await this.afterPut?.(key);
    return { key, size: bytes.length, etag: record.etag, httpEtag: `"${record.etag}"` };
  }
  async get(key) {
    const record = this.objects.get(key);
    if (!record) return null;
    const bytes = Buffer.from(record.bytes);
    return { key, size: bytes.length, etag: record.etag, httpEtag: `"${record.etag}"`,
      httpMetadata: { ...record.httpMetadata }, customMetadata: { ...record.customMetadata },
      body: new Response(bytes).body,
      arrayBuffer: async () => Uint8Array.from(bytes).buffer,
      text: async () => bytes.toString('utf8'),
      writeHttpMetadata(headers) {
        if (record.httpMetadata.contentType) headers.set('Content-Type', record.httpMetadata.contentType);
        if (record.httpMetadata.contentDisposition) headers.set('Content-Disposition', record.httpMetadata.contentDisposition);
        if (record.httpMetadata.cacheControl) headers.set('Cache-Control', record.httpMetadata.cacheControl);
      }
    };
  }
  async head(key) { return this.get(key); }
  async delete(keys) {
    if (this.failNextDelete) { this.failNextDelete = false; throw new Error('R2 test deletion is unavailable'); }
    for (const key of Array.isArray(keys) ? keys : [keys]) this.objects.delete(key);
  }
}

test('D1 test double keeps bound values separate, returns D1 results, and rolls back whole batches', async t => {
  const d1 = new D1DatabaseDouble(); t.after(() => d1.close());
  await d1.exec('CREATE TABLE records (id TEXT PRIMARY KEY, name TEXT NOT NULL);');
  const original = d1.prepare('INSERT INTO records VALUES (?, ?)');
  const first = await original.bind('a', "A quote's value").run();
  assert.equal(first.meta.changes, 1);
  const second = await original.bind('b', 'Second').run(); assert.equal(second.meta.changes, 1);
  assert.equal(await d1.prepare('SELECT name FROM records WHERE id=?').bind('a').first('name'), "A quote's value");
  assert.equal(await d1.prepare('SELECT name FROM records WHERE id=?').bind('missing').first(), null);
  const all = await d1.prepare('SELECT * FROM records ORDER BY id').all(); assert.equal(all.success, true); assert.equal(all.results.length, 2);
  await assert.rejects(d1.batch([original.bind('c', 'Should roll back'), original.bind('a', 'Duplicate')]), /UNIQUE/);
  assert.equal(await d1.prepare('SELECT name FROM records WHERE id=?').bind('c').first(), null);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS total FROM records').first()).total, 2);
  const returned = await d1.batch([d1.prepare('UPDATE records SET name=? WHERE id=? RETURNING id,name').bind('Changed', 'b')]);
  assert.equal(returned[0].results[0].name, 'Changed'); assert.equal(returned[0].meta.changes, 1);
});

test('R2 test double preserves private object bytes and metadata independently of returned buffers', async () => {
  const bucket = new R2BucketDouble();
  const original = new Uint8Array([0, 1, 127, 255]);
  await bucket.put('attachments/console/file', original, { httpMetadata: { contentType: 'image/png' } });
  original[0] = 99;
  const result = await bucket.get('attachments/console/file');
  assert.deepEqual(Buffer.from(await result.arrayBuffer()), Buffer.from([0, 1, 127, 255]));
  const headers = new Headers(); result.writeHttpMetadata(headers); assert.equal(headers.get('content-type'), 'image/png');
  await bucket.delete('attachments/console/file'); assert.equal(await bucket.get('attachments/console/file'), null);
});

const origin = 'https://crm.test';
const clientPassword = 'WorkerClientPassword!2026';
const teamPassword = 'WorkerTeamPassword!2026';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+lmGQAAAAASUVORK5CYII=', 'base64');
const imagePayload = { name: 'Evidence.png', mime: 'image/png', dataBase64: png.toString('base64') };

test('Worker generic console URLs do not identify an account or block unrelated developer IDs', async t => {
  const { client } = await fixture(t);
  const owner = client(), other = client();
  await owner.register('generic-owner@example.com');
  await other.register('generic-other@example.com');
  const details = { name: 'Developer studio', accountEmail: 'developer@example.com', country: 'Ukraine', consoleUrl: 'https://play.google.com/console/' };
  const unidentified = await owner.request('/api/consoles', { method: 'POST', body: details });
  assert.equal(unidentified.status, 422);
  assert.ok(unidentified.body.error.fields.consoleUrl);
  const first = await owner.request('/api/consoles', { method: 'POST', body: { ...details, googlePlayId: '710000001' } });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  const second = await other.request('/api/consoles', { method: 'POST', body: { ...details, googlePlayId: '710000002' } });
  assert.equal(second.status, 201, JSON.stringify(second.body));
  const duplicate = await other.request('/api/consoles', { method: 'POST', body: { ...details, googlePlayId: '', consoleUrl: 'https://play.google.com/console/u/4/developers/710000001/app-list' } });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.code, 'console_identity_exists');
});

async function fixture(t, { persistent = false, seedTeam = true } = {}) {
  const directory = persistent ? await mkdtemp(join(tmpdir(), 'aureon-worker-test-')) : null;
  const filename = directory ? join(directory, 'worker.sqlite') : ':memory:';
  let d1 = new D1DatabaseDouble(filename);
  await d1.exec(await readFile(new URL('../../drizzle/0000_aureon.sql', import.meta.url), 'utf8'));
  const teamId = randomUUID();
  if (seedTeam) await d1.prepare('INSERT INTO users(id,role,name,email,password_hash,created_at) VALUES(?,?,?,?,?,?)')
    .bind(teamId, 'team', 'Worker Team', 'team@example.com', await hashPassword(teamPassword), new Date().toISOString()).run();
  const bucket = new R2BucketDouble();
  const createHandler = () => createWorkerApi({ createDb: () => new D1StoreAdapter(d1), bucket, publicOrigin: origin });
  let handler = createHandler();
  t.after(async () => {
    d1.close();
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  function client() {
    const state = { cookie: '', csrf: '', user: null };
    return Object.assign(state, {
      async request(path, { method = 'GET', body, headers = {}, csrf = true } = {}) {
        const requestHeaders = new Headers({
          ...(state.cookie ? { Cookie: state.cookie } : {}),
          ...(!['GET', 'HEAD'].includes(method) ? { Origin: origin } : {}),
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(csrf && state.csrf ? { 'X-CSRF-Token': state.csrf } : {}),
          ...headers
        });
        const response = await handler(new Request(`${origin}${path}`, {
          method, headers: requestHeaders, ...(body !== undefined ? { body: JSON.stringify(body) } : {})
        }));
        if (response.headers.has('set-cookie')) state.cookie = response.headers.get('set-cookie').split(';')[0];
        const bytes = Buffer.from(await response.arrayBuffer());
        const result = response.headers.get('content-type')?.includes('application/json')
          ? JSON.parse(bytes.toString('utf8')) : bytes;
        if (result?.csrfToken) state.csrf = result.csrfToken;
        if (result?.user) state.user = result.user;
        return { status: response.status, body: result, headers: response.headers };
      },
      async register(email = 'client@example.com') {
        const result = await this.request('/api/auth/register', {
          method: 'POST', body: { name: 'Worker Client', email, password: clientPassword }
        });
        assert.equal(result.status, 201, JSON.stringify(result.body));
        return result;
      },
      async login(email = 'team@example.com', password = teamPassword) {
        const result = await this.request('/api/auth/login', { method: 'POST', body: { email, password } });
        assert.equal(result.status, 200, JSON.stringify(result.body));
        return result;
      }
    });
  }
  return {
    get d1() { return d1; }, bucket, teamId, client,
    handle(request) { return handler(request); },
    restart() {
      assert.ok(directory, 'Restart tests must use an isolated file-backed database.');
      d1.close(); d1 = new D1DatabaseDouble(filename); handler = createHandler();
    },
    recreateHandler() { handler = createHandler(); }
  };
}

let developerSequence = 700000000;
async function submitConsole(client, overrides = {}) {
  const developerId = String(++developerSequence);
  const result = await client.request('/api/consoles', {
    method: 'POST', body: {
      name: 'Worker Studio', googlePlayId: developerId,
      consoleUrl: `https://play.google.com/console/u/0/developers/${developerId}`,
      accountEmail: 'play@example.com', country: 'Ukraine', accountType: 'organization',
      dealType: 'rent', createdDate: '2024-06-15', ...overrides
    }
  });
  assert.equal(result.status, 201, JSON.stringify(result.body));
  return result.body.console;
}

function testTronAddress() {
  const payload = Buffer.concat([Buffer.from([0x41]), createHash('sha256').update('Aureon worker test address').digest().subarray(0, 20)]);
  const checksum = createHash('sha256').update(createHash('sha256').update(payload).digest()).digest().subarray(0, 4);
  let value = BigInt(`0x${Buffer.concat([payload, checksum]).toString('hex')}`);
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let encoded = '';
  while (value) { encoded = alphabet[Number(value % 58n)] + encoded; value /= 58n; }
  return encoded;
}

function assertStatus(result, expected) {
  const message = result.status === expected ? undefined : Buffer.isBuffer(result.body)
    ? `Unexpected binary response (${result.body.length} bytes)` : JSON.stringify(result.body);
  assert.equal(result.status, expected, message);
  return result.body;
}

clientAccessCases(test, 'D1 Worker', async t => {
  const f = await fixture(t);
  return {...f, submitConsole,
    readUser: id => f.d1.prepare('SELECT * FROM users WHERE id=?').bind(id).first(),
    sessionCount: async id => (await f.d1.prepare('SELECT COUNT(*) AS count FROM sessions WHERE user_id=?').bind(id).first()).count,
    audit: async id => (await f.d1.prepare("SELECT * FROM activity WHERE client_id=? AND kind='client_access_updated'").bind(id).all()).results,
    markDemo: id => f.d1.prepare('UPDATE users SET is_demo=1 WHERE id=?').bind(id).run()};
}, {teamPassword, clientPassword});

test('Worker access changes reject an administrator session revoked during reauthentication', async t => {
  const {d1, client} = await fixture(t);
  const owner = client(), team = client(); await owner.register(); await team.login();
  const original = await d1.prepare('SELECT * FROM users WHERE id=?').bind(owner.user.id).first();
  let revoked = false;
  d1.beforeQuery = async ({method, sql}) => {
    if (!revoked && method === 'first' && sql === 'SELECT user_id,expires_at FROM sessions WHERE cookie_hash=?') {
      revoked = true; d1.beforeQuery = null;
      await d1.prepare('DELETE FROM sessions WHERE user_id=?').bind(team.user.id).run();
    }
  };
  assertStatus(await team.request(`/api/clients/${owner.user.id}/access`, {method: 'PATCH', body: {
    email: 'changed@example.com', newPassword: 'UpdatedClientPassword!2026', currentPassword: teamPassword
  }}), 401);
  assert.equal(revoked, true);
  assert.deepEqual(await d1.prepare('SELECT * FROM users WHERE id=?').bind(owner.user.id).first(), original);
  assert.equal((await d1.prepare("SELECT COUNT(*) AS count FROM activity WHERE kind='client_access_updated'").first()).count, 0);
  assertStatus(await owner.request('/api/dashboard'), 200);
});

test('Worker old-email login cannot recreate a session after an administrator access change', async t => {
  const {d1, client} = await fixture(t);
  const owner = client(), team = client(); await owner.register(); await team.login();
  let changed = false;
  d1.beforeQuery = async ({method, sql, bindings}) => {
    if (!changed && method === 'first' && sql === 'SELECT password_hash,is_demo,email FROM users WHERE id=?' && bindings[0] === owner.user.id) {
      changed = true; d1.beforeQuery = null;
      assertStatus(await team.request(`/api/clients/${owner.user.id}/access`, {method: 'PATCH', body: {
        email: 'changed@example.com', currentPassword: teamPassword
      }}), 200);
    }
  };
  assertStatus(await client().request('/api/auth/login', {method: 'POST', body: {
    email: 'client@example.com', password: clientPassword
  }}), 409);
  assert.equal(changed, true);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS count FROM sessions WHERE user_id=?').bind(owner.user.id).first()).count, 0);
  assertStatus(await owner.request('/api/dashboard'), 401);
  await client().login('changed@example.com', clientPassword);
});

test('Worker authentication rotates secure cookies, hashes credentials, rejects escalation and revokes logout', async t => {
  const { d1, client } = await fixture(t);
  const owner = client();
  const anonymous = assertStatus(await owner.request('/api/auth/session'), 200);
  const oldCookie = owner.cookie;
  assert.equal(anonymous.user, null);
  const registration = await owner.register();
  assert.equal(registration.body.user.role, 'client');
  assert.equal(registration.body.user.passwordHash, undefined);
  assert.notEqual(owner.cookie, oldCookie);
  assert.notEqual(owner.csrf, anonymous.csrfToken);
  assert.match(registration.headers.get('set-cookie'), /HttpOnly; SameSite=Lax; Path=\//);
  assert.match(registration.headers.get('set-cookie'), /; Secure$/);
  assert.equal(registration.headers.get('cache-control'), 'no-store');
  const stored = await d1.prepare('SELECT password_hash FROM users WHERE id=?').bind(owner.user.id).first();
  assert.match(stored.password_hash, /^scrypt:16384:8:1:/);
  assert.ok(!stored.password_hash.includes(clientPassword));
  assertStatus(await client().request('/api/auth/register', { method: 'POST', body: {
    name: 'Escalation', email: 'escalation@example.com', password: clientPassword, role: 'team'
  } }), 422);
  assertStatus(await client().request('/api/auth/login', { method: 'POST', body: {
    email: 'client@example.com', password: 'IncorrectPassword!2026'
  } }), 401);
  assertStatus(await client().request('/api/auth/register', { method: 'POST', body: {
    name: 'Duplicate', email: 'CLIENT@example.com', password: clientPassword
  } }), 409);
  assertStatus(await owner.request('/api/auth/logout', { method: 'POST' }), 200);
  assertStatus(await owner.request('/api/dashboard'), 401);
  await owner.login('client@example.com', clientPassword);
  assert.equal(assertStatus(await owner.request('/api/auth/session'), 200).user.id, owner.user.id);
});

test('Worker mutations require allowed Origin and CSRF without changing profile data on rejection', async t => {
  const { client } = await fixture(t);
  const owner = client(); await owner.register();
  const mutation = { method: 'PATCH', body: { name: 'Changed Name' } };
  for (const extra of [
    { csrf: false }, { headers: { Origin: 'https://attacker.test' } },
    { headers: { 'Sec-Fetch-Site': 'cross-site' } }, { headers: { 'X-CSRF-Token': 'é'.repeat(43) } }
  ]) assertStatus(await owner.request('/api/profile', { ...mutation, ...extra }), 403);
  assert.equal(assertStatus(await owner.request('/api/auth/session'), 200).user.name, 'Worker Client');
  assertStatus(await owner.request('/api/profile', mutation), 200);
  assertStatus(await client().request('/api/auth/login', {
    method: 'POST', headers: { Origin: 'https://attacker.test' },
    body: { email: 'team@example.com', password: teamPassword }
  }), 403);
});

test('Worker roles and ownership isolate dashboards, notes, applications, payment operations and console identities', async t => {
  const { client } = await fixture(t);
  const owner = client(), other = client(), team = client();
  await owner.register(); await other.register('other@example.com'); await team.login();
  const own = await submitConsole(owner);
  const theirs = await submitConsole(other, { name: 'Other Studio' });
  assertStatus(await owner.request(`/api/consoles/${theirs.id}`), 404);
  assertStatus(await other.request(`/api/consoles/${own.id}/notes`, { method: 'POST', body: { body: 'Forbidden' } }), 404);
  assertStatus(await owner.request(`/api/consoles/${own.id}`, { method: 'PATCH', body: { status: 'account_approved' } }), 403);
  assertStatus(await owner.request(`/api/consoles/${own.id}/applications`, { method: 'POST', body: { name: 'Forbidden' } }), 403);
  assertStatus(await owner.request('/api/payments', { method: 'POST', body: { consoleId: own.id, amount: 80 } }), 403);
  assertStatus(await owner.request('/api/consoles', { method: 'POST', body: {
    name: 'Hijack', googlePlayId: '900000000', accountEmail: 'play@example.com', country: 'Ukraine', clientId: other.user.id
  } }), 403);
  const note = assertStatus(await owner.request(`/api/consoles/${own.id}/notes`, {
    method: 'POST', body: { body: 'Shared note з українським текстом.' }
  }), 201).note;
  assert.equal(note.authorId, owner.user.id);
  assert.equal(assertStatus(await team.request(`/api/consoles/${own.id}`), 200).notes[0].body, note.body);
  const ownerDashboard = assertStatus(await owner.request('/api/dashboard'), 200);
  assert.deepEqual(ownerDashboard.consoles.map(row => row.id), [own.id]);
  assert.equal(ownerDashboard.clients, undefined);
  assert.ok(ownerDashboard.activity.every(row => row.consoleId === own.id));
  const teamDashboard = assertStatus(await team.request('/api/dashboard'), 200);
  assert.equal(teamDashboard.clients.length, 2);
  assert.equal(teamDashboard.consoles.length, 2);
  assertStatus(await other.request('/api/consoles', { method: 'POST', body: {
    name: 'Duplicate', googlePlayId: own.googlePlayId,
    accountEmail: 'duplicate@example.com', country: 'Ukraine'
  } }), 409);
});

test('Worker approval and application milestones validate state, calendar dates and stale versions', async t => {
  const { client } = await fixture(t);
  const owner = client(), team = client(); await owner.register(); await team.login();
  const row = await submitConsole(owner);
  const path = `/api/consoles/${row.id}`;
  assertStatus(await team.request(`${path}/applications`, { method: 'POST', body: { name: 'Too Early' } }), 409);
  assertStatus(await team.request(path, { method: 'PATCH', body: { status: 'app_live' } }), 422);
  const approved = assertStatus(await team.request(path, { method: 'PATCH', body: {
    status: 'account_approved', price: 80, pricePeriod: 'weekly', updatedAt: row.updatedAt
  } }), 200).console;
  assert.equal(approved.price, 80); assert.ok(approved.reviewedAt);
  assertStatus(await team.request(path, { method: 'PATCH', body: { price: 90, updatedAt: row.updatedAt } }), 409);
  const app = assertStatus(await team.request(`${path}/applications`, { method: 'POST', body: {
    name: 'Worker App', packageName: 'com.aureon.test', version: '1.0', status: 'app_moderation'
  } }), 201).application;
  assert.equal(app.reviewDate, businessDate());
  const live = assertStatus(await team.request(`/api/applications/${app.id}`, { method: 'PATCH', body: {
    status: 'app_live', updatedAt: app.updatedAt
  } }), 200).application;
  assert.equal(live.liveDate, businessDate());
  const updated = assertStatus(await team.request(`/api/applications/${app.id}`, { method: 'PATCH', body: {
    version: '1.1', updatedAt: live.updatedAt
  } }), 200).application;
  assert.equal(updated.updateDate, businessDate());
  for (const body of [
    { name: 'Impossible Date', reviewDate: '2025-02-29' },
    { name: 'Date Order', reviewDate: '2025-04-10', liveDate: '2025-04-09', status: 'app_live' },
    { name: 'Future Event', status: 'app_banned', bannedDate: '2099-01-01' },
    { name: 'No Date', status: 'app_live', liveDate: null },
    { name: 'Invalid Package', packageName: 'not-a-package' }
  ]) assertStatus(await team.request(`${path}/applications`, { method: 'POST', body }), 422);
  assertStatus(await team.request(path, { method: 'PATCH', body: {
    status: 'account_rejected', reviewNote: 'Must resolve the live application.'
  } }), 409);
  assertStatus(await owner.request(`/api/applications/${app.id}`, { method: 'PATCH', body: { version: '2.0' } }), 403);
});

test('Worker payment records preserve six-decimal USDT and recipient snapshots with paid-reference validation', async t => {
  const { d1, client } = await fixture(t);
  const owner = client(), other = client(), team = client();
  await owner.register(); await other.register('other@example.com'); await team.login();
  const row = await submitConsole(owner);
  const base = { consoleId: row.id, method: 'usdt_trc20', currency: 'USDT', amount: 0.000001 };
  assertStatus(await team.request('/api/payments', { method: 'POST', body: base }), 422);
  const recipient = testTronAddress();
  assertStatus(await owner.request('/api/profile', { method: 'PATCH', body: {
    paymentMethod: 'usdt_trc20', usdtAddress: recipient, paypalEmail: 'first@example.com'
  } }), 200);
  for (const amount of [0, -1, '80', 1.0000001]) {
    assertStatus(await team.request('/api/payments', { method: 'POST', body: { ...base, amount } }), 422);
  }
  const payment = assertStatus(await team.request('/api/payments', { method: 'POST', body: base }), 201).payment;
  assert.equal(payment.amount, 0.000001); assert.equal(payment.recipient, recipient);
  assert.equal((await d1.prepare('SELECT amount_units FROM payments WHERE id=?').bind(payment.id).first()).amount_units, 1);
  assertStatus(await team.request(`/api/payments/${payment.id}`, { method: 'PATCH', body: { status: 'paid' } }), 422);
  const paid = assertStatus(await team.request(`/api/payments/${payment.id}`, { method: 'PATCH', body: {
    status: 'paid', reference: 'Worker bookkeeping test reference', updatedAt: payment.updatedAt
  } }), 200).payment;
  assert.equal(paid.paidDate, businessDate());
  assertStatus(await team.request(`/api/payments/${payment.id}`, { method: 'PATCH', body: {
    note: 'Stale write', updatedAt: payment.updatedAt
  } }), 409);
  assertStatus(await team.request('/api/payments', { method: 'POST', body: {
    consoleId: row.id, method: 'paypal', currency: 'USDT', amount: 80
  } }), 422);
  assertStatus(await team.request('/api/payments', { method: 'POST', body: {
    consoleId: row.id, method: 'paypal', currency: 'USD', amount: 80.001
  } }), 422);
  const paypal = assertStatus(await team.request('/api/payments', { method: 'POST', body: {
    consoleId: row.id, method: 'paypal', currency: 'USD', amount: 80.12, dueDate: '2027-01-01'
  } }), 201).payment;
  assertStatus(await owner.request('/api/profile', { method: 'PATCH', body: { paypalEmail: 'second@example.com' } }), 200);
  const settled = assertStatus(await team.request(`/api/payments/${paypal.id}`, { method: 'PATCH', body: {
    status: 'paid', reference: 'PayPal test reference'
  } }), 200).payment;
  assert.equal(settled.recipient, 'first@example.com'); assert.equal(settled.amount, 80.12);
  assert.equal(assertStatus(await other.request('/api/dashboard'), 200).payments.length, 0);
  assert.equal(assertStatus(await owner.request('/api/dashboard'), 200).payments.length, 2);
});

test('Worker R2 attachments download exact private bytes and enforce ownership, uploader deletion and HEAD semantics', async t => {
  const { d1, bucket, client } = await fixture(t);
  const owner = client(), other = client(), team = client();
  await owner.register(); await other.register('other@example.com'); await team.login();
  const row = await submitConsole(owner);
  const uploadPath = `/api/consoles/${row.id}/attachments`;
  assertStatus(await other.request(uploadPath, { method: 'POST', body: imagePayload }), 404);
  assert.equal(bucket.objects.size, 0);
  const upload = assertStatus(await team.request(uploadPath, { method: 'POST', body: {
    ...imagePayload, name: 'Підтвердження.png'
  } }), 201).attachment;
  assert.equal(upload.objectKey, undefined); assert.equal(upload.size, png.length);
  assert.equal(bucket.objects.size, 1);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS total FROM attachment_cleanup').first()).total, 0);
  const download = await owner.request(upload.downloadUrl);
  assertStatus(download, 200); assert.deepEqual(download.body, png);
  assert.equal(download.headers.get('content-type'), 'image/png');
  assert.equal(download.headers.get('cache-control'), 'no-store');
  assert.match(download.headers.get('content-disposition'), /^attachment;/);
  assert.match(download.headers.get('content-disposition'), /filename\*=UTF-8''/);
  const head = await owner.request(upload.downloadUrl, { method: 'HEAD' });
  assertStatus(head, 200); assert.equal(head.body.length, 0); assert.equal(Number(head.headers.get('content-length')), png.length);
  assertStatus(await other.request(upload.downloadUrl), 404);
  assertStatus(await owner.request(`/api/attachments/${upload.id}`, { method: 'DELETE' }), 403);
  assert.equal(bucket.objects.size, 1);
  assertStatus(await team.request(`/api/attachments/${upload.id}`, { method: 'DELETE' }), 200);
  assert.equal(bucket.objects.size, 0);
  assertStatus(await owner.request(upload.downloadUrl), 404);
});

test('Worker attachment failures leave no accessible metadata and durable cleanup retries failed R2 deletion', async t => {
  t.mock.method(console, 'error', () => {});
  const { d1, bucket, client, recreateHandler } = await fixture(t);
  const owner = client(); await owner.register();
  const row = await submitConsole(owner);
  const uploadPath = `/api/consoles/${row.id}/attachments`;
  bucket.failNextPut = true;
  assertStatus(await owner.request(uploadPath, { method: 'POST', body: imagePayload }), 500);
  assert.equal(bucket.objects.size, 0);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS total FROM attachments').first()).total, 0);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS total FROM attachment_cleanup').first()).total, 0);
  const upload = assertStatus(await owner.request(uploadPath, { method: 'POST', body: imagePayload }), 201).attachment;
  bucket.failNextDelete = true;
  assertStatus(await owner.request(`/api/attachments/${upload.id}`, { method: 'DELETE' }), 200);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS total FROM attachments').first()).total, 0);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS total FROM attachment_cleanup').first()).total, 1);
  assert.equal(bucket.objects.size, 1);
  assertStatus(await owner.request(upload.downloadUrl), 404);
  await d1.prepare('UPDATE attachment_cleanup SET created_at=?').bind(new Date(Date.now() - 25 * 3600000).toISOString()).run();
  recreateHandler();
  assertStatus(await owner.request(uploadPath, { method: 'POST', body: imagePayload }), 201);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS total FROM attachment_cleanup').first()).total, 0);
  assert.equal(bucket.objects.size, 1, 'The stale private object is removed before the new upload is saved.');
});

test('Worker rechecks revoked sessions after an R2 write and cleans up the rejected upload', async t => {
  const { d1, bucket, client } = await fixture(t);
  const owner = client(); await owner.register();
  const row = await submitConsole(owner);
  bucket.afterPut = async () => {
    await d1.prepare('DELETE FROM sessions WHERE cookie_hash=?').bind(digest(owner.cookie.split('=')[1])).run();
  };
  assertStatus(await owner.request(`/api/consoles/${row.id}/attachments`, { method: 'POST', body: imagePayload }), 401);
  assert.equal(bucket.objects.size, 0);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS total FROM attachments').first()).total, 0);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS total FROM attachment_cleanup').first()).total, 0);
});

test('D1 adapter retries interleaved transactions atomically without lost updates or duplicate side effects', async t => {
  const { d1 } = await fixture(t);
  await d1.exec('CREATE TABLE worker_counter(id INTEGER PRIMARY KEY, value INTEGER NOT NULL); INSERT INTO worker_counter VALUES(1,0); CREATE TABLE worker_effects(id TEXT PRIMARY KEY);');
  let release;
  const barrier = new Promise(resolve => { release = resolve; });
  let arrivals = 0, attempts = 0;
  async function increment(id) {
    const db = new D1StoreAdapter(d1);
    return db.transaction(async () => {
      attempts += 1;
      const row = await db.prepare('SELECT value FROM worker_counter WHERE id=1').get();
      if (++arrivals <= 2) { if (arrivals === 2) release(); await barrier; }
      await db.prepare('UPDATE worker_counter SET value=? WHERE id=1').run(row.value + 1);
      await db.prepare('INSERT INTO worker_effects VALUES(?)').run(id);
    });
  }
  await Promise.all([increment('a'), increment('b')]);
  assert.equal((await d1.prepare('SELECT value FROM worker_counter WHERE id=1').first()).value, 2);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS total FROM worker_effects').first()).total, 2);
  assert.equal(attempts, 3, 'One revision collision must retry validation against the committed state.');
});

test('Worker optimistic versions let only one concurrent review commit and keep its activity atomic', async t => {
  const { d1, client } = await fixture(t);
  const owner = client(), team = client(); await owner.register(); await team.login();
  const row = await submitConsole(owner);
  const responses = await Promise.all([80, 90].map(price => team.request(`/api/consoles/${row.id}`, {
    method: 'PATCH', body: { status: 'account_approved', price, updatedAt: row.updatedAt }
  })));
  assert.deepEqual(responses.map(result => result.status).sort(), [200, 409]);
  const saved = assertStatus(await owner.request(`/api/consoles/${row.id}`), 200);
  const successful = responses.find(result => result.status === 200).body.console;
  assert.equal(saved.console.price, successful.price);
  assert.equal(saved.activity.filter(event => event.kind === 'console_reviewed').length, 1);
  assert.equal((await d1.prepare("SELECT COUNT(*) AS total FROM activity WHERE kind='console_reviewed'").first()).total, 1);
});

test('Worker sessions, records, notification reads and R2 metadata survive a new handler and SQLite reopen', async t => {
  const context = await fixture(t, { persistent: true });
  const owner = context.client(), team = context.client(); await owner.register(); await team.login();
  const row = await submitConsole(owner);
  assertStatus(await team.request(`/api/consoles/${row.id}/notes`, {
    method: 'POST', body: { body: 'Persistent team note.' }
  }), 201);
  const attachment = assertStatus(await owner.request(`/api/consoles/${row.id}/attachments`, {
    method: 'POST', body: imagePayload
  }), 201).attachment;
  const dashboard = assertStatus(await owner.request('/api/dashboard'), 200);
  assert.equal(dashboard.unreadCount, 1);
  assertStatus(await owner.request('/api/notifications/read', { method: 'PATCH', body: { all: true } }), 200);
  context.restart();
  const reopened = assertStatus(await owner.request('/api/dashboard'), 200);
  assert.equal(reopened.user.id, owner.user.id);
  assert.deepEqual(reopened.consoles.map(record => record.id), [row.id]);
  assert.equal(reopened.unreadCount, 0);
  assert.ok(reopened.notifications[0].readAt);
  const detail = assertStatus(await team.request(`/api/consoles/${row.id}`), 200);
  assert.equal(detail.notes[0].body, 'Persistent team note.');
  assert.equal(detail.attachments[0].id, attachment.id);
  assert.deepEqual(assertStatus(await owner.request(attachment.downloadUrl), 200), png);
});

test('Worker accepts a full 5 MiB private upload and rejects larger files without creating metadata', async t => {
  const { d1, bucket, client } = await fixture(t);
  const owner = client(); await owner.register();
  const row = await submitConsole(owner);
  const bytes = Buffer.alloc(5 * 1024 * 1024, 0x61);
  png.copy(bytes);
  const attachment = assertStatus(await owner.request(`/api/consoles/${row.id}/attachments`, {
    method: 'POST', body: { ...imagePayload, name: 'Maximum-size.png', dataBase64: bytes.toString('base64') }
  }), 201).attachment;
  assert.equal(attachment.size, bytes.length);
  const download = assertStatus(await owner.request(attachment.downloadUrl), 200);
  assert.equal(download.length, bytes.length);
  assert.equal(createHash('sha256').update(download).digest('hex'), createHash('sha256').update(bytes).digest('hex'));
  const oversized = Buffer.concat([bytes, Buffer.from([0])]);
  assertStatus(await owner.request(`/api/consoles/${row.id}/attachments`, {
    method: 'POST', body: { ...imagePayload, dataBase64: oversized.toString('base64') }
  }), 413);
  assert.equal(bucket.objects.size, 1);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS total FROM attachments').first()).total, 1);
});

test('Worker archive during an R2 upload rejects the mutation and removes the uncommitted object', async t => {
  const { d1, bucket, client } = await fixture(t);
  const owner = client(), team = client(); await owner.register(); await team.login();
  const row = await submitConsole(owner);
  bucket.afterPut = async () => {
    assertStatus(await team.request(`/api/consoles/${row.id}/archive`, {
      method: 'POST', body: { archived: true, updatedAt: row.updatedAt }
    }), 200);
  };
  assertStatus(await owner.request(`/api/consoles/${row.id}/attachments`, { method: 'POST', body: imagePayload }), 409);
  assert.equal(bucket.objects.size, 0);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS total FROM attachments').first()).total, 0);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS total FROM attachment_cleanup').first()).total, 0);
  assert.ok(assertStatus(await owner.request(`/api/consoles/${row.id}`), 200).console.archivedAt);
});

test('Worker preserves committed attachment bytes when a D1 response fails after its batch committed', async t => {
  t.mock.method(console, 'error', () => {});
  const { d1, bucket, client } = await fixture(t);
  const owner = client(); await owner.register();
  const row = await submitConsole(owner);
  d1.afterBatch = ({ statements }) => {
    if (statements.some(statement => statement.sql.startsWith('INSERT INTO attachments '))) {
      d1.afterBatch = null;
      throw new Error('Simulated lost D1 commit response');
    }
  };
  assertStatus(await owner.request(`/api/consoles/${row.id}/attachments`, { method: 'POST', body: imagePayload }), 500);
  assert.equal(bucket.objects.size, 1);
  const detail = assertStatus(await owner.request(`/api/consoles/${row.id}`), 200);
  assert.equal(detail.attachments.length, 1);
  assert.deepEqual(assertStatus(await owner.request(detail.attachments[0].downloadUrl), 200), png);
});

test('Worker concurrent duplicate console submissions commit exactly one identity and activity entry', async t => {
  const { d1, client } = await fixture(t);
  const alice = client(), bob = client(); await alice.register('alice@example.com'); await bob.register('bob@example.com');
  const body = {
    name: 'Concurrent Studio', googlePlayId: '880000001',
    consoleUrl: 'https://play.google.com/console/u/0/developers/880000001',
    accountEmail: 'play@example.com', country: 'Ukraine', accountType: 'organization', dealType: 'rent'
  };
  const results = await Promise.all([alice, bob].map(client => client.request('/api/consoles', { method: 'POST', body })));
  assert.deepEqual(results.map(result => result.status).sort(), [201, 409]);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS total FROM consoles').first()).total, 1);
  assert.equal((await d1.prepare("SELECT COUNT(*) AS total FROM activity WHERE kind='console_created'").first()).total, 1);
});

test('Worker team setup validates origin, invitation token, expiry and email then creates one team session', async t => {
  const context = await fixture(t, { seedTeam: false });
  const secret = 'Local-worker-setup-token-for-test-only';
  const settings = {
    createDb: () => new D1StoreAdapter(context.d1), login: request => context.handle(request),
    token: secret, setupEmail: 'team@example.com', expiresAt: new Date(Date.now() + 3600000).toISOString(), publicOrigin: origin
  };
  const handler = createTeamSetup(settings);
  const body = { token: secret, name: 'Configured Team', email: 'team@example.com', password: teamPassword };
  async function setupRequest(overrides = {}, headers = {}, setupHandler = handler, method = 'POST') {
    const requestHeaders = new Headers({ Origin: origin, 'Content-Type': 'application/json', ...headers });
    if (headers.Origin === null) requestHeaders.delete('Origin');
    const response = await setupHandler(new Request(`${origin}/api/setup/team`, {
      method, headers: requestHeaders,
      ...(method === 'POST' ? { body: JSON.stringify({ ...body, ...overrides }) } : {})
    }));
    return { status: response.status, headers: response.headers, body: method === 'POST' ? await response.json() : null };
  }
  assertStatus(await setupRequest({}, {}, handler, 'GET'), 405);
  assertStatus(await setupRequest({}, { Origin: null }), 403);
  assertStatus(await setupRequest({}, { Origin: 'https://attacker.test' }), 403);
  assertStatus(await setupRequest({}, { 'Sec-Fetch-Site': 'cross-site' }), 403);
  assertStatus(await setupRequest({ token: undefined }), 403);
  assertStatus(await setupRequest({ token: 'incorrect-token' }), 403);
  assertStatus(await setupRequest({ email: 'other@example.com' }), 403);
  const expired = createTeamSetup({ ...settings, expiresAt: new Date(Date.now() - 1000).toISOString() });
  assertStatus(await setupRequest({}, {}, expired), 403);
  const malformedExpiry = createTeamSetup({ ...settings, expiresAt: 'invalid-expiry' });
  assertStatus(await setupRequest({}, {}, malformedExpiry), 403);
  assert.equal((await context.d1.prepare('SELECT COUNT(*) AS total FROM users').first()).total, 0);
  const successful = assertStatus(await setupRequest(), 200);
  assert.equal(successful.user.role, 'team'); assert.equal(successful.user.isDemo, false); assert.equal(successful.demo, false);
  assert.ok(successful.csrfToken);
  const second = assertStatus(await setupRequest(), 409);
  assert.equal(second.error.code, 'setup_completed');
  assert.equal((await context.d1.prepare("SELECT COUNT(*) AS total FROM users WHERE role='team'").first()).total, 1);
  assert.equal((await context.d1.prepare('SELECT COUNT(*) AS total FROM team_setup').first()).total, 1);
  const team = context.client(); await team.login();
  assert.equal(assertStatus(await team.request('/api/dashboard'), 200).user.role, 'team');
});

test('Worker production rejects demo logins and replaces a former demo session with an anonymous session', async t => {
  const { d1, client } = await fixture(t);
  const owner = client(); await owner.register();
  await d1.prepare('UPDATE users SET is_demo=1 WHERE id=?').bind(owner.user.id).run();
  const login = await client().request('/api/auth/login', {
    method: 'POST', body: { email: 'client@example.com', password: clientPassword }
  });
  assert.equal(assertStatus(login, 403).error.code, 'demo_local_only');
  assert.equal(assertStatus(await owner.request('/api/dashboard'), 401).error.code, 'demo_local_only');
  const previousCookie = owner.cookie;
  const session = assertStatus(await owner.request('/api/auth/session'), 200);
  assert.equal(session.user, null); assert.equal(session.demo, false);
  assert.notEqual(owner.cookie, previousCookie);
  assertStatus(await owner.request('/api/dashboard'), 401);
});

test('Worker minimal submissions save either a public link or screenshot with private evidence and accurate unknown metadata', async t => {
  const { client, bucket, d1 } = await fixture(t);
  const owner = client(), other = client(), team = client();
  await owner.register('minimal-owner@example.com'); await other.register('minimal-other@example.com'); await team.login();
  const missing = await owner.request('/api/consoles', { method: 'POST', body: { dealType: 'rent' } });
  assert.equal(missing.status, 422); assert.ok(missing.body.error.fields.submissionScreenshot); assert.ok(missing.body.error.fields.consoleUrl);
  const url = 'https://play.google.com/store/apps/developer?id=Sankaram+IT+Consultant+Services';
  const row = assertStatus(await owner.request('/api/consoles', { method: 'POST', body: { dealType: 'rent', consoleUrl: url, contactMethod: 'email', contactValue: 'Contact@Example.com' } }), 201).console;
  assert.equal(row.googlePlayId, ''); assert.equal(row.accountEmail, ''); assert.equal(row.country, ''); assert.equal(row.accountType, null);
  assert.equal(row.contactMethod, 'email'); assert.equal(row.contactValue, 'contact@example.com');
  assertStatus(await other.request('/api/consoles', { method: 'POST', body: { dealType: 'rent', consoleUrl: `${url}&hl=uk` } }), 409);
  const imageRow = assertStatus(await owner.request('/api/consoles', { method: 'POST', body: { dealType: 'purchase', submissionScreenshot: imagePayload, contactMethod: 'telegram', contactValue: 'https://t.me/AureonClient/' } }), 201).console;
  assert.equal(imageRow.contactValue, '@AureonClient'); assert.equal(imageRow.consoleUrl, ''); assert.equal(bucket.objects.size, 1);
  const detail = assertStatus(await team.request(`/api/consoles/${imageRow.id}`), 200);
  assert.equal(detail.attachments.length, 1);
  assert.deepEqual(assertStatus(await team.request(detail.attachments[0].downloadUrl), 200), png);
  assertStatus(await other.request(detail.attachments[0].downloadUrl), 404);
  const edited = assertStatus(await owner.request(`/api/consoles/${imageRow.id}/submission`, { method: 'PATCH', body: { createdDate: '2024-01-01', updatedAt: imageRow.updatedAt } }), 200).console;
  assert.equal(edited.accountType, null); assert.equal(edited.contactValue, '@AureonClient');
  const count = (await d1.prepare('SELECT COUNT(*) AS total FROM consoles').first()).total;
  for (const body of [
    { submissionScreenshot: { ...imagePayload, dataBase64: Buffer.from('invalid image').toString('base64') } },
    { submissionScreenshot: { name: 'Console.pdf', mime: 'application/pdf', dataBase64: Buffer.from('%PDF-1.7\n%%EOF').toString('base64') } },
    { submissionScreenshot: null }, { consoleUrl: 'https://play.google.com/' },
    { consoleUrl: 'https://evil.example/console/developers/123' },
    { consoleUrl: 'https://play.google.com/store/apps/details' },
    { consoleUrl: 'https://play.google.com/store/apps/details?id=com.example.app', contactMethod: 'telegram', contactValue: 'https://t.me/AureonClient?start=payload' }
  ]) assertStatus(await owner.request('/api/consoles', { method: 'POST', body: { dealType: 'rent', ...body } }), 422);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS total FROM consoles').first()).total, count);
});

test('Worker submission screenshot failures and revoked sessions leave no console, activity or private object', async t => {
  const { client, bucket, d1 } = await fixture(t);
  const owner = client(); await owner.register();
  const submit = () => owner.request('/api/consoles', { method: 'POST', body: { dealType: 'rent', submissionScreenshot: imagePayload } });
  bucket.failNextPut = true;
  assertStatus(await submit(), 500);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS total FROM consoles').first()).total, 0);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS total FROM attachments').first()).total, 0);
  assert.equal((await d1.prepare("SELECT COUNT(*) AS total FROM activity WHERE kind='console_created'").first()).total, 0);
  assert.equal(bucket.objects.size, 0);
  bucket.afterPut = async () => { await d1.prepare('DELETE FROM sessions WHERE user_id=?').bind(owner.user.id).run(); };
  assertStatus(await submit(), 401);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS total FROM consoles').first()).total, 0);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS total FROM attachments').first()).total, 0);
  assert.equal(bucket.objects.size, 0);
});

test('Worker screenshot submissions accept the full 5 MiB limit and preserve committed evidence after a lost D1 response', async t => {
  t.mock.method(console, 'error', () => {});
  const { client, bucket, d1 } = await fixture(t);
  const owner = client(); await owner.register();
  const large = Buffer.alloc(5 * 1024 * 1024); png.copy(large);
  const largeScreenshot = { name: 'Full console.png', mime: 'image/png', dataBase64: large.toString('base64') };
  const row = assertStatus(await owner.request('/api/consoles', { method: 'POST', body: { dealType: 'rent', submissionScreenshot: largeScreenshot } }), 201).console;
  const detail = assertStatus(await owner.request(`/api/consoles/${row.id}`), 200);
  assert.equal(detail.attachments[0].size, large.length);
  assert.deepEqual(assertStatus(await owner.request(detail.attachments[0].downloadUrl), 200), large);
  const oversized = { ...largeScreenshot, dataBase64: Buffer.concat([large, Buffer.from([0])]).toString('base64') };
  const rejected = await owner.request('/api/consoles', { method: 'POST', body: { dealType: 'rent', submissionScreenshot: oversized } });
  assert.equal(rejected.status, 413); assert.ok(rejected.body.error.fields.submissionScreenshot);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS total FROM consoles').first()).total, 1);
  d1.afterBatch = ({ statements }) => {
    if (statements.some(statement => statement.sql.startsWith('INSERT INTO consoles '))) {
      d1.afterBatch = null;
      throw new Error('Simulated lost D1 submission commit response');
    }
  };
  assertStatus(await owner.request('/api/consoles', { method: 'POST', body: { dealType: 'rent', submissionScreenshot: imagePayload } }), 500);
  assert.equal(bucket.objects.size, 2, 'The committed screenshot must not be removed by compensating cleanup.');
  const records = (await d1.prepare('SELECT id FROM consoles WHERE id<>?').bind(row.id).all()).results;
  assert.equal(records.length, 1);
  const committed = assertStatus(await owner.request(`/api/consoles/${records[0].id}`), 200);
  assert.equal(committed.attachments.length, 1);
  assert.deepEqual(assertStatus(await owner.request(committed.attachments[0].downloadUrl), 200), png);
});

test('Worker profile avatars are private, bounded, versioned and atomically replaceable', async t => {
  const {client, d1} = await fixture(t);
  const owner = client(), other = client(), team = client();
  await owner.register('photo-owner@example.com'); await other.register('photo-other@example.com'); await team.login();
  const body = {mime: 'image/png', dataBase64: png.toString('base64'), version: null};
  assertStatus(await owner.request('/api/profile/avatar', {method: 'PUT', body, csrf: false}), 403);
  const first = assertStatus(await owner.request('/api/profile/avatar', {method: 'PUT', body}), 200).user;
  assert.ok(first.avatarVersion); assert.match(first.avatarUrl, /^\/api\/users\/[^/]+\/avatar\?v=/);
  const download = await owner.request(first.avatarUrl);
  assert.equal(download.status, 200); assert.deepEqual(download.body, png);
  assert.equal(download.headers.get('cache-control'), 'private, no-store');
  assertStatus(await other.request(first.avatarUrl), 404);
  assert.deepEqual(assertStatus(await team.request(first.avatarUrl), 200), png);
  assert.equal(assertStatus(await owner.request('/api/auth/session'), 200).user.avatarUrl, first.avatarUrl);
  assert.equal(assertStatus(await owner.request('/api/dashboard'), 200).user.avatarUrl, first.avatarUrl);
  assertStatus(await owner.request('/api/profile/avatar', {method: 'PUT', body}), 409);
  for (const invalid of [
    {...body, mime: 'image/svg+xml'},
    {...body, dataBase64: Buffer.from('invalid').toString('base64')},
    {...body, dataBase64: Buffer.alloc(524289).toString('base64')},
    {...body, userId: other.user.id}
  ]) assertStatus(await owner.request('/api/profile/avatar', {method: 'PUT', body: {...invalid, version: first.avatarVersion}}), 422);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS n FROM profile_avatars').first()).n, 1);
  const next = assertStatus(await owner.request('/api/profile/avatar', {method: 'PUT', body: {...body, version: first.avatarVersion}}), 200).user;
  assert.notEqual(next.avatarVersion, first.avatarVersion);
  assertStatus(await owner.request('/api/profile/avatar', {method: 'DELETE', body: {version: first.avatarVersion}}), 409);
  const removed = assertStatus(await owner.request('/api/profile/avatar', {method: 'DELETE', body: {version: next.avatarVersion}}), 200).user;
  assert.equal(removed.avatarUrl, null); assertStatus(await owner.request(first.avatarUrl), 404);
  assert.equal((await d1.prepare('SELECT COUNT(*) AS n FROM profile_avatars').first()).n, 0);
});
