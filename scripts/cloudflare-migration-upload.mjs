import { Buffer } from 'node:buffer';
import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { createHash, createHmac } from 'node:crypto';
import { isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const maximumBytes = 32 * 1024 * 1024;
const maximumJsonBytes = 8 * 1024 * 1024;
const emptyDigest = createHash('sha256').update('').digest('hex');
const failure = () => { throw new Error('Migration upload failed.'); };
const sha256 = value => createHash('sha256').update(value).digest('hex');
const forbidden = new Set(['__proto__', 'prototype', 'constructor']);
const httpNames = new Set(['contentType', 'contentLanguage', 'contentDisposition', 'contentEncoding', 'cacheControl', 'cacheExpiry']);
class UploadSizeError extends Error {
  constructor() { super('Migration upload failed: a local file exceeds the 32 MiB receiver limit.'); }
}

function record(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype
    || Object.keys(value).some(key => forbidden.has(key))) failure();
  return value;
}
function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
}
function normalizedMetadata(value) {
  const httpMetadata = record(value.httpMetadata ?? {}), customMetadata = record(value.customMetadata ?? {});
  for (const [name, content] of Object.entries(httpMetadata)) {
    if (!httpNames.has(name) || typeof content !== 'string' || /[\x00\r\n]/.test(content)) failure();
    if (name === 'cacheExpiry' && (!Number.isFinite(Date.parse(content)) || new Date(content).toISOString() !== content)) failure();
  }
  for (const [name, content] of Object.entries(customMetadata)) {
    if (typeof content !== 'string' || name.includes('\0') || content.includes('\0')) failure();
  }
  if (Object.keys(customMetadata).length > 256) failure();
  // Omitted metadata is R2's empty map. An omitted/empty storage class denotes
  // Standard (including Miniflare's empty-string response for Standard).
  const storageClass = value.storageClass || 'Standard';
  if (!['Standard', 'InfrequentAccess'].includes(storageClass)) failure();
  const metadata = { httpMetadata: { ...httpMetadata }, customMetadata: { ...customMetadata }, storageClass };
  if (Buffer.from(JSON.stringify(metadata), 'utf8').toString('base64').length > 32768) failure();
  return metadata;
}
function validateInput(input) {
  record(input);
  if (Object.keys(input).some(name => !['origin', 'key', 'exportDirectory'].includes(name))
    || typeof input.origin !== 'string' || typeof input.key !== 'string' || !/^[a-f0-9]{64}$/i.test(input.key)
    || typeof input.exportDirectory !== 'string' || !isAbsolute(input.exportDirectory) || input.exportDirectory.includes('\0')
    || input.exportDirectory.toLowerCase().includes(input.key.toLowerCase())) failure();
  const url = new URL(input.origin);
  if (url.protocol !== 'https:' || url.username || url.password || url.port || input.origin !== url.origin
    || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+workers\.dev$/.test(url.hostname)) failure();
  return { origin: url.origin, key: Buffer.from(input.key, 'hex'), directory: resolve(input.exportDirectory) };
}
async function regularFile(pathname, maximum = maximumBytes) {
  const entry = await lstat(pathname);
  if (entry.size > maximum && maximum === maximumBytes) throw new UploadSizeError();
  if (!entry.isFile() || entry.size > maximum || entry.size < 0) failure();
  return entry;
}
async function fileBytes(pathname, maximum = maximumBytes) {
  await regularFile(pathname, maximum);
  const file = await open(pathname, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const metadata = await file.stat();
    if (metadata.size > maximum && maximum === maximumBytes) throw new UploadSizeError();
    if (!metadata.isFile() || metadata.size > maximum) failure();
    const chunks = [], scratch = Buffer.alloc(65536);
    let length = 0;
    while (true) {
      const { bytesRead } = await file.read(scratch, 0, scratch.length, null);
      if (!bytesRead) break;
      length += bytesRead;
      if (length > maximum && maximum === maximumBytes) throw new UploadSizeError();
      if (length > maximum || length > metadata.size) failure();
      chunks.push(Buffer.from(scratch.subarray(0, bytesRead)));
    }
    if (length !== metadata.size) failure();
    return Buffer.concat(chunks, length);
  } finally { await file.close(); }
}
async function jsonFile(pathname) {
  const bytes = await fileBytes(pathname, maximumJsonBytes);
  if (!Buffer.from(bytes.toString('utf8'), 'utf8').equals(bytes)) failure();
  return JSON.parse(bytes.toString('utf8'));
}
function validObjectKey(key) {
  if (typeof key !== 'string' || !key || key.includes('\0') || Buffer.byteLength(key, 'utf8') > 1024) failure();
  return key;
}
async function limitedResponse(response, maximum) {
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks = []; let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > maximum) { await reader.cancel(); failure(); }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, size);
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
async function jsonResponse(response) {
  if (!(response.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) failure();
  return JSON.parse((await limitedResponse(response, maximumJsonBytes)).toString('utf8'));
}
function responseMetadata(response) {
  const encoded = response.headers.get('x-aureon-object-metadata');
  if (!encoded || encoded.length > 32768 || encoded.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) failure();
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.toString('base64') !== encoded || !Buffer.from(bytes.toString('utf8'), 'utf8').equals(bytes)) failure();
  return normalizedMetadata(record(JSON.parse(bytes.toString('utf8'))));
}

