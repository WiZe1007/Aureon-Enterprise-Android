import { createWorkerApi } from '../crm/server/worker-api.mjs';
import { D1StoreAdapter } from '../crm/server/worker-db.mjs';
import { verifiedProxyIp } from '../crm/server/worker-proxy.mjs';

// This is an API-only origin. Browser requests reach it through the trusted
// Pages proxy; the proxy signature supplements the existing session, Origin and
// CSRF checks rather than replacing them. Existing team accounts are imported,
// so this deployment intentionally does not expose the bootstrap setup route.
function configuredOrigins(value) {
  if (typeof value !== 'string' || !value || value.length > 4096) return null;
  const values = value.split(',').map(item => item.trim());
  if (!values.length || values.length > 20) return null;
  const origins = [];
  for (const item of values) {
    let url;
    try { url = new URL(item); } catch { return null; }
    if (url.protocol !== 'https:' || url.username || url.password || url.hostname.includes('*')
      || ![url.origin, `${url.origin}/`].includes(item)) return null;
    origins.push(url.origin);
  }
  return [...new Set(origins)];
}

function reply(status, value, additionalHeaders = {}) {
  return Response.json(value, { status, headers: {
    'Cache-Control': 'private, no-store', 'CDN-Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    ...additionalHeaders
  } });
}

function failure(status, code, message, additionalHeaders) {
  return reply(status, { error: { code, message } }, additionalHeaders);
}

export function createCloudflareApiWorker({ now = Date.now } = {}) {
  const handlers = new WeakMap();
  return {
    async fetch(request, env = {}) {
      const url = new URL(request.url);
      if (!url.pathname.startsWith('/api/') || url.pathname === '/api/auth/setup-team') {
        return failure(404, 'not_found', 'The requested record was not found.');
      }
      const origins = configuredOrigins(env.AUREON_PUBLIC_ORIGIN);
      const secret = env.AUREON_PROXY_SECRET;
      if (!origins || typeof secret !== 'string' || secret.trim().length < 32
        || typeof env.DB?.prepare !== 'function' || typeof env.DB?.batch !== 'function'
        || typeof env.BUCKET?.get !== 'function' || typeof env.BUCKET?.put !== 'function'
        || typeof env.BUCKET?.delete !== 'function') {
        return failure(503, 'service_unavailable', 'The CRM service is temporarily unavailable. Please try again.');
      }
      if (!verifiedProxyIp(request, secret, now())) {
        return failure(403, 'proxy_required', 'This request must use the Aureon Platform gateway.');
      }
      const origin = request.headers.get('origin');
      if (request.headers.get('sec-fetch-site') === 'cross-site' || (origin !== null && !origins.includes(origin))) {
        return failure(403, 'origin_rejected', 'This request origin is not allowed.');
      }
      if (env.AUREON_MAINTENANCE === '1') {
        return failure(503, 'maintenance', 'Aureon Platform is being updated. Please try again shortly.', { 'Retry-After': '60' });
      }
      if (url.pathname === '/api/health') {
        if (!['GET', 'HEAD'].includes(request.method)) {
          return failure(405, 'method_not_allowed', 'Use GET or HEAD.', { Allow: 'GET, HEAD' });
        }
        try {
          const db = env.DB.withSession ? env.DB.withSession('first-primary') : env.DB;
          const result = await db.prepare('SELECT 1 AS ok').first();
          if (result?.ok !== 1) throw new Error('Database readiness check failed');
          const response = reply(200, { ok: true });
          return request.method === 'HEAD' ? new Response(null, { status: response.status, headers: response.headers }) : response;
        } catch {
          return failure(503, 'service_unavailable', 'The CRM service is temporarily unavailable. Please try again.');
        }
      }
      let record = handlers.get(env.DB);
      if (!record || record.bucket !== env.BUCKET || record.secret !== secret || record.origin !== origins.join(',')) {
        record = { bucket: env.BUCKET, secret, origin: origins.join(','),
          handle: createWorkerApi({ createDb: () => new D1StoreAdapter(env.DB), bucket: env.BUCKET,
            publicOrigin: origins.join(','), timeZone: 'Europe/Kyiv', proxySecret: secret }) };
        handlers.set(env.DB, record);
      }
      return record.handle(request);
    }
  };
}

export default createCloudflareApiWorker();
