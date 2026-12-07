import { createCrmProxy } from '../netlify/edge-functions/crm-api.js';

const videos = new Set([
  '/aureon-brand-film.mp4', '/aureon-brand-film-mobile.mp4',
  '/hero-android-motion.mp4', '/hero-android-motion-mobile.mp4'
]);
const maximumVideoBytes = 25 * 1024 * 1024;
const conditionalHeaders = ['if-match', 'if-none-match', 'if-modified-since', 'if-unmodified-since'];
const reservedPaths = new Set(['/_worker.js', '/_headers', '/_routes.json']);

function length(headers) {
  const value = headers.get('content-length');
  return value !== null && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
}

function byteRange(value, size) {
  const match = value?.length <= 128 && /^bytes=(\d*)-(\d*)$/i.exec(value.trim());
  // Unsupported units, malformed and multipart ranges may be ignored (full 200).
  if (!match || (!match[1] && !match[2])) return null;
  const total = BigInt(size);
  if (!total) return false;
  if (!match[1]) {
    const suffix = BigInt(match[2]);
    return suffix ? { start: Number(suffix >= total ? 0n : total - suffix), end: size - 1 } : false;
  }
  const start = BigInt(match[1]);
  const end = match[2] ? BigInt(match[2]) : total - 1n;
  if (start >= total || end < start) return false;
  return { start: Number(start), end: Number(end >= total ? total - 1n : end) };
}

function ifRangeMatches(request, headers) {
  const value = request.headers.get('if-range');
  if (!value) return true;
  if (value.startsWith('"')) return value === headers.get('etag');
  if (value.startsWith('W/')) return false;
  const modified = headers.get('last-modified');
  const date = Date.parse(value);
  return modified !== null && Number.isFinite(date) && date === Date.parse(modified);
}

function validNativeRange(request, response) {
  const value = response.headers.get('content-range') || '';
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(value);
  if (!match || !ifRangeMatches(request, response.headers)) return false;
  const [start, end, size] = match.slice(1).map(Number);
  if (![start, end, size].every(Number.isSafeInteger) || size > maximumVideoBytes) return false;
  const range = byteRange(request.headers.get('range'), size);
  const declared = length(response.headers);
  return range && range.start === start && range.end === end && (declared === null || declared === end - start + 1);
}

async function discard(response) {
  try { await response.body?.cancel(); } catch { /* A closed asset stream needs no cleanup. */ }
}

async function headResponse(request, response) {
  if (request.method !== 'HEAD' || !response.body) return response;
  await discard(response);
  return new Response(null, { status: response.status, statusText: response.statusText, headers: response.headers });
}

function unavailable() {
  return new Response('Media asset is unavailable.', { status: 502, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

async function readVideo(response, expected) {
  if (expected !== null && expected > maximumVideoBytes) { await discard(response); throw new Error('Video too large'); }
  const reader = response.body?.getReader();
  const chunks = [];
  let size = 0;
  if (reader) {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maximumVideoBytes || (expected !== null && size > expected)) {
          await reader.cancel();
          throw new Error('Video exceeds declared size');
        }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
  }
  if (expected !== null && expected !== size) throw new Error('Incomplete video');
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

async function media(request, assets) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  let response = await assets.fetch(request);
  const requested = request.headers.get('range');
  if (!requested) return headResponse(request, response);
  if (response.status === 206) {
    if (validNativeRange(request, response)) return headResponse(request, response);
    await discard(response);
    const headers = new Headers(request.headers);
    headers.delete('range');
    headers.delete('if-range');
    response = await assets.fetch(new Request(request, { headers }));
    if (response.status === 206) { await discard(response); return unavailable(); }
  }
  // Preconditions belong to the asset server. Never turn 304/412 or a
  // conditional full response into a partial representation by accident.
  if (response.status !== 200 || conditionalHeaders.some(name => request.headers.has(name))
    || !ifRangeMatches(request, response.headers)
    || !['', 'identity'].includes(response.headers.get('content-encoding') || '')) return headResponse(request, response);

  let size = length(response.headers);
  if (size !== null && size > maximumVideoBytes) { await discard(response); return unavailable(); }
  let range = size === null ? null : byteRange(requested, size);
  if (range === null && size !== null) return headResponse(request, response);
  let bytes;
  if (size === null || (request.method === 'GET' && range !== false)) {
    // A HEAD without metadata needs a GET only to determine representation size.
    if (request.method === 'HEAD') {
      await discard(response);
      const headers = new Headers(request.headers);
      headers.delete('range');
      headers.delete('if-range');
      response = await assets.fetch(new Request(request, { method: 'GET', headers }));
      if (response.status !== 200) return headResponse(request, response);
    }
    try { bytes = await readVideo(response, length(response.headers)); } catch { return unavailable(); }
    size = bytes.byteLength;
    range = byteRange(requested, size);
  }
  if (range === null) return new Response(request.method === 'HEAD' ? null : bytes, { status: 200, headers: response.headers });
  const headers = new Headers(response.headers);
  headers.set('Accept-Ranges', 'bytes');
  if (range === false) {
    await discard(response);
    headers.set('Content-Range', `bytes */${size}`);
    headers.set('Content-Length', '0');
    return new Response(null, { status: 416, headers });
  }
  headers.set('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
  headers.set('Content-Length', String(range.end - range.start + 1));
  if (request.method === 'HEAD') await discard(response);
  return new Response(request.method === 'HEAD' ? null : bytes.subarray(range.start, range.end + 1), { status: 206, headers });
}

export function createCloudflareWorker({ fetchImpl = globalThis.fetch, now = Date.now } = {}) {
  return {
    async fetch(request, env = {}) {
      const pathname = new URL(request.url).pathname;
      if (reservedPaths.has(pathname)) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
      if (pathname === '/api' || pathname.startsWith('/api/')) {
        const proxy = createCrmProxy({ getSecret: () => env.AUREON_PROXY_SECRET,
          ...(Object.hasOwn(env, 'AUREON_API_ORIGIN') ? { getUpstreamOrigin: () => env.AUREON_API_ORIGIN } : {}), fetchImpl, now });
        return proxy(request, { ip: request.headers.get('CF-Connecting-IP') });
      }
      if (!env.ASSETS?.fetch) return new Response('Static assets are unavailable.', { status: 503, headers: { 'Cache-Control': 'no-store' } });
      return videos.has(pathname) ? media(request, env.ASSETS) : env.ASSETS.fetch(request);
    }
  };
}

export default createCloudflareWorker();