/**
 * Upload one verified local export to an exact owner receiver origin, then GET
 * every object and verify full bytes, SHA256, metadata and complete inventory.
 * No deletes or overwrites occur. A failed run leaves previously created keys
 * private; a retry accepts a 409 only after verifying the existing object.
 * Original metadata/key mapping is retained in the objects.json backup sidecar.
 * stdin supplies only {origin,key,exportDirectory}; fetchImpl/now are test DI.
 */
export async function runMigrationUpload(input, { fetchImpl = globalThis.fetch, now = Date.now } = {}) {
  let secret;
  try {
    const { origin, key, directory } = validateInput(input); secret = key;
    if (typeof fetchImpl !== 'function' || !(await lstat(directory)).isDirectory()
      || !(await lstat(join(directory, 'objects'))).isDirectory() || !(await lstat(join(directory, 'database'))).isDirectory()) failure();
    const inventory = await jsonFile(join(directory, 'objects.json'));
    const completed = await jsonFile(join(directory, 'export-complete.json'));
    const database = await jsonFile(join(directory, 'database', 'manifest.json'));
    const databaseComplete = await jsonFile(join(directory, 'database', 'complete.json'));
    if (inventory.version !== 1 || inventory.complete !== true || !/^[a-f0-9]{64}$/.test(inventory.manifestId || '')
      || !Array.isArray(inventory.objects) || completed.complete !== true || completed.objectCount !== inventory.objects.length
      || database.version !== 1 || database.manifestId !== inventory.manifestId || databaseComplete.version !== 1
      || databaseComplete.complete !== true || databaseComplete.manifestId !== inventory.manifestId
      || !Array.isArray(databaseComplete.tables) || completed.tableCount !== databaseComplete.tables.length
      || completed.rowCount !== databaseComplete.tables.reduce((total, table) => total + BigInt(table.rows), 0n).toString()) failure();
    const currentTime = now();
    if (!Number.isSafeInteger(currentTime) || currentTime < 0) failure();
    const date = new Date(currentTime).toISOString().slice(0, 10);
    const privateFiles = ['database/database.sqlite', 'database/schema.sql', 'database/data.sql', 'database/manifest.json',
      'database/complete.json', 'objects.json', 'export-complete.json'];
    const privateSnapshots = [];
    for (const name of privateFiles) {
      const pathname = join(directory, name), bytes = await fileBytes(pathname);
      privateSnapshots.push({ name, pathname, size: bytes.length, sha256: sha256(bytes) });
    }
    const snapshotId = sha256(Buffer.from(canonical(privateSnapshots.map(({ name, size, sha256 }) => ({ name, size, sha256 }))), 'utf8'));
    // The source manifest identifies database rows, not generated restore-file
    // bytes. Include their content hash so a corrected SQL restore never reuses
    // immutable keys from an earlier representation of the same source rows.
    const prefix = `migration/${date}/${inventory.manifestId}/${snapshotId}/`;
    const attachments = [], backups = [], keys = new Set();
    let originalBytes = 0;
    for (const object of inventory.objects) {
      validObjectKey(object?.key);
      if (object.size > maximumBytes) throw new UploadSizeError();
      if (keys.has(object.key) || !Number.isSafeInteger(object.size) || object.size < 0 || object.size > maximumBytes
        || !/^[a-f0-9]{64}$/.test(object.sha256 || '')) failure();
      keys.add(object.key);
      const filename = `${sha256(Buffer.from(object.key, 'utf8'))}.bin`;
      if (object.filename !== filename) failure();
      const pathname = join(directory, 'objects', filename);
      const bytes = await fileBytes(pathname);
      if (bytes.length !== object.size || sha256(bytes) !== object.sha256) failure();
      const metadata = normalizedMetadata(object);
      attachments.push({ namespace: 'attachments', key: object.key, pathname, size: bytes.length, sha256: object.sha256, metadata });
      backups.push({ namespace: 'backups', key: `${prefix}objects/${filename}`, pathname, size: bytes.length, sha256: object.sha256, metadata });
      originalBytes += bytes.length;
      if (!Number.isSafeInteger(originalBytes)) failure();
    }
    if (completed.totalBytes !== originalBytes) failure();
    for (const { name, pathname, size, sha256: fileDigest } of privateSnapshots) {
      const contentType = name.endsWith('.json') ? 'application/json' : name.endsWith('.sql') ? 'application/sql' : 'application/vnd.sqlite3';
      backups.push({ namespace: 'backups', key: prefix + name, pathname, size, sha256: fileDigest,
        metadata: { httpMetadata: { contentType, cacheControl: 'private, no-store' },
          customMetadata: { 'aureon-manifest-id': inventory.manifestId, 'aureon-source-file': name, 'aureon-snapshot-date': date }, storageClass: 'Standard' } });
    }
    const plan = [...attachments, ...backups];
    async function request(namespace, objectKey, { method = 'GET', bytes = Buffer.alloc(0), metadata, cursor = null, inventory = false } = {}) {
      const url = new URL(`/${inventory ? 'inventory' : 'objects'}/${namespace}`, origin);
      if (inventory) { if (cursor !== null) url.searchParams.set('cursor', cursor); }
      else url.searchParams.set('key', validObjectKey(objectKey));
      const time = now();
      if (!Number.isSafeInteger(time) || time < 0) failure();
      const timestamp = String(time), bodyHash = method === 'PUT' ? sha256(bytes) : emptyDigest;
      const metadataBytes = method === 'PUT' ? Buffer.from(JSON.stringify(metadata), 'utf8') : Buffer.alloc(0);
      const signature = createHmac('sha256', secret).update(`${timestamp}\n${method}\n${url.pathname}${url.search}\n${bodyHash}\n${sha256(metadataBytes)}`).digest('hex');
      const response = await fetchImpl(url, { method, redirect: 'error', signal: AbortSignal.timeout(120000), headers: {
        Authorization: `AureonMigration ${timestamp}:${signature}`, 'x-aureon-content-sha256': bodyHash,
        'Accept-Encoding': 'identity', 'Cache-Control': 'no-store', ...(method === 'PUT'
          ? { 'x-aureon-object-metadata': metadataBytes.toString('base64'), 'Content-Length': String(bytes.length) } : {})
      }, ...(method === 'PUT' ? { body: bytes } : {}) });
      if (!response || response.redirected || (response.url && new URL(response.url).origin !== origin)) failure();
      return response;
    }
    async function list(namespace) {
      const objects = [], seen = new Set(), cursors = new Set(); let cursor = null;
      while (true) {
        const response = await request(namespace, null, { inventory: true, cursor });
        if (response.status !== 200) { await response.body?.cancel().catch(() => {}); failure(); }
        const page = await jsonResponse(response);
        if (page.version !== 1 || page.namespace !== namespace || !Array.isArray(page.objects) || page.objects.length > 50 || typeof page.end !== 'boolean') failure();
        for (const object of page.objects) {
          validObjectKey(object?.key);
          if (seen.has(object.key) || !Number.isSafeInteger(object.size) || object.size < 0) failure();
          seen.add(object.key); objects.push(object);
        }
        if (page.end) { if (page.continuation !== null) failure(); return objects; }
        if (typeof page.continuation !== 'string' || !page.continuation || page.continuation.length > 8192 || cursors.has(page.continuation)) failure();
        cursors.add(page.continuation); cursor = page.continuation;
      }
    }
    async function verify(item) {
      const response = await request(item.namespace, item.key);
      if (response.status !== 200 || response.headers.get('content-length') !== String(item.size)
        || !['', 'identity'].includes(response.headers.get('content-encoding') || '')) {
        await response.body?.cancel().catch(() => {}); failure();
      }
      if (canonical(responseMetadata(response)) !== canonical(item.metadata)) { await response.body?.cancel().catch(() => {}); failure(); }
      const bytes = await limitedResponse(response, maximumBytes);
      if (bytes.length !== item.size || sha256(bytes) !== item.sha256) failure();
    }
    const initialAttachments = await list('attachments');
    const initialBackups = (await list('backups')).filter(object => object.key.startsWith(prefix));
    const byNamespace = { attachments, backups };
    const existing = new Set();
    for (const [namespace, objects] of [['attachments', initialAttachments], ['backups', initialBackups]]) {
      const expected = new Map(byNamespace[namespace].map(item => [item.key, item]));
      for (const object of objects) {
        const item = expected.get(object.key);
        if (!item) failure();
        await verify(item); existing.add(`${namespace}\n${item.key}`);
      }
    }
    let uploadedCount = 0;
    for (const item of plan) {
      if (existing.has(`${item.namespace}\n${item.key}`)) continue;
      const bytes = await fileBytes(item.pathname);
      if (bytes.length !== item.size || sha256(bytes) !== item.sha256) failure();
      const response = await request(item.namespace, item.key, { method: 'PUT', bytes, metadata: item.metadata });
      if (![201, 409].includes(response.status)) { await response.body?.cancel().catch(() => {}); failure(); }
      const status = response.status;
      await response.body?.cancel().catch(() => {});
      await verify(item);
      if (status === 201) uploadedCount++;
      else existing.add(`${item.namespace}\n${item.key}`);
    }
    for (const namespace of ['attachments', 'backups']) {
      const actual = (await list(namespace)).filter(object => namespace === 'attachments' || object.key.startsWith(prefix));
      const expected = new Map(byNamespace[namespace].map(item => [item.key, item]));
      if (actual.length !== expected.size) failure();
      for (const object of actual) {
        const item = expected.get(object.key);
        if (!item || object.size !== item.size || canonical(normalizedMetadata(object)) !== canonical(item.metadata)
          || object.checksums?.sha256?.encoding !== 'hex' || object.checksums.sha256.value.toLowerCase() !== item.sha256) failure();
      }
    }
    return { complete: true, attachmentCount: attachments.length, backupCount: backups.length,
      uploadedCount, existingCount: existing.size, verifiedObjectCount: plan.length,
      totalBytes: plan.reduce((sum, item) => sum + item.size, 0) };
  } catch (error) { if (error instanceof UploadSizeError) throw error; failure(); }
  finally { secret?.fill(0); }
}

