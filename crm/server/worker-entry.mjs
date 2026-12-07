import routes from '../../dist/.build/assets.mjs';
import { createWorkerApi } from './worker-api.mjs';
import { D1StoreAdapter } from './worker-db.mjs';
import { createTeamSetup } from './worker-setup.mjs';
import { createMigrationExport } from './migration-export.mjs';

const handlers = new WeakMap();
const migrationExport = createMigrationExport();
function apiFor(env) {
  let handlersForEnvironment = handlers.get(env.DB);
  if (!handlersForEnvironment) {
    const createDb = () => new D1StoreAdapter(env.DB);
    const api = createWorkerApi({ createDb, bucket: env.BUCKET, publicOrigin: env.AUREON_PUBLIC_ORIGIN, timeZone: 'Europe/Kyiv', proxySecret: env.AUREON_PROXY_SECRET });
    const setup = createTeamSetup({ createDb, login: api, token: env.AUREON_TEAM_SETUP_TOKEN, setupEmail: env.AUREON_TEAM_SETUP_EMAIL, expiresAt: env.AUREON_TEAM_SETUP_EXPIRES, publicOrigin: env.AUREON_PUBLIC_ORIGIN, proxySecret: env.AUREON_PROXY_SECRET });
    handlersForEnvironment = { api, setup };
    handlers.set(env.DB, handlersForEnvironment);
  }
  return handlersForEnvironment;
}

function decodeBase64(value) {
  const binary = atob(value);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (env.AUREON_RELOCATED_ORIGIN) {
      let destination;
      try {
        const value = env.AUREON_RELOCATED_ORIGIN;
        const parsed = new URL(value);
        if (parsed.protocol !== 'https:' || parsed.username || parsed.password
          || ![parsed.origin, `${parsed.origin}/`].includes(value)) throw new Error();
        destination = parsed.origin;
      } catch {
        return new Response('The platform address is being updated.', { status: 503, headers: { 'Cache-Control': 'no-store' } });
      }
      if (url.pathname.startsWith('/_aureon_migration/')) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return Response.json({ error: {
        code: 'platform_moved', message: `Open Aureon Platform at ${destination}/crm/ to continue.`
      } }, { status: 503, headers: { 'Cache-Control': 'private, no-store' } });
      if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
      // Concatenate the parsed origin so a path starting // cannot change hosts.
      return new Response(null, { status: 302, headers: {
        Location: `${destination}${url.pathname}${url.search}`, 'Cache-Control': 'no-store'
      } });
    }
    if (url.pathname === '/_aureon_migration/v1' || url.pathname.startsWith('/_aureon_migration/v1/')) {
      return migrationExport(request, env);
    }
    if (url.pathname.startsWith('/api/')) {
      // All API requests can perform session/rate-limit/cleanup writes, even
      // GETs. Freeze the entire API during the final consistent transfer.
      if (env.AUREON_MIGRATION_FREEZE === '1') return Response.json({ error: {
        code: 'maintenance', message: 'Aureon Platform is being migrated. Please try again shortly.'
      } }, { status: 503, headers: { 'Cache-Control': 'private, no-store', 'Retry-After': '60', 'X-Content-Type-Options': 'nosniff' } });
      if (!env.DB || !env.BUCKET) return Response.json({ error: { code: 'storage_unavailable', message: 'Storage is not configured. Please contact the Aureon team.' } }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
      const { api, setup } = apiFor(env);
      return url.pathname === '/api/auth/setup-team' ? setup(request) : api(request);
    }
    if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
    if (url.pathname === '/crm') return Response.redirect(`${url.origin}/crm/`, 302);
    const pathname = url.pathname !== '/' && url.pathname.endsWith('/') && !url.pathname.startsWith('/crm/') ? url.pathname.slice(0, -1) : url.pathname;
    const asset = routes[pathname] || routes[`${pathname}.html`];
    if (!asset) return new Response('Not found', { status: 404 });
    const isCrm = pathname.startsWith('/crm/');
    const headers = new Headers({ 'Content-Type': asset.type, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': isCrm ? 'no-referrer' : 'strict-origin-when-cross-origin' });
    headers.set('Cache-Control', asset.type.startsWith('text/html') ? 'no-store' : pathname.startsWith('/crm/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=86400');
    if (isCrm) {
      headers.set('X-Frame-Options', 'DENY');
      headers.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
    }
    return new Response(request.method === 'HEAD' ? null : asset.encoding === 'base64' ? decodeBase64(asset.body) : asset.body, { status: 200, headers });
  }
};
