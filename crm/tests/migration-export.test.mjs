import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { createMigrationExport } from '../server/migration-export.mjs';

const schema = await readFile(new URL('../../drizzle/0000_aureon.sql', import.meta.url), 'utf8');
const now = Date.parse('2026-12-07T12:00:00.000Z');
const prefix = '/_aureon_migration/v1/';
const exportKey = 'ab'.repeat(32);
const minInteger = -9223372036854775808n;
const maxInteger = 9223372036854775807n;
const quote = value => `"${value.replaceAll('"', '""')}"`;

// The fixture deliberately keeps Node's default safe-integer checks. An export
// must CAST SQLite integers to text before D1 turns results into JS numbers.
class Statement {
  constructor(db, sql, values = []) { Object.assign(this, { db, sql, values }); }
  bind(...values) { return new Statement(this.db, this.sql, values); }
  execute() {
    if (!/^\s*(?:SELECT\b|WITH\b|PRAGMA\s+(?:table_info|table_xinfo|table_list|foreign_key_check)\b)/i.test(this.sql)
      || /\b(?:INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER|VACUUM|ATTACH|DETACH)\b/i.test(this.sql)) {
      this.db.writes++;
      throw new Error('The export attempted a non-read-only database statement.');
    }
    this.db.reads++;
    const results = this.db.sqlite.prepare(this.sql).all(...this.values);
    this.db.calls.push({ sql: this.sql, values: this.values, rowCount: results.length });
    return { success: true, results, meta: { changes: 0, rows_read: results.length, rows_written: 0 } };
  }
  async all() { return this.execute(); }
  async first(column) {
    const row = this.execute().results[0] || null;
    return column && row ? row[column] : row;
  }
  async raw({ columnNames = false } = {}) {
    const result = this.execute().results;
    const columns = this.db.sqlite.prepare(this.sql).columns().map(column => column.name);
    const rows = result.map(row => columns.map(column => row[column]));
    return columnNames ? [columns, ...rows] : rows;
  }
  async run() { this.db.writes++; throw new Error('The export attempted a database write.'); }
}

class D1 {
  constructor() {
    this.sqlite = new DatabaseSync(':memory:');
    this.sqlite.exec(`PRAGMA foreign_keys=ON; ${schema}`);
    this.sqlite.exec('CREATE TABLE _cf_KV (key TEXT PRIMARY KEY, value BLOB);');
    this.sqlite.exec("INSERT INTO _cf_KV VALUES ('private-platform-state', X'01FF');");
    this.sqlite.prepare('INSERT INTO crm_revision(id,version) VALUES(1,0)').run();
    this.sqlite.prepare('INSERT INTO users(id,role,name,email,password_hash,created_at) VALUES(?,?,?,?,?,?)')
      .run('retained-team-id', 'team', 'Aureon team', 'team@example.test', 'synthetic-scrypt-hash:00ff', '2026-12-01T00:00:00.000Z');
    this.sqlite.prepare('INSERT INTO sessions(cookie_hash,csrf_token,user_id,expires_at,created_at) VALUES(?,?,?,?,?)')
      .run('retained-cookie-hash', 'retained-csrf-token', 'retained-team-id', now - 1000, now - 5000);
    this.reads = 0;
    this.writes = 0;
    this.calls = [];
    this.sessions = [];
    this.batches = [];
  }
  withSession(bookmark) { this.sessions.push(bookmark); return this; }
  prepare(sql) { return new Statement(this, sql); }
  async batch(statements) {
    this.batches.push(statements.map(statement => statement.sql));
    return statements.map(statement => statement.execute());
  }
}

