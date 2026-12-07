import { Buffer } from 'node:buffer';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const maximumBytes = 32 * 1024 * 1024;
const maximumMetadataHeaderLength = 32768;
const emptyDigest = createHash('sha256').update('').digest('hex');
const httpMetadataNames = new Set(['contentType', 'contentLanguage', 'contentDisposition', 'contentEncoding', 'cacheControl', 'cacheExpiry']);
const forbiddenNames = new Set(['__proto__', 'prototype', 'constructor']);

class ImportError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}
const invalid = () => { throw new ImportError(400, 'migration_request_invalid'); };
const unavailable = () => { throw new ImportError(503, 'migration_storage_unavailable'); };
const digest = value => createHash('sha256').update(value).digest('hex');

function privateHeaders() {
  return new Headers({ 'Cache-Control': 'private, no-store, max-age=0', 'CDN-Cache-Control': 'no-store',
    Pragma: 'no-cache', Expires: '0', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    Vary: 'Authorization' });
}
function json(status, value, extra = {}) {
  const headers = privateHeaders(); headers.set('Content-Type', 'application/json; charset=utf-8');
  for (const [key, value] of Object.entries(extra)) headers.set(key, value);
  return new Response(JSON.stringify(value), { status, headers });
}
function notFound() { return json(404, { error: { code: 'not_found', message: 'Not found.' } }); }

function enabledKey(env, now) {
  const key = env.AUREON_MIGRATION_IMPORT_KEY;
  const expires = env.AUREON_MIGRATION_IMPORT_EXPIRES;
  if (!Number.isSafeInteger(now) || now < 0 || env.AUREON_MIGRATION_IMPORT_ENABLE !== '1'
    || typeof key !== 'string' || !/^[a-f0-9]{64}$/i.test(key) || typeof expires !== 'string'
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(expires)) return null;
  const expiry = Date.parse(expires);
  const canonical = expires.includes('.') ? expires : expires.replace('Z', '.000Z');
  if (!Number.isFinite(expiry) || new Date(expiry).toISOString() !== canonical || expiry <= now || expiry - now > 86400000) return null;
  return Buffer.from(key, 'hex');
}

function metadataBytes(request) {
  const encoded = request.headers.get('x-aureon-object-metadata');
  if (request.method !== 'PUT') return encoded === null ? Buffer.alloc(0) : null;
  if (typeof encoded !== 'string' || !encoded || encoded.length > maximumMetadataHeaderLength
    || encoded.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) return null;
  const bytes = Buffer.from(encoded, 'base64');
  return bytes.toString('base64') === encoded && Buffer.from(bytes.toString('utf8'), 'utf8').equals(bytes) ? bytes : null;
}

function authorized(request, key, now, metadata) {
  const match = /^AureonMigration (\d{13}):([a-f0-9]{64})$/i.exec(request.headers.get('authorization') || '');
  const bodyDigest = request.headers.get('x-aureon-content-sha256');
  if (!match || metadata === null || Math.abs(now - Number(match[1])) > 60000 || !/^[a-f0-9]{64}$/.test(bodyDigest || '')) return false;
  const url = new URL(request.url);
  const payload = `${match[1]}\n${request.method}\n${url.pathname}${url.search}\n${bodyDigest}\n${digest(metadata)}`;
  const expected = createHmac('sha256', key).update(payload).digest();
  const supplied = Buffer.from(match[2], 'hex');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function record(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype
    || Object.keys(value).some(name => forbiddenNames.has(name))) invalid();
  return value;
}
function parseMetadata(bytes) {
  let value;
  try { value = JSON.parse(bytes.toString('utf8')); } catch { invalid(); }
  record(value);
  if (Object.keys(value).some(name => !['httpMetadata', 'customMetadata', 'storageClass'].includes(name))) invalid();
  const result = {};
  if (Object.hasOwn(value, 'httpMetadata')) {
    const http = record(value.httpMetadata);
    result.httpMetadata = {};
    for (const [name, content] of Object.entries(http)) {
      if (!httpMetadataNames.has(name) || typeof content !== 'string' || /[\x00\r\n]/.test(content)) invalid();
      if (name === 'cacheExpiry') {
        const date = new Date(content);
        if (!Number.isFinite(date.getTime()) || date.toISOString() !== content) invalid();
        result.httpMetadata[name] = date;
      } else result.httpMetadata[name] = content;
    }
  }
  if (Object.hasOwn(value, 'customMetadata')) {
    const custom = record(value.customMetadata);
    if (Object.keys(custom).length > 256 || Object.entries(custom).some(([name, content]) =>
      typeof content !== 'string' || name.includes('\0') || content.includes('\0'))) invalid();
    result.customMetadata = { ...custom };
  }
  if (Object.hasOwn(value, 'storageClass')) {
    if (!['Standard', 'InfrequentAccess'].includes(value.storageClass)) invalid();
    result.storageClass = value.storageClass;
  }
  return result;
}

