import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash, createHmac } from 'node:crypto';
import { createMigrationImportWorker } from '../../cloudflare/migration-import-worker.mjs';

const now = Date.now();
const key = '12'.repeat(32);
const sha256 = value => createHash('sha256').update(value).digest('hex');
const origin = 'https://migration-test.owner.workers.dev';
const metadata = { httpMetadata: { contentType: 'application/pdf', contentLanguage: 'uk',
  contentDisposition: 'attachment; filename="test.pdf"', contentEncoding: 'identity', cacheControl: 'private, max-age=0',
  cacheExpiry: '2026-12-09T12:00:00.000Z' }, customMetadata: { owner: 'Команда', source: 'test-only' }, storageClass: 'Standard' };

class Bucket {
  constructor() { this.objects = new Map(); this.calls = []; }
  async put(name, value, options) {
    this.calls.push(['put', name]);
    assert.deepEqual(options.onlyIf, { etagDoesNotMatch: '*' });
    if (this.objects.has(name)) return null;
    const bytes = Buffer.from(value); assert.equal(options.sha256, sha256(bytes));
    const object = { key: name, size: bytes.length, etag: createHash('md5').update(bytes).digest('hex'),
      uploaded: new Date('2026-12-07T00:00:00.000Z'), httpMetadata: structuredClone(options.httpMetadata || {}),
      customMetadata: structuredClone(options.customMetadata || {}), storageClass: options.storageClass || 'Standard',
      checksums: { sha256: Buffer.from(options.sha256, 'hex') } };
    this.objects.set(name, { object, bytes });
    return structuredClone(object);
  }
  async head(name) { this.calls.push(['head', name]); return structuredClone(this.objects.get(name)?.object || null); }
  async get(name) {
    this.calls.push(['get', name]); const found = this.objects.get(name);
    return found ? { ...structuredClone(found.object), body: new Response(found.bytes).body } : null;
  }
  async list(options) {
    this.calls.push(['list', options]);
    return { objects: [...this.objects.values()].map(value => structuredClone(value.object)), truncated: false };
  }
}
function setup() {
  return { BUCKET: new Bucket(), BACKUPS: new Bucket(), AUREON_MIGRATION_IMPORT_ENABLE: '1',
    AUREON_MIGRATION_IMPORT_KEY: key, AUREON_MIGRATION_IMPORT_EXPIRES: new Date(now + 3600000).toISOString() };
}
function signed(path = '/objects/attachments?key=test.pdf', { method = 'GET', bytes = Buffer.alloc(0),
  metadataValue = metadata, rawMetadata, stamp = now, signedBodyDigest, body, contentLength } = {}) {
  const raw = method === 'PUT' ? Buffer.from(rawMetadata ?? JSON.stringify(metadataValue), 'utf8') : Buffer.alloc(0);
  const checksum = signedBodyDigest || sha256(bytes);
  const payload = `${stamp}\n${method}\n${path}\n${checksum}\n${sha256(raw)}`;
  const headers = new Headers({ Authorization: `AureonMigration ${stamp}:${createHmac('sha256', Buffer.from(key, 'hex')).update(payload).digest('hex')}`,
    'x-aureon-content-sha256': checksum });
  if (method === 'PUT') headers.set('x-aureon-object-metadata', raw.toString('base64'));
  if (contentLength !== undefined) headers.set('Content-Length', String(contentLength));
  return new Request(origin + path, { method, headers,
    ...(method === 'PUT' ? { body: body ?? bytes, ...(body instanceof ReadableStream ? { duplex: 'half' } : {}) } : {}) });
}