class Bucket {
  constructor() {
    this.entries = new Map();
    this.listCalls = [];
    this.getCalls = [];
    this.writes = 0;
    this.arrayBufferCalls = 0;
    this.lastBody = null;
  }
  add(key, bytes = new Uint8Array([0, 1, 255]), metadata = {}) {
    this.entries.set(key, {
      key, size: bytes.byteLength, etag: `etag-${this.entries.size}`,
      httpEtag: `"etag-${this.entries.size}"`, uploaded: new Date(now - 1000),
      customMetadata: { originalName: `Україна-${key}`, migrationFixture: 'yes' },
      httpMetadata: { contentType: 'application/octet-stream', cacheControl: 'public, max-age=3600' },
      ...metadata, bytes
    });
  }
  async list(options) {
    this.listCalls.push(options);
    assert.equal(options.limit, 50, 'R2 export pages must be bounded to 50 objects');
    const match = options.cursor ? /^page\/(\d+)\+opaque=$/.exec(options.cursor) : null;
    if (options.cursor && !match) throw new Error('Invalid fixture cursor');
    const start = match ? Number(match[1]) : 0;
    const entries = [...this.entries.values()].sort((left, right) => left.key.localeCompare(right.key));
    const objects = entries.slice(start, start + options.limit).map(({ bytes, ...metadata }) => {
      if (!options.include?.includes('customMetadata')) delete metadata.customMetadata;
      if (!options.include?.includes('httpMetadata')) delete metadata.httpMetadata;
      return metadata;
    });
    const truncated = start + objects.length < entries.length;
    return { objects, truncated, cursor: truncated ? `page/${start + objects.length}+opaque=` : undefined, delimitedPrefixes: [] };
  }
  async get(key) {
    this.getCalls.push(key);
    const entry = this.entries.get(key);
    if (!entry) return null;
    const { bytes, ...metadata } = entry;
    const body = new ReadableStream({ start(controller) { controller.enqueue(bytes); controller.close(); } });
    this.lastBody = body;
    return {
      ...metadata, body,
      arrayBuffer: async () => { this.arrayBufferCalls++; throw new Error('Object buffering is forbidden in the export.'); },
      writeHttpMetadata(headers) {
        headers.set('content-type', entry.httpMetadata.contentType);
        headers.set('cache-control', entry.httpMetadata.cacheControl);
      }
    };
  }
  async put() { this.writes++; throw new Error('The export attempted an R2 write.'); }
  async delete() { this.writes++; throw new Error('The export attempted an R2 delete.'); }
}

function setup(t) {
  const DB = new D1();
  t.after(() => DB.sqlite.close());
  const env = {
    DB, BUCKET: new Bucket(),
    AUREON_MIGRATION_EXPORT_KEY: exportKey,
    AUREON_MIGRATION_EXPORT_EXPIRES: new Date(now + 3600000).toISOString(),
    AUREON_MIGRATION_FREEZE: '1'
  };
  return { env, handle: createMigrationExport({ now: () => now }) };
}

function request(path = 'manifest', { method = 'GET', timestamp = String(now), key = exportKey, headers = {}, signed = true } = {}) {
  const url = new URL(path.startsWith('/') ? path : `${prefix}${path}`, 'https://source-site.example.test');
  const signature = createHmac('sha256', Buffer.from(key, 'hex'))
    .update(`${timestamp}\nGET\n${url.pathname}${url.search}`).digest('hex');
  return new Request(url, { method, headers: {
    ...(signed ? { Authorization: `AureonMigration ${timestamp}:${signature}` } : {}),
    ...headers
  } });
}

function assertPrivate(response) {
  assert.match(response.headers.get('cache-control') || '', /(?:^|,)\s*private\s*(?:,|$)/i);
  assert.match(response.headers.get('cache-control') || '', /(?:^|,)\s*no-store\s*(?:,|$)/i);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal([...response.headers.keys()].some(name => name.startsWith('access-control-')), false);
}

async function json(handle, env, path = 'manifest', options) {
  const response = await handle(request(path, options), env);
  assertPrivate(response);
  assert.equal(response.status, 200, `${path}: ${await response.clone().text()}`);
  return { response, body: await response.json() };
}

function ownMaster(db) {
  return db.sqlite.prepare('SELECT type,name,tbl_name,rootpage,sql FROM sqlite_master ORDER BY type,name').all()
    .filter(row => !row.tbl_name.startsWith('_cf_') && !row.tbl_name.startsWith('sqlite_'))
    .map(row => ({ ...row }));
}

function snapshot(db) {
  const master = db.sqlite.prepare('SELECT type,name,tbl_name,rootpage,sql FROM sqlite_master ORDER BY type,name').all();
  const tables = master.filter(row => row.type === 'table').map(({ name }) => {
    const statement = db.sqlite.prepare(`SELECT rowid,* FROM ${quote(name)} ORDER BY rowid`);
    statement.setReadBigInts(true);
    return [name, statement.all()];
  });
  return JSON.stringify({ master, tables }, (_key, value) => {
    if (typeof value === 'bigint') return { integer: String(value) };
    if (value instanceof Uint8Array) return { blob: Buffer.from(value).toString('hex') };
    return value;
  });
}

