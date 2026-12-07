import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runMigrationExport } from '../../scripts/cloudflare-migration-export.mjs';

const origin = 'https://aureon-android.nemofresh.chatgpt.site';
const key = 'ab'.repeat(32);
const timestamp = Date.parse('2026-12-07T12:00:00.000Z');
const prefix = '/_aureon_migration/v1/';
const privateText = 'source-private-test-data Україна\0';
const schemaSql = `CREATE TABLE parents(id INTEGER PRIMARY KEY, name TEXT NOT NULL) STRICT;
CREATE TABLE children(id TEXT PRIMARY KEY, parent INTEGER REFERENCES parents(id),
  amount INTEGER, label TEXT, bytes BLOB, optional TEXT, ratio REAL) STRICT;`;

function cell(value) {
  return value === null ? { type: 'null', value: null }
    : typeof value === 'bigint' ? { type: 'integer', value: String(value) }
      : typeof value === 'number' ? { type: 'real', value }
        : typeof value === 'string' ? { type: 'text', value }
          : { type: 'blob', encoding: 'hex', value: Buffer.from(value).toString('hex').toUpperCase() };
}

function sourceFixture({ failure } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(`PRAGMA foreign_keys=ON; ${schemaSql}`);
  const insert = db.prepare('INSERT INTO parents VALUES(?,?)');
  for (let index = 1; index <= 52; index++) insert.run(BigInt(index), `Parent ${index}`);
  insert.run(9007199254740995n, privateText);
  const child = db.prepare('INSERT INTO children(rowid,id,parent,amount,label,bytes,optional,ratio) VALUES(?,?,?,?,?,?,?,?)');
  child.run(-9223372036854775808n, 'child-min', 9007199254740995n, -9223372036854775808n,
    privateText, Buffer.from([0, 255, 128]), null, 0.125);
  child.run(9223372036854775807n, 'child-max', 1n, 9223372036854775807n, '', Buffer.alloc(0), null, 1.5);
  const tables = db.prepare("SELECT name,sql FROM sqlite_master WHERE type='table' ORDER BY name").all().map(table => ({
    ...table, columns: db.prepare(`PRAGMA table_info("${table.name}")`).all(),
    count: db.prepare(`SELECT CAST(COUNT(*) AS TEXT) AS n FROM "${table.name}"`).get().n
  }));
  const manifest = { version: 1, pageSize: 50, revision: '0',
    schema: db.prepare('SELECT type,name,tbl_name,rootpage,sql FROM sqlite_master ORDER BY type,name').all(), tables };
  manifest.manifestId = createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
  const rows = new Map(tables.map(table => {
    const statement = db.prepare(`SELECT CAST(rowid AS TEXT) AS migration_rowid,* FROM "${table.name}" ORDER BY rowid`);
    statement.setReadBigInts(true);
    return [table.name, statement.all().map(row => ({ rowid: row.migration_rowid,
      values: table.columns.map(column => cell(row[column.name])) }))];
  }));
  db.close();
  const objects = Array.from({ length: 53 }, (_, index) => {
    const bytes = Buffer.from(`${privateText}${index}`);
    const etag = createHash('md5').update(bytes).digest('hex');
    return { bytes, metadata: { key: `private/Україна/${String(index).padStart(3, '0')} +#.bin`,
      size: bytes.length, etag, httpEtag: `"${etag}"`, uploaded: new Date(timestamp).toISOString(),
      httpMetadata: { contentType: 'application/octet-stream', cacheControl: 'private' },
      customMetadata: { originalName: `backup-${index}.bin` },
      checksums: { md5: { encoding: 'hex', value: etag } } } };
  });
  const calls = [];
  let previousTimestamp = 0;
  let inventoryPass = 0;
  const reply = value => new Response(JSON.stringify(value), { status: 200, headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Aureon-Migration-Manifest': manifest.manifestId,
    ETag: `"${manifest.manifestId}"`
  } });
  async function fetchImpl(input, init) {
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url);
    assert.equal(url.origin, origin);
    assert.equal(request.method, 'GET');
    assert.ok(url.pathname.startsWith(prefix));
    const authorization = /^AureonMigration (\d{13}):([a-f0-9]{64})$/.exec(request.headers.get('authorization') || '');
    assert.ok(authorization, 'every request must have migration HMAC authorization');
    assert.ok(Number(authorization[1]) > previousTimestamp, 'timestamps must advance even when the injected clock does not');
    previousTimestamp = Number(authorization[1]);
    assert.equal(authorization[2], createHmac('sha256', Buffer.from(key, 'hex'))
      .update(`${authorization[1]}\nGET\n${url.pathname}${url.search}`).digest('hex'));
    assert.equal(request.headers.get('if-match'), calls.length ? `"${manifest.manifestId}"` : null);
    calls.push(url);
    const route = url.pathname.slice(prefix.length);
    if (route === 'manifest') return reply(manifest);
    if (route === 'foreign-key-check') return reply({ version: 1, manifestId: manifest.manifestId, ok: true, violations: [] });
    if (route.startsWith('tables/')) {
      const name = route.slice('tables/'.length);
      const table = tables.find(table => table.name === name);
      assert.ok(table);
      const after = url.searchParams.get('after');
      const remaining = rows.get(name).filter(row => after === null || BigInt(row.rowid) > BigInt(after));
      const visible = remaining.slice(0, 50);
      const end = remaining.length <= 50;
      return reply({ version: 1, manifestId: manifest.manifestId, table: name,
        columns: table.columns.map(column => column.name), rows: visible,
        continuation: end ? null : visible.at(-1).rowid, end });
    }
    if (route === 'objects') {
      const cursor = url.searchParams.get('cursor');
      if (cursor === null) inventoryPass++;
      const offset = cursor === null ? 0 : Number(/^opaque\/(\d+)\+=$/.exec(cursor)?.[1]);
      assert.ok(Number.isSafeInteger(offset));
      const selected = objects.slice(offset, offset + 50).map(object => structuredClone(object.metadata));
      if (failure === 'inventory' && inventoryPass > 1 && selected.length) selected[0].etag = '0'.repeat(32);
      const end = offset + selected.length >= objects.length;
      return reply({ version: 1, manifestId: manifest.manifestId, objects: selected,
        continuation: end ? null : `opaque/${offset + selected.length}+=`, end });
    }
    assert.equal(route, 'object');
    const object = objects.find(object => object.metadata.key === url.searchParams.get('key'));
    assert.ok(object);
    const bytes = Buffer.from(object.bytes);
    if (failure === 'md5') bytes[0] ^= 1;
    const body = new ReadableStream({ start(controller) {
      controller.enqueue(bytes.subarray(0, 3));
      controller.enqueue(bytes.subarray(3));
      controller.close();
    } });
    const response = new Response(body, { status: 200, headers: {
      'Content-Type': 'application/octet-stream', 'Content-Length': String(bytes.length),
      'X-Aureon-Migration-Manifest': manifest.manifestId, ETag: object.metadata.httpEtag
    } });
    response.arrayBuffer = async () => { throw new Error('Download must be streamed.'); };
    return response;
  }
  return { fetchImpl, manifest, objects, calls, inventoryPass: () => inventoryPass };
}

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'aureon-migration-export-cli-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

