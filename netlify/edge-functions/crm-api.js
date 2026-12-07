const defaultUpstreamOrigin = 'https://aureon-android.nemofresh.chatgpt.site';
const timeoutMs = 26_000;
const encoder = new TextEncoder();
const hopHeaders = ['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'host', 'content-length'];
const clientIpHeaders = new Set(['forwarded', 'x-real-ip', 'cf-connecting-ip', 'true-client-ip', 'x-client-ip', 'client-ip', 'x-bb-ip', 'x-nf-client-connection-ip', 'fastly-client-ip']);

function cleanHeaders(original, request = false) {
  const headers = new Headers(original);
  for (const name of (headers.get('connection') || '').split(',')) {
    if (/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name.trim())) headers.delete(name.trim());
  }
  for (const name of hopHeaders) headers.delete(name);
  if (request) {
    for (const name of [...headers.keys()]) {
      if (name.startsWith('x-aureon-proxy-') || name.startsWith('x-forwarded-') || clientIpHeaders.has(name)) headers.delete(name);
    }
    headers.set('accept-encoding', 'identity');
  }
  return headers;
}

function noStore(headers = new Headers()) {
  headers.set('Cache-Control', 'private, no-store');
  headers.set('CDN-Cache-Control', 'no-store');
  headers.set('Netlify-CDN-Cache-Control', 'no-store');
  return headers;
}

function failure(status, code, message) {
  return new Response(JSON.stringify({error: {code, message}}), {
    status, headers: noStore(new Headers({'Content-Type': 'application/json; charset=utf-8'})),
  });
}

// A single pull at a time preserves streaming and backpressure without buffering files.
function streamResponse(body, signal, cleanup) {
  const reader = body.getReader();
  let finished = false;
  let abort;
  const finish = () => {
    if (finished) return;
    finished = true;
    signal.removeEventListener('abort', abort);
    cleanup();
  };
  return new ReadableStream({
    start(controller) {
      abort = () => {
        if (finished) return;
        const reason = signal.reason || new DOMException('The request was aborted.', 'AbortError');
        finish();
        reader.cancel(reason).catch(() => {});
        controller.error(reason);
      };
      signal.addEventListener('abort', abort, {once: true});
      if (signal.aborted) abort();
    },
    async pull(controller) {
      if (finished) return;
      try {
        const chunk = await reader.read();
        if (finished) return;
        if (chunk.done) { finish(); controller.close(); }
        else controller.enqueue(chunk.value);
      } catch (error) {
        if (!finished) { finish(); controller.error(error); }
      }
    },
    cancel(reason) { finish(); return reader.cancel(reason); },
  });
}

export function createCrmProxy({
  getSecret = () => globalThis.Netlify?.env?.get('AUREON_PROXY_SECRET'),
  getUpstreamOrigin = () => defaultUpstreamOrigin,
  fetchImpl = globalThis.fetch,
  now = Date.now,
} = {}) {
  return async function crmProxy(request, context) {
    const url = new URL(request.url);
    if (url.pathname !== '/api' && !url.pathname.startsWith('/api/')) return failure(404, 'not_found', 'Not found.');
    if (request.signal.aborted) return failure(499, 'request_aborted', 'The request was cancelled.');
    let secret;
    let upstreamOrigin;
    try {
      secret = await getSecret();
      // Only deployment configuration selects the upstream. Browser headers,
      // parameters and redirect responses can never change its destination.
      const supplied = await getUpstreamOrigin();
      const configured = new URL(supplied);
      if (configured.protocol !== 'https:' || configured.username || configured.password
        || ![configured.origin, `${configured.origin}/`].includes(supplied)) throw new Error('Invalid upstream origin');
      upstreamOrigin = configured.origin;
    } catch { /* Fail closed without disclosing configuration. */ }
    const ip = context?.ip;
    if (!upstreamOrigin || typeof secret !== 'string' || secret.length < 32 || typeof ip !== 'string' || ip.length < 3 || ip.length > 64 || !/^[0-9a-f:.]+$/i.test(ip)) {
      return failure(503, 'proxy_unavailable', 'The CRM service is temporarily unavailable. Please try again.');
    }

    const controller = new AbortController();
    let timedOut = false;
    const cancel = () => controller.abort(request.signal.reason);
    request.signal.addEventListener('abort', cancel, {once: true});
    if (request.signal.aborted) cancel();
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort(new DOMException('The upstream request timed out.', 'TimeoutError'));
    }, timeoutMs);
    timeout.unref?.();
    const cleanup = () => { clearTimeout(timeout); request.signal.removeEventListener('abort', cancel); };
    try {
      const timestamp = String(Math.trunc(now()));
      const message = `${timestamp}\n${ip}\n${request.method}\n${url.pathname}${url.search}`;
      const key = await crypto.subtle.importKey('raw', encoder.encode(secret), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
      const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
      const headers = cleanHeaders(request.headers, true);
      headers.set('x-aureon-proxy-ip', ip);
      headers.set('x-aureon-proxy-time', timestamp);
      headers.set('x-aureon-proxy-signature', [...new Uint8Array(signature)].map(byte => byte.toString(16).padStart(2, '0')).join(''));
      const body = request.method === 'GET' || request.method === 'HEAD' ? null : request.body;
      const response = await fetchImpl(`${upstreamOrigin}${url.pathname}${url.search}`, {
        method: request.method, headers, signal: controller.signal, redirect: 'manual',
        ...(body ? {body, duplex: 'half'} : {}),
      });
      const responseHeaders = noStore(cleanHeaders(response.headers));
      // A HEAD response has no body to reframe or decompress. Preserve the
      // representation length for authenticated file metadata and downloads.
      const headLength = response.headers.get('content-length');
      if (request.method === 'HEAD' && /^\d{1,20}$/.test(headLength || '')) responseHeaders.set('content-length', headLength);
      if (!response.body) { cleanup(); return new Response(null, {status: response.status, statusText: response.statusText, headers: responseHeaders}); }
      return new Response(streamResponse(response.body, controller.signal, cleanup), {
        status: response.status, statusText: response.statusText, headers: responseHeaders,
      });
    } catch {
      cleanup();
      if (timedOut) return failure(504, 'proxy_timeout', 'The CRM service took too long to respond. Please try again.');
      if (request.signal.aborted) return failure(499, 'request_aborted', 'The request was cancelled.');
      return failure(502, 'proxy_error', 'Could not reach the CRM service. Please try again.');
    }
  };
}

export default createCrmProxy();
export const config = {path: '/api/*'};