function tagged(value) {
  if (value === null) return { type: 'null', value: null };
  if (typeof value === 'bigint') return { type: 'integer', value: String(value) };
  if (typeof value === 'string') return { type: 'text', value };
  if (value instanceof Uint8Array) return { type: 'blob', encoding: 'hex', value: Buffer.from(value).toString('hex').toUpperCase() };
  assert.equal(typeof value, 'number');
  return { type: 'real', value };
}

function seedValues(db) {
  db.sqlite.exec(`CREATE TABLE export_values (
    text_value TEXT, integer_value INTEGER, real_value REAL,
    blob_value BLOB, numeric_value NUMERIC, nullable_value TEXT
  );`);
  const rowids = [minInteger, -9007199254740993n, ...Array.from({ length: 121 }, (_, index) => BigInt(index - 55)), 9007199254740993n, maxInteger];
  const insert = db.sqlite.prepare('INSERT INTO export_values(rowid,text_value,integer_value,real_value,blob_value,numeric_value,nullable_value) VALUES(?,?,?,?,?,?,?)');
  rowids.forEach((rowid, index) => insert.run(rowid,
    index === 0 ? 'Україна 🛡\n"quoted"\u0000'.repeat(1500) : (index % 5 ? `row ${rowid}` : null),
    index % 3 === 0 ? maxInteger : (index % 3 === 1 ? minInteger : BigInt(index)),
    index + 0.125,
    index % 4 === 0 ? null : (index % 4 === 1 ? new Uint8Array() : new Uint8Array([0, 255, 16, 1, index % 256])),
    index % 3 === 0 ? '12.50' : (index % 3 === 1 ? 'not-a-number' : maxInteger),
    null
  ));
  const columns = db.sqlite.prepare('PRAGMA table_info(export_values)').all().map(column => column.name);
  const statement = db.sqlite.prepare('SELECT CAST(rowid AS TEXT) AS export_rowid,* FROM export_values ORDER BY rowid');
  statement.setReadBigInts(true);
  const expected = statement.all().map(row => ({ rowid: row.export_rowid, values: columns.map(column => tagged(row[column])) }));
  return { columns, expected };
}

test('the actual Sites migration ledger is excluded while all 15 business tables and source bookkeeping remain intact', async t => {
  const { env, handle } = setup(t);
  env.DB.sqlite.exec(`CREATE TABLE "__appgarden_migrations"(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE,
    applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
  );`);
  env.DB.sqlite.prepare('INSERT INTO __appgarden_migrations(name) VALUES(?)').run('synthetic_initial_migration');
  const before = snapshot(env.DB);
  const ledgerBefore = env.DB.sqlite.prepare('SELECT * FROM __appgarden_migrations ORDER BY id').all();
  const { body: manifest } = await json(handle, env);
  assert.equal(manifest.tables.length, 15);
  assert.deepEqual(manifest.tables.map(table => table.name).sort(), [
    'activity', 'applications', 'attachment_cleanup', 'attachments', 'consoles',
    'crm_revision', 'crm_transaction_guard', 'notes', 'notification_reads',
    'payments', 'profile_avatars', 'rate_limits', 'sessions', 'team_setup', 'users'
  ].sort());
  assert.equal(manifest.schema.some(row => row.tbl_name === '__appgarden_migrations'), false);
  for (const table of manifest.tables) {
    const { body: page } = await json(handle, env, `tables/${table.name}`, {
      headers: { 'If-Match': `"${manifest.manifestId}"` }
    });
    assert.equal(page.manifestId, manifest.manifestId);
    assert.equal(page.table, table.name);
    assert.equal(String(page.rows.length), table.count);
    assert.equal(page.end, true);
  }
  const forbidden = await handle(request('tables/__appgarden_migrations'), env);
  assert.equal(forbidden.status, 404);
  assertPrivate(forbidden);
  assert.deepEqual(env.DB.sqlite.prepare('SELECT * FROM __appgarden_migrations ORDER BY id').all(), ledgerBefore);
  assert.equal(snapshot(env.DB), before);
  assert.equal(env.DB.writes, 0);
});