function parameters(url, allowed) {
  for (const name of url.searchParams.keys()) if (!allowed.includes(name) || url.searchParams.getAll(name).length !== 1) invalid();
}
function objectKey(value) {
  if (typeof value !== 'string' || !value || value.includes('\0') || Buffer.byteLength(value, 'utf8') > 1024) invalid();
  return value;
}
function cursor(value) {
  if (value === null) return null;
  if (!value || value.length > 8192 || /[\x00-\x1f\x7f]/.test(value)) invalid();
  return value;
}

async function boundedBody(request) {
  const declared = request.headers.get('content-length');
  if (declared !== null && !/^\d+$/.test(declared)) invalid();
  if (declared !== null && Number(declared) > maximumBytes) throw new ImportError(413, 'migration_object_too_large');
  const reader = request.body?.getReader();
  const chunks = [];
  const hash = createHash('sha256');
  let length = 0;
  if (reader) {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > maximumBytes || (declared !== null && length > Number(declared))) {
          await reader.cancel();
          throw new ImportError(length > maximumBytes ? 413 : 400, length > maximumBytes ? 'migration_object_too_large' : 'migration_request_invalid');
        }
        chunks.push(value); hash.update(value);
      }
    } finally { reader.releaseLock(); }
  }
  if (declared !== null && length !== Number(declared)) invalid();
  if (hash.digest('hex') !== request.headers.get('x-aureon-content-sha256')) throw new ImportError(400, 'migration_content_checksum_mismatch');
  return Buffer.concat(chunks, length);
}

function metadataValue(value, depth = 0) {
  if (depth > 12) unavailable();
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString();
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
    const bytes = value instanceof ArrayBuffer ? new Uint8Array(value) : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    return { encoding: 'hex', value: Buffer.from(bytes).toString('hex') };
  }
  if (Array.isArray(value)) return value.map(item => metadataValue(item, depth + 1));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)
    .map(([name, item]) => [name, metadataValue(item, depth + 1)]));
  unavailable();
}
function objectMetadata(object) {
  const value = {};
  for (const name of ['httpMetadata', 'customMetadata', 'storageClass']) {
    if (object[name] !== undefined) value[name] = metadataValue(object[name]);
  }
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64');
}
function safeObject(object) {
  if (!object || !Number.isSafeInteger(object.size) || object.size < 0 || typeof object.etag !== 'string'
    || !/^[A-Za-z0-9_-]{1,200}$/.test(object.etag)) unavailable();
  return object;
}

/**
 * Temporary private server-to-server receiver. Disabled unless explicitly
 * enabled with a separate 32-byte hex key and an expiry within 24 hours.
 *
 * HMAC-SHA256(Buffer.from(KEY, 'hex'),
 *   `${timestamp}\n${method}\n${pathname}${search}\n${bodySHA256}\n${metadataSHA256}`)
 * metadataSHA256 hashes decoded raw UTF-8 JSON bytes, not base64 text.
 * GET/HEAD require the empty-body hash and no metadata header.
 * PUT is create-only; existing keys are never overwritten.
 */