test('disabled, expired, malformed and stale authorization cannot read or write either private bucket', async () => {
  const env = setup(); const worker = createMigrationImportWorker({ now: () => now });
  for (const changes of [{ AUREON_MIGRATION_IMPORT_ENABLE: '0' }, { AUREON_MIGRATION_IMPORT_KEY: 'short' },
    { AUREON_MIGRATION_IMPORT_EXPIRES: new Date(now - 1).toISOString() },
    { AUREON_MIGRATION_IMPORT_EXPIRES: new Date(now + 86400001).toISOString() }]) {
    assert.equal((await worker.fetch(signed(), { ...env, ...changes })).status, 404);
  }
  for (const input of [new Request(origin + '/objects/attachments?key=test.pdf'), signed(undefined, { stamp: now - 61000 })]) {
    assert.equal((await worker.fetch(input, env)).status, 404);
  }
  assert.deepEqual(env.BUCKET.calls, []); assert.deepEqual(env.BACKUPS.calls, []);
});

test('signature covers exact method, namespace, query, body checksum and raw metadata bytes', async () => {
  const env = setup(); const worker = createMigrationImportWorker({ now: () => now });
  const bytes = Buffer.from('exact test bytes');
  const changedMetadata = signed(undefined, { method: 'PUT', bytes });
  changedMetadata.headers.set('x-aureon-object-metadata', Buffer.from('{}').toString('base64'));
  const changedChecksum = signed(undefined, { method: 'PUT', bytes });
  changedChecksum.headers.set('x-aureon-content-sha256', '0'.repeat(64));
  const original = signed(undefined, { method: 'PUT', bytes });
  const changedPath = new Request(origin + '/objects/backups?key=test.pdf', original);
  for (const input of [changedMetadata, changedChecksum, changedPath]) assert.equal((await worker.fetch(input, env)).status, 404);
  const changedBody = signed(undefined, { method: 'PUT', bytes, body: Buffer.from('tampered bytes') });
  const response = await worker.fetch(changedBody, env);
  assert.equal(response.status, 400); assert.equal((await response.json()).error.code, 'migration_content_checksum_mismatch');
  assert.deepEqual(env.BUCKET.calls, []); assert.deepEqual(env.BACKUPS.calls, []);
});

test('create-only PUT preserves exact bytes and metadata, GET/HEAD stay private, and namespaces stay separate', async () => {
  const env = setup(); const worker = createMigrationImportWorker({ now: () => now });
  const bytes = Buffer.from([0, 255, 128, 10, 13, 65]);
  const path = '/objects/attachments?key=' + encodeURIComponent('../../opaque/консоль.pdf');
  const created = await worker.fetch(signed(path, { method: 'PUT', bytes }), env);
  assert.equal(created.status, 201); assert.equal((await created.json()).sha256, sha256(bytes));
  assert.ok(env.BUCKET.objects.get('../../opaque/консоль.pdf').object.httpMetadata.cacheExpiry instanceof Date);
  assert.equal((await worker.fetch(signed(path, { method: 'PUT', bytes: Buffer.from('replacement') }), env)).status, 409);
  const response = await worker.fetch(signed(path), env);
  assert.equal(response.status, 200); assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  assert.equal(response.headers.get('content-length'), String(bytes.length));
  assert.deepEqual(JSON.parse(Buffer.from(response.headers.get('x-aureon-object-metadata'), 'base64').toString('utf8')), metadata);
  assert.match(response.headers.get('cache-control'), /private.*no-store/);
  assert.equal(response.headers.get('access-control-allow-origin'), null);
  assert.equal(response.headers.get('content-type'), 'application/octet-stream');
  const head = await worker.fetch(signed(path, { method: 'HEAD' }), env);
  assert.equal(head.status, 200); assert.equal(await head.text(), ''); assert.equal(head.headers.get('content-length'), '6');
  assert.equal((await worker.fetch(signed('/objects/backups?key=' + encodeURIComponent('../../opaque/консоль.pdf')), env)).status, 404);
  assert.equal((await worker.fetch(signed('/objects/backups?key=backup.sql', { method: 'PUT', bytes }), env)).status, 201);
  assert.equal(env.BACKUPS.objects.size, 1); assert.equal(env.BUCKET.objects.size, 1);
});