test('export stays hidden without a short-lived independent key and explicit write freeze', async t => {
  const { env, handle } = setup(t);
  const variants = [
    { AUREON_MIGRATION_EXPORT_KEY: undefined }, { AUREON_MIGRATION_EXPORT_KEY: '' },
    { AUREON_MIGRATION_EXPORT_KEY: 'ab' }, { AUREON_MIGRATION_EXPORT_KEY: 'zz'.repeat(32) },
    { AUREON_MIGRATION_EXPORT_EXPIRES: undefined }, { AUREON_MIGRATION_EXPORT_EXPIRES: 'invalid-date' },
    { AUREON_MIGRATION_EXPORT_EXPIRES: new Date(now).toISOString() },
    { AUREON_MIGRATION_EXPORT_EXPIRES: new Date(now + 86400001).toISOString() },
    { AUREON_PROXY_SECRET: exportKey },
    ...[undefined, '', '0', 'true'].map(AUREON_MIGRATION_FREEZE => ({ AUREON_MIGRATION_FREEZE }))
  ];
  for (const changes of variants) {
    const response = await handle(request(), { ...env, ...changes });
    assert.equal(response.status, 404, JSON.stringify(changes));
    assertPrivate(response);
  }
  assert.equal(env.DB.reads, 0);
  assert.equal(env.DB.writes, 0);
  assert.deepEqual(env.DB.sessions, []);
  assert.deepEqual(env.BUCKET.listCalls, []);
  assert.deepEqual(env.BUCKET.getCalls, []);
});

test('signatures bind the timestamp, exact path and query and reject stale or malformed credentials before reads', async t => {
  const { env, handle } = setup(t);
  const forged = request();
  forged.headers.set('Authorization', `AureonMigration ${now}:${'0'.repeat(64)}`);
  const queryTampered = request('manifest?after=1');
  const queryChanged = new Request(queryTampered.url.replace('after=1', 'after=2'), queryTampered);
  const pathTampered = request('objects');
  const pathChanged = new Request(pathTampered.url.replace('/objects', '/manifest'), pathTampered);
  const inputs = [
    request(undefined, { signed: false }), forged, queryChanged, pathChanged,
    request(undefined, { timestamp: String(now - 60001) }), request(undefined, { timestamp: String(now + 60001) }),
    request(undefined, { timestamp: String(now).slice(1) }), request(undefined, { timestamp: `${now}0` }),
    request(undefined, { headers: { Authorization: `Bearer ${exportKey}` } }),
    request(undefined, { key: 'cd'.repeat(32) })
  ];
  for (const input of inputs) {
    const response = await handle(input, env);
    assert.equal(response.status, 404);
    assertPrivate(response);
  }
  assert.equal(env.DB.reads, 0);
  assert.equal(env.DB.writes, 0);
});

test('enabled export accepts the freshness boundaries and rejects non-GET methods without storage access', async t => {
  const { env, handle } = setup(t);
  for (const method of ['POST', 'PUT', 'DELETE', 'HEAD', 'OPTIONS']) {
    const response = await handle(request('manifest', { method }), env);
    assert.equal(response.status, 405, method);
    assertPrivate(response);
  }
  assert.equal(env.DB.reads, 0);
  for (const timestamp of [String(now - 60000), String(now + 60000)]) {
    await json(handle, env, 'manifest', { timestamp });
  }
});