export function createMigrationImportWorker({ now = Date.now } = {}) {
  return { async fetch(request, env = {}) {
    const url = new URL(request.url);
    const match = /^\/(objects|inventory)\/(attachments|backups)$/.exec(url.pathname);
    if (!match) return notFound();
    const currentTime = now();
    const key = enabledKey(env, currentTime);
    const metadata = metadataBytes(request);
    if (!key || !authorized(request, key, currentTime, metadata)) return notFound();
    try {
      const inventory = match[1] === 'inventory';
      const methods = inventory ? ['GET'] : ['GET', 'HEAD', 'PUT'];
      if (!methods.includes(request.method)) return json(405, { error: { code: 'method_not_allowed', message: 'Method not allowed.' } }, { Allow: methods.join(', ') });
      parameters(url, inventory ? ['cursor'] : ['key']);
      const bucket = match[2] === 'attachments' ? env.BUCKET : env.BACKUPS;
      if (!bucket || ['get', 'head', 'put', 'list'].some(name => typeof bucket[name] !== 'function')) unavailable();
      if (request.method !== 'PUT' && (request.headers.get('x-aureon-content-sha256') !== emptyDigest
        || request.body !== null || ![null, '0'].includes(request.headers.get('content-length')))) invalid();
      if (inventory) {
        const current = cursor(url.searchParams.get('cursor'));
        const listed = await bucket.list({ limit: 50, ...(current === null ? {} : { cursor: current }), include: ['httpMetadata', 'customMetadata'] });
        if (!listed || !Array.isArray(listed.objects) || listed.objects.length > 50 || typeof listed.truncated !== 'boolean') unavailable();
        const keys = new Set();
        const objects = listed.objects.map(object => {
          safeObject(object); objectKey(object.key);
          if (keys.has(object.key)) unavailable();
          keys.add(object.key); return metadataValue(object);
        });
        const continuation = listed.truncated ? cursor(listed.cursor ?? null) : null;
        if (listed.truncated && (continuation === null || continuation === current)) unavailable();
        return json(200, { version: 1, namespace: match[2], objects, continuation, end: !listed.truncated });
      }
      const name = objectKey(url.searchParams.get('key'));
      if (request.method === 'PUT') {
        const settings = parseMetadata(metadata);
        const bytes = await boundedBody(request);
        const object = await bucket.put(name, bytes, { ...settings, sha256: request.headers.get('x-aureon-content-sha256'), onlyIf: { etagDoesNotMatch: '*' } });
        if (object === null) return json(409, { error: { code: 'migration_object_exists', message: 'The target object already exists.' } });
        safeObject(object);
        if (object.size !== bytes.byteLength) unavailable();
        return json(201, { version: 1, key: name, size: object.size, etag: object.etag,
          sha256: request.headers.get('x-aureon-content-sha256') });
      }
      const object = await (request.method === 'HEAD' ? bucket.head(name) : bucket.get(name));
      if (!object) return notFound();
      safeObject(object);
      if (request.method === 'GET' && object.size > 0 && !object.body) unavailable();
      const headers = privateHeaders();
      headers.set('Content-Type', 'application/octet-stream'); headers.set('Content-Disposition', 'attachment');
      headers.set('Content-Length', String(object.size)); headers.set('ETag', `"${object.etag}"`);
      headers.set('x-aureon-object-metadata', objectMetadata(object));
      return new Response(request.method === 'HEAD' ? null : object.body || null, { status: 200, headers });
    } catch (error) {
      return json(error instanceof ImportError ? error.status : 503, { error: {
        code: error instanceof ImportError ? error.code : 'migration_storage_unavailable', message: 'Migration request could not be completed.'
      } });
    }
  } };
}

export default createMigrationImportWorker();