async function files(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) result.push(...await files(path));
    else result.push(path);
  }
  return result;
}

test('CLI export signs every paginated GET and atomically saves a complete private SQLite and R2 backup', async t => {
  const root = await setup(t);
  const outputDirectory = join(root, 'export');
  const fixture = sourceFixture();
  const result = await runMigrationExport({ origin, key, outputDirectory }, {
    fetchImpl: fixture.fetchImpl, now: () => timestamp, schemaSql
  });
  assert.equal(result.tableCount, 2);
  assert.equal(result.rowCount, '55');
  assert.equal(result.databaseBackupDirectory, join(outputDirectory, 'database'));
  assert.equal(result.objectCount, 53);
  assert.equal(result.totalBytes, fixture.objects.reduce((sum, object) => sum + object.bytes.length, 0));
  assert.deepEqual(await readdir(root), ['export']);
  assert.equal((await stat(outputDirectory)).mode & 0o777, 0o700);
  const db = new DatabaseSync(join(result.databaseBackupDirectory, 'database.sqlite'));
  try {
    const statement = db.prepare('SELECT rowid AS rid,* FROM children ORDER BY rowid');
    statement.setReadBigInts(true);
    const [minimum, maximum] = statement.all();
    assert.equal(minimum.rid, -9223372036854775808n);
    assert.equal(minimum.amount, -9223372036854775808n);
    assert.equal(minimum.parent, 9007199254740995n);
    assert.equal(minimum.label, privateText);
    assert.equal(minimum.optional, null);
    assert.equal(minimum.ratio, 0.125);
    assert.deepEqual(Buffer.from(minimum.bytes), Buffer.from([0, 255, 128]));
    assert.equal(maximum.rid, 9223372036854775807n);
    assert.equal(maximum.amount, 9223372036854775807n);
    assert.deepEqual(Buffer.from(maximum.bytes), Buffer.alloc(0));
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM parents').get().n, 53);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { db.close(); }
  for (const object of fixture.objects) {
    const filename = `${createHash('sha256').update(object.metadata.key).digest('hex')}.bin`;
    assert.deepEqual(await readFile(join(outputDirectory, 'objects', filename)), object.bytes);
  }
  const inventory = await readFile(join(outputDirectory, 'objects.json'), 'utf8');
  assert.ok(inventory.includes(fixture.objects[0].metadata.key));
  assert.match(inventory, /httpMetadata/);
  assert.match(inventory, /customMetadata/);
  assert.doesNotThrow(() => JSON.parse(inventory));
  const completion = await readFile(join(outputDirectory, 'export-complete.json'), 'utf8');
  assert.doesNotThrow(() => JSON.parse(completion));
  const exportedFiles = await files(outputDirectory);
  for (const path of exportedFiles) {
    assert.equal((await stat(path)).mode & 0o777, 0o600, path);
    const content = await readFile(path);
    assert.equal(content.includes(Buffer.from(key)), false, 'hex signing key must not be persisted');
    assert.equal(content.includes(Buffer.from(key, 'hex')), false, 'decoded signing key must not be persisted');
  }
  assert.equal(fixture.inventoryPass(), 2);
  assert.equal(fixture.calls.filter(url => url.pathname === `${prefix}manifest`).length, 2);
  assert.equal(fixture.calls.filter(url => url.pathname === `${prefix}objects`).length, 4);
  assert.equal(fixture.calls.filter(url => url.pathname === `${prefix}tables/parents`).length, 2);
});

test('unsafe source origins are rejected before any fetch or output is created', async t => {
  const root = await setup(t);
  for (const unsafe of [origin.replace('https:', 'http:'), `${origin}/path`, `${origin}?query=1`, `${origin}#fragment`,
    origin.replace('https://', 'https://user:password@'), 'https://127.0.0.1', 'file:///private/source']) {
    let calls = 0;
    await assert.rejects(runMigrationExport({ origin: unsafe, key, outputDirectory: join(root, 'export') }, {
      now: () => timestamp, schemaSql, fetchImpl: async () => { calls++; throw new Error('No fetch allowed.'); }
    }), { message: 'Migration export failed.' });
    assert.equal(calls, 0, unsafe);
    assert.deepEqual(await readdir(root), []);
  }
});

test('object checksum mismatch or a changed final source inventory leaves no final or partial export and exposes no secrets', async t => {
  const root = await setup(t);
  for (const failure of ['md5', 'inventory']) {
    const fixture = sourceFixture({ failure });
    await assert.rejects(runMigrationExport({ origin, key, outputDirectory: join(root, 'export') }, {
      fetchImpl: fixture.fetchImpl, now: () => timestamp, schemaSql
    }), error => {
      assert.equal(error.message, 'Migration export failed.');
      assert.doesNotMatch(String(error.stack), new RegExp(key));
      assert.equal(String(error.stack).includes(privateText), false);
      assert.equal(String(error.stack).includes(fixture.objects[0].metadata.key), false);
      return true;
    });
    assert.ok(fixture.calls.length > 0);
    assert.deepEqual(await readdir(root), [], failure);
  }
});