test('manifest includes the current migration schema, autoindexes, credentials and session table without reading out secrets', async t => {
  const { env, handle } = setup(t);
  const { response, body } = await json(handle, env, 'manifest', { headers: { Origin: 'https://unrelated.example.test' } });
  assert.equal(body.version, 1);
  assert.equal(body.revision, '0');
  assert.equal(body.pageSize, 50);
  assert.equal(typeof body.manifestId, 'string');
  assert.ok(body.manifestId);
  assert.equal(response.headers.get('etag'), `"${body.manifestId}"`);
  assert.deepEqual([...body.schema].sort((a, b) => `${a.type}:${a.name}`.localeCompare(`${b.type}:${b.name}`)),
    ownMaster(env.DB).sort((a, b) => `${a.type}:${a.name}`.localeCompare(`${b.type}:${b.name}`)));
  assert.equal(body.tables.length, 15);
  assert.ok(body.schema.some(row => row.name.startsWith('sqlite_autoindex_') && row.sql === null));
  assert.equal(body.schema.some(row => row.tbl_name.startsWith('_cf_') || row.tbl_name.startsWith('sqlite_')), false);
  for (const table of body.tables) {
    const expected = env.DB.sqlite.prepare(`PRAGMA table_info(${quote(table.name)})`).all().map(row => ({ ...row }));
    assert.deepEqual(table.columns, expected, table.name);
    assert.equal(table.count, String(env.DB.sqlite.prepare(`SELECT COUNT(*) AS count FROM ${quote(table.name)}`).get().count));
    assert.equal(table.sql, ownMaster(env.DB).find(row => row.type === 'table' && row.name === table.name).sql);
  }
  assert.ok(body.tables.find(table => table.name === 'users').columns.some(column => column.name === 'password_hash'));
  assert.ok(body.tables.find(table => table.name === 'sessions').columns.some(column => column.name === 'cookie_hash'));
  assert.doesNotMatch(JSON.stringify(body), /synthetic-scrypt-hash|retained-cookie-hash|retained-csrf-token/);
  assert.ok(env.DB.sessions.length > 0);
  assert.ok(env.DB.sessions.every(value => value === 'first-primary'));
  assert.ok(env.DB.batches.some(batch => batch.some(sql => /sqlite_(?:master|schema)/i.test(sql))), 'schema reads use a read-only batch');
  assert.ok(env.DB.batches.some(batch => batch.some(sql => /COUNT\s*\(/i.test(sql))), 'table counts use a read-only batch');
  assert.equal((await json(handle, env)).body.manifestId, body.manifestId);
});

test('table export preserves passwords and even expired sessions without cleanup', async t => {
  const { env, handle } = setup(t);
  const before = snapshot(env.DB);
  const { body: users } = await json(handle, env, 'tables/users');
  assert.equal(users.rows.length, 1);
  assert.deepEqual(users.rows[0].values[users.columns.indexOf('password_hash')], { type: 'text', value: 'synthetic-scrypt-hash:00ff' });
  const { body: sessions } = await json(handle, env, 'tables/sessions');
  assert.deepEqual(sessions.rows[0].values[sessions.columns.indexOf('cookie_hash')], { type: 'text', value: 'retained-cookie-hash' });
  assert.deepEqual(sessions.rows[0].values[sessions.columns.indexOf('expires_at')], { type: 'integer', value: String(now - 1000) });
  assert.equal(snapshot(env.DB), before);
  assert.equal(env.DB.writes, 0);
});

test('keyset pages preserve signed 64-bit rowids and all SQLite storage types without truncation', async t => {
  const { env, handle } = setup(t);
  const { columns, expected } = seedValues(env.DB);
  const { body: manifest } = await json(handle, env);
  const rows = [];
  let continuation = null;
  let pageCount = 0;
  do {
    const path = `tables/export_values${continuation === null ? '' : `?after=${encodeURIComponent(continuation)}`}`;
    const { body } = await json(handle, env, path, { headers: { 'If-Match': `"${manifest.manifestId}"` } });
    assert.equal(body.version, 1);
    assert.equal(body.manifestId, manifest.manifestId);
    assert.equal(body.table, 'export_values');
    assert.deepEqual(body.columns, columns);
    assert.ok(body.rows.length <= 50);
    assert.equal(body.end, body.continuation === null);
    rows.push(...body.rows);
    if (body.continuation !== null) {
      assert.equal(body.rows.length, 50);
      assert.equal(body.continuation, body.rows.at(-1).rowid);
      assert.notEqual(body.continuation, continuation);
    }
    continuation = body.continuation;
    assert.ok(++pageCount < 10, 'pagination must advance and terminate');
  } while (continuation !== null);
  assert.equal(pageCount, 3);
  assert.deepEqual(rows, expected);
  assert.equal(new Set(rows.map(row => row.rowid)).size, expected.length);
  assert.equal(rows[0].rowid, String(minInteger));
  assert.equal(rows.at(-1).rowid, String(maxInteger));
  const resultSizes = env.DB.calls.filter(call => /FROM\s+["`\[]?export_values\b/i.test(call.sql)).map(call => call.rowCount);
  assert.equal(Math.max(...resultSizes), 51, 'one lookahead row establishes whether another page exists');
  assert.equal(env.DB.writes, 0);
});

test('empty tables and after-the-last-row produce complete empty pages', async t => {
  const { env, handle } = setup(t);
  for (const path of ['tables/attachments', `tables/users?after=${maxInteger}`]) {
    const { body } = await json(handle, env, path);
    assert.deepEqual(body.rows, []);
    assert.equal(body.continuation, null);
    assert.equal(body.end, true);
  }
});

test('If-Match ties every export route to the same manifest', async t => {
  const { env, handle } = setup(t);
  env.BUCKET.add('private/blob.bin');
  const { response: manifest } = await json(handle, env);
  for (const path of ['manifest', 'tables/users', 'objects', 'object?key=private%2Fblob.bin', 'foreign-key-check']) {
    const mismatch = await handle(request(path, { headers: { 'If-Match': '"different-manifest"' } }), env);
    assert.equal(mismatch.status, 412, path);
    assertPrivate(mismatch);
    const matching = await handle(request(path, { headers: { 'If-Match': manifest.headers.get('etag') } }), env);
    assert.equal(matching.status, 200, path);
    assertPrivate(matching);
    await matching.arrayBuffer();
  }
});

test('unknown and forged table names never reach a dynamic SQL statement', async t => {
  const { env, handle } = setup(t);
  for (const name of ['missing', '_cf_KV', 'sqlite_master', 'users%22%3BDELETE%20FROM%20users%3B--', '..%2Fusers']) {
    const response = await handle(request(`tables/${name}`), env);
    assert.ok([400, 404].includes(response.status), `${name}: ${response.status}`);
    assertPrivate(response);
  }
  assert.equal(env.DB.writes, 0);
  assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS count FROM users').get().count, 1);
});

test('invalid table cursors cannot introduce SQL or lose signed integer precision', async t => {
  const { env, handle } = setup(t);
  for (const after of ['1 OR 1=1', '1.0', '1e3', 'NaN', '9223372036854775808', '-9223372036854775809']) {
    const response = await handle(request(`tables/users?after=${encodeURIComponent(after)}`), env);
    assert.equal(response.status, 400, after);
    assertPrivate(response);
  }
  assert.equal(env.DB.writes, 0);
});

test('unsupported live schema shapes fail closed instead of silently producing a partial backup', async t => {
  const statements = [
    'CREATE TABLE unsupported (id TEXT PRIMARY KEY) WITHOUT ROWID',
    'CREATE VIRTUAL TABLE unsupported USING fts5(body)',
    'CREATE VIEW unsupported AS SELECT id FROM users',
    'CREATE TRIGGER unsupported AFTER INSERT ON users BEGIN SELECT 1; END',
    'CREATE TABLE unsupported (a INTEGER, b INTEGER GENERATED ALWAYS AS (a * 2) STORED)',
    'CREATE TABLE unsupported (value BOOLEAN)',
    'CREATE TABLE unsupported (rowid TEXT)',
    'CREATE TABLE unsupported (_rowid_ TEXT)',
    'CREATE TABLE unsupported (oid TEXT)',
    'CREATE TABLE "bad-name" (value TEXT)',
    'CREATE TABLE unsupported ("bad-name" TEXT)'
  ];
  for (const sql of statements) {
    await t.test(sql, async st => {
      const { env, handle } = setup(st);
      env.DB.sqlite.exec(sql);
      const response = await handle(request(), env);
      assert.equal(response.status, 503);
      assertPrivate(response);
      assert.equal(env.DB.writes, 0);
    });
  }
});

test('R2 listing exports all objects in bounded opaque-cursor pages with HTTP and custom metadata', async t => {
  const { env, handle } = setup(t);
  for (let index = 0; index < 103; index++) env.BUCKET.add(`private/${String(index).padStart(3, '0')}.bin`);
  const { body: manifest } = await json(handle, env);
  const objects = [];
  let continuation = null;
  let pages = 0;
  do {
    const { body } = await json(handle, env, `objects${continuation === null ? '' : `?cursor=${encodeURIComponent(continuation)}`}`);
    assert.equal(body.version, 1);
    assert.equal(body.manifestId, manifest.manifestId);
    assert.ok(body.objects.length <= 50);
    assert.equal(body.end, body.continuation === null);
    objects.push(...body.objects);
    if (body.continuation !== null) assert.notEqual(body.continuation, continuation);
    continuation = body.continuation;
    assert.ok(++pages < 10);
  } while (continuation !== null);
  assert.equal(pages, 3);
  assert.equal(objects.length, 103);
  assert.deepEqual(objects.map(object => object.key), [...env.BUCKET.entries.keys()]);
  for (const object of objects) {
    const stored = env.BUCKET.entries.get(object.key);
    assert.equal(object.size, stored.size);
    assert.equal(object.uploaded, stored.uploaded.toISOString());
    assert.equal(object.etag, stored.etag);
    assert.deepEqual(object.customMetadata, stored.customMetadata);
    assert.deepEqual(object.httpMetadata, stored.httpMetadata);
  }
  assert.ok(env.BUCKET.listCalls.every(call => call.include.includes('customMetadata') && call.include.includes('httpMetadata')));
});

test('an empty R2 list ends immediately and malformed continuation responses fail closed', async t => {
  const { env, handle } = setup(t);
  const { body } = await json(handle, env, 'objects');
  assert.deepEqual(body.objects, []);
  assert.equal(body.continuation, null);
  assert.equal(body.end, true);
  for (const cursor of [undefined, '', 'same-cursor']) {
    const malformed = { ...env, BUCKET: { ...env.BUCKET, async list() { return { objects: [], truncated: true, cursor }; } } };
    const response = await handle(request('objects?cursor=same-cursor'), malformed);
    assert.equal(response.status, 503, String(cursor));
    assertPrivate(response);
  }
});

test('R2 object export streams the original body and keeps private headers despite public stored metadata', async t => {
  const { env, handle } = setup(t);
  const key = 'private/Україна folder/a+b%#?.bin';
  const bytes = new Uint8Array(Array.from({ length: 65537 }, (_, index) => index % 256));
  env.BUCKET.add(key, bytes);
  const response = await handle(request(`object?${new URLSearchParams({ key })}`), env);
  assert.equal(response.status, 200);
  assertPrivate(response);
  assert.equal(response.body, env.BUCKET.lastBody, 'pass the R2 body stream directly to Response');
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes);
  assert.deepEqual(env.BUCKET.getCalls, [key]);
  assert.equal(env.BUCKET.arrayBufferCalls, 0);
  assert.equal(env.BUCKET.writes, 0);
  const missing = await handle(request('object?key=does-not-exist'), env);
  assert.equal(missing.status, 404);
  assertPrivate(missing);
});

test('object query validation rejects missing, duplicate and oversized keys before R2 access', async t => {
  const { env, handle } = setup(t);
  for (const query of ['', '?key=', '?key=a&key=b', '?key=a&extra=1', `?key=${encodeURIComponent('я'.repeat(513))}`]) {
    const response = await handle(request(`object${query}`), env);
    assert.equal(response.status, 400, query.slice(0, 80));
    assertPrivate(response);
  }
  assert.deepEqual(env.BUCKET.getCalls, []);
});

test('foreign-key verification reports violations and preserves their rowid as a decimal string', async t => {
  const { env, handle } = setup(t);
  const { body: healthy } = await json(handle, env, 'foreign-key-check');
  assert.equal(healthy.version, 1);
  assert.equal(healthy.ok, true);
  assert.deepEqual(healthy.violations, []);
  env.DB.sqlite.exec('PRAGMA foreign_keys=OFF');
  env.DB.sqlite.prepare('INSERT INTO sessions(rowid,cookie_hash,csrf_token,user_id,expires_at,created_at) VALUES(?,?,?,?,?,?)')
    .run(19, 'orphan-cookie-hash', 'orphan-csrf-token', 'missing-user', now, now);
  const { body: broken } = await json(handle, env, 'foreign-key-check');
  assert.equal(broken.version, 1);
  assert.equal(broken.ok, false);
  assert.deepEqual(broken.violations, [{ table: 'sessions', rowid: '19', parent: 'users', fkid: 0 }]);
  assert.equal(env.DB.writes, 0);
});

test('the complete export protocol leaves source rows, schema and object contents untouched', async t => {
  const { env, handle } = setup(t);
  seedValues(env.DB);
  env.BUCKET.add('private/source.bin');
  const before = snapshot(env.DB);
  const beforeObjects = [...env.BUCKET.entries].map(([key, entry]) => [key, Buffer.from(entry.bytes).toString('hex')]);
  for (const path of ['manifest', 'tables/users', 'tables/sessions', 'tables/export_values', 'objects', 'object?key=private%2Fsource.bin', 'foreign-key-check']) {
    const response = await handle(request(path), env);
    assert.equal(response.status, 200, path);
    assertPrivate(response);
    await response.arrayBuffer();
  }
  assert.equal(snapshot(env.DB), before);
  assert.deepEqual([...env.BUCKET.entries].map(([key, entry]) => [key, Buffer.from(entry.bytes).toString('hex')]), beforeObjects);
  assert.ok(env.DB.reads > 0);
  assert.equal(env.DB.writes, 0);
  assert.equal(env.BUCKET.writes, 0);
});