async function readPrivateInput() {
  if (!process.stdin.isTTY) {
    let input = ''; process.stdin.setEncoding('utf8');
    for await (const chunk of process.stdin) { input += chunk; if (Buffer.byteLength(input, 'utf8') > 65536) failure(); }
    return JSON.parse(input);
  }
  return new Promise((resolveInput, rejectInput) => {
    let input = '';
    const cleanup = () => { process.stdin.off('data', receive); process.stdin.off('error', reject); process.stdin.off('end', reject);
      process.stdin.setRawMode(false); process.stdin.pause(); };
    const reject = () => { cleanup(); rejectInput(new Error('Migration upload failed.')); };
    const receive = chunk => {
      for (const character of chunk) {
        if (character === '\u0003' || character === '\u0004') { reject(); return; }
        if (character === '\r' || character === '\n') {
          cleanup(); try { resolveInput(JSON.parse(input)); } catch { rejectInput(new Error('Migration upload failed.')); } return;
        }
        if (character === '\u007f' || character === '\b') input = [...input].slice(0, -1).join(''); else input += character;
        if (Buffer.byteLength(input, 'utf8') > 65536) { reject(); return; }
      }
    };
    process.stdin.setEncoding('utf8'); process.stdin.setRawMode(true); process.stdin.on('data', receive);
    process.stdin.on('error', reject); process.stdin.on('end', reject); process.stdout.write('READY\n'); process.stdin.resume();
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (process.argv.length !== 2) failure();
    process.stdout.write(JSON.stringify(await runMigrationUpload(await readPrivateInput())) + '\n');
  } catch (error) { process.stderr.write((error instanceof UploadSizeError ? error.message : 'Migration upload failed.') + '\n'); process.exitCode = 1; }
}
