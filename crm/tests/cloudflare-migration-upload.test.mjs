import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { chmod, mkdtemp, mkdir, readFile, rm, truncate, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runMigrationUpload } from '../../scripts/cloudflare-migration-upload.mjs';
import { createMigrationImportWorker } from '../../cloudflare/migration-import-worker.mjs';

const now = 1796630400000;
const origin = 'https://migration-test.owner.workers.dev';
const key = '12'.repeat(32);
const hash = value => createHash('sha256').update(value).digest('hex');

class Bucket {
  constructor() { this.objects = new Map(); this.putCalls = 0; this.raceFirstPut = false; }
  async put(name, value, settings) {
    this.putCalls++; assert.deepEqual(settings.onlyIf, { etagDoesNotMatch: '*' });
    if (this.objects.has(name)) return null;
    const bytes = Buffer.from(value); assert.equal(settings.sha256, hash(bytes));
    const object = { key: name, size: bytes.length, etag: createHash('md5').update(bytes).digest('hex'),
      httpMetadata: structuredClone(settings.httpMetadata || {}), customMetadata: structuredClone(settings.customMetadata || {}),
      storageClass: '', checksums: { sha256: Buffer.from(settings.sha256, 'hex') }, uploaded: new Date(now) };
    this.objects.set(name, { bytes, object });
    if (this.raceFirstPut) { this.raceFirstPut = false; return null; }
    return structuredClone(object);
  }
  async head(name) { return structuredClone(this.objects.get(name)?.object || null); }
  async get(name) {
    const found = this.objects.get(name);
    return found ? { ...structuredClone(found.object), body: new Response(found.bytes).body } : null;
  }
  async list() { return { objects: [...this.objects.values()].map(value => structuredClone(value.object)), truncated: false }; }
}
async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'aureon-target-upload-test-'));
  await chmod(directory, 0o700); t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(join(directory, 'objects'), { mode: 0o700 }); await mkdir(join(directory, 'database'), { mode: 0o700 });
  const objects = [
    { key: '../../opaque/консоль.pdf', bytes: Buffer.from([0, 255, 128, 10]), httpMetadata: { contentType: 'application/pdf',
      contentLanguage: 'uk', contentDisposition: 'attachment; filename="test.pdf"', cacheControl: 'private',
      cacheExpiry: '2026-12-09T12:00:00.000Z' }, customMetadata: { owner: 'Команда' }, storageClass: 'Standard' },
    { key: 'test-empty', bytes: Buffer.alloc(0) }
  ];
  const listing = [];
  for (const object of objects) {
    const filename = hash(Buffer.from(object.key)) + '.bin';
    await writeFile(join(directory, 'objects', filename), object.bytes, { mode: 0o600 });
    const { bytes, ...metadata } = object;
    listing.push({ ...metadata, filename, size: bytes.length, sha256: hash(bytes), etag: createHash('md5').update(bytes).digest('hex') });
  }
  const manifestId = 'a'.repeat(64);
  const files = { 'objects.json': { version: 1, complete: true, manifestId, objects: listing },
    'export-complete.json': { complete: true, objectCount: 2, totalBytes: 4, tableCount: 1, rowCount: '1' },
    'database/manifest.json': { version: 1, manifestId },
    'database/complete.json': { version: 1, complete: true, manifestId, tables: [{ table: 'users', rows: '1' }] } };
  for (const [name, contents] of Object.entries(files)) await writeFile(join(directory, name), JSON.stringify(contents), { mode: 0o600 });
  await writeFile(join(directory, 'database', 'database.sqlite'), Buffer.from('test-only SQLite backup fixture'), { mode: 0o600 });
  await writeFile(join(directory, 'database', 'schema.sql'), 'CREATE TABLE test(id INTEGER);', { mode: 0o600 });
  await writeFile(join(directory, 'database', 'data.sql'), 'INSERT INTO test VALUES(1);', { mode: 0o600 });
  const env = { BUCKET: new Bucket(), BACKUPS: new Bucket(), AUREON_MIGRATION_IMPORT_ENABLE: '1',
    AUREON_MIGRATION_IMPORT_KEY: key, AUREON_MIGRATION_IMPORT_EXPIRES: new Date(now + 3600000).toISOString() };
  const receiver = createMigrationImportWorker({ now: () => now });
  const calls = [];
  const fetchImpl = async (url, init) => {
    assert.equal(url.origin, origin); assert.equal(init.redirect, 'error'); calls.push({ pathname: url.pathname, method: init.method });
    return receiver.fetch(new Request(url, init), env);
  };
  return { directory, objects, listing, env, fetchImpl, calls,
    input: { origin, key, exportDirectory: directory } };
}