test('inventory honors truncated cursors even on short pages and includes checksum and metadata', async () => {
  const env = setup(); const worker = createMigrationImportWorker({ now: () => now });
  await worker.fetch(signed(undefined, { method: 'PUT', bytes: Buffer.from('inventory bytes') }), env);
  const object = [...env.BUCKET.objects.values()][0].object;
  env.BUCKET.list = async options => {
    assert.deepEqual(options.include, ['httpMetadata', 'customMetadata']); assert.equal(options.limit, 50);
    return options.cursor ? { objects: [], truncated: false } : { objects: [object], truncated: true, cursor: 'next-page' };
  };
  const first = await (await worker.fetch(signed('/inventory/attachments'), env)).json();
  assert.equal(first.end, false); assert.equal(first.continuation, 'next-page'); assert.equal(first.objects.length, 1);
  assert.deepEqual(first.objects[0].checksums.sha256, { encoding: 'hex', value: sha256(Buffer.from('inventory bytes')) });
  const last = await (await worker.fetch(signed('/inventory/attachments?cursor=next-page'), env)).json();
  assert.equal(last.end, true); assert.equal(last.continuation, null);
  env.BUCKET.list = async () => ({ objects: [], truncated: true, cursor: 'same' });
  assert.equal((await worker.fetch(signed('/inventory/attachments?cursor=same'), env)).status, 503);
});

test('actual stream size is bounded independently of Content-Length and invalid metadata never reaches R2', async () => {
  const env = setup(); const worker = createMigrationImportWorker({ now: () => now });
  const declared = await worker.fetch(signed(undefined, { method: 'PUT', bytes: Buffer.from('x'), contentLength: 32 * 1024 * 1024 + 1 }), env);
  assert.equal(declared.status, 413);
  let cancelled = false;
  const stream = new ReadableStream({ start(controller) {
    controller.enqueue(new Uint8Array(16 * 1024 * 1024)); controller.enqueue(new Uint8Array(17 * 1024 * 1024));
  }, cancel() { cancelled = true; } });
  const streamed = await worker.fetch(signed(undefined, { method: 'PUT', body: stream, signedBodyDigest: '0'.repeat(64) }), env);
  assert.equal(streamed.status, 413); assert.equal(cancelled, true);
  for (const rawMetadata of ['{"customMetadata":{"__proto__":"bad"}}', '{"httpMetadata":{"unsupported":"bad"}}',
    '{"httpMetadata":{"cacheExpiry":"not-a-date"}}', '{"customMetadata":{"key":12}}']) {
    assert.equal((await worker.fetch(signed(undefined, { method: 'PUT', rawMetadata }), env)).status, 400);
  }
  assert.deepEqual(env.BUCKET.calls, []);
});

test('unexpected paths and methods, invalid keys and storage failures never expose data or error details', async () => {
  const env = setup(); const worker = createMigrationImportWorker({ now: () => now });
  for (const path of ['/api/dashboard', '/objects/unknown?key=x', '/objects/attachments/', '/inventory/attachments/']) {
    assert.equal((await worker.fetch(signed(path), env)).status, 404);
  }
  const method = new Request(origin + '/objects/attachments?key=x', { method: 'DELETE', headers: signed().headers });
  method.headers.set('authorization', `AureonMigration ${now}:${createHmac('sha256', Buffer.from(key, 'hex'))
    .update(`${now}\nDELETE\n/objects/attachments?key=x\n${sha256('')}\n${sha256('')}`).digest('hex')}`);
  assert.equal((await worker.fetch(method, env)).status, 405);
  for (const path of ['/objects/attachments?key=x&key=y', '/objects/attachments?key=%00', '/objects/attachments?key=' + 'x'.repeat(1025)]) {
    assert.equal((await worker.fetch(signed(path), env)).status, 400);
  }
  env.BUCKET.get = async () => { throw new Error('private storage identifier or secret'); };
  const error = await worker.fetch(signed(), env);
  assert.equal(error.status, 503); assert.doesNotMatch(await error.text(), /private storage identifier or secret/);
});