test('uploader verifies a create-only race, full bytes and metadata, complete inventories and resumable private backups', async t => {
  const data = await fixture(t);
  data.env.BUCKET.raceFirstPut = true;
  const result = await runMigrationUpload(data.input, { fetchImpl: data.fetchImpl, now: () => now });
  assert.deepEqual(result, { complete: true, attachmentCount: 2, backupCount: 9,
    uploadedCount: 10, existingCount: 1, verifiedObjectCount: 11, totalBytes: result.totalBytes });
  assert.ok(result.totalBytes > 8); assert.equal(data.env.BUCKET.objects.size, 2); assert.equal(data.env.BACKUPS.objects.size, 9);
  assert.deepEqual(data.env.BUCKET.objects.get(data.objects[0].key).bytes, data.objects[0].bytes);
  assert.equal(data.env.BUCKET.objects.get(data.objects[0].key).object.customMetadata.owner, 'Команда');
  const sidecar = [...data.env.BACKUPS.objects].find(([name]) => name.endsWith('/objects.json'));
  assert.equal(JSON.parse(sidecar[1].bytes.toString('utf8')).objects[0].key, '../../opaque/консоль.pdf');
  for (const object of data.objects) {
    const filename = hash(Buffer.from(object.key)) + '.bin';
    const copy = [...data.env.BACKUPS.objects].find(([name]) => name.endsWith('/objects/' + filename));
    assert.deepEqual(copy[1].bytes, object.bytes);
  }
  const puts = data.env.BUCKET.putCalls + data.env.BACKUPS.putCalls;
  const retry = await runMigrationUpload(data.input, { fetchImpl: data.fetchImpl, now: () => now });
  assert.equal(retry.uploadedCount, 0); assert.equal(retry.existingCount, 11);
  assert.equal(data.env.BUCKET.putCalls + data.env.BACKUPS.putCalls, puts);
  // Corrected restore SQL for the same source manifest gets new immutable
  // snapshot keys; an unchanged restart above reused the original keys.
  const previousBackups = new Map([...data.env.BACKUPS.objects].map(([name, value]) => [name, Buffer.from(value.bytes)]));
  await writeFile(join(data.directory, 'database', 'data.sql'), 'INSERT INTO test VALUES(1);\n-- parent-first restore representation\n');
  const corrected = await runMigrationUpload(data.input, { fetchImpl: data.fetchImpl, now: () => now });
  assert.equal(corrected.uploadedCount, 9); assert.equal(corrected.existingCount, 2);
  assert.equal(data.env.BACKUPS.objects.size, 18);
  for (const [name, bytes] of previousBackups) assert.deepEqual(data.env.BACKUPS.objects.get(name).bytes, bytes);
});

test('tampered verification stops further writes without overwrites; invalid or oversized local inputs make no network calls', async t => {
  const data = await fixture(t);
  const tamperedFetch = async (url, init) => {
    const response = await data.fetchImpl(url, init);
    if (url.pathname === '/objects/attachments' && init.method === 'GET' && response.status === 200) {
      const bytes = Buffer.from(await response.arrayBuffer()); bytes[0] ^= 1;
      return new Response(bytes, { status: 200, headers: response.headers });
    }
    return response;
  };
  await assert.rejects(runMigrationUpload(data.input, { fetchImpl: tamperedFetch, now: () => now }), /^Error: Migration upload failed\.$/);
  assert.equal(data.env.BUCKET.putCalls, 1); assert.equal(data.env.BUCKET.objects.size, 1);
  assert.equal(data.env.BACKUPS.putCalls, 0); assert.equal(data.env.BACKUPS.objects.size, 0);
  // The original uploaded bytes remain unchanged and private after failure.
  assert.deepEqual(data.env.BUCKET.objects.get(data.objects[0].key).bytes, data.objects[0].bytes);
  data.calls.length = 0;
  const objectPath = join(data.directory, 'objects', data.listing[0].filename);
  await writeFile(objectPath, Buffer.from('locally tampered bytes'));
  await assert.rejects(runMigrationUpload(data.input, { fetchImpl: data.fetchImpl, now: () => now }), /Migration upload failed/);
  assert.equal(data.calls.length, 0);
  await writeFile(objectPath, data.objects[0].bytes);
  const databasePath = join(data.directory, 'database', 'database.sqlite');
  await truncate(databasePath, 32 * 1024 * 1024 + 1);
  await assert.rejects(runMigrationUpload(data.input, { fetchImpl: data.fetchImpl, now: () => now }), /32 MiB receiver limit/);
  assert.equal(data.calls.length, 0);
  for (const invalid of ['http://migration-test.owner.workers.dev', origin + '/path', origin + '?key=secret', 'https://attacker.example']) {
    await assert.rejects(runMigrationUpload({ ...data.input, origin: invalid }, { fetchImpl: data.fetchImpl, now: () => now }), /Migration upload failed/);
  }
  assert.equal(data.calls.length, 0);
});
