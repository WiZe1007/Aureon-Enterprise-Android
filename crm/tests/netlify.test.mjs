import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorkerApi } from '../server/worker-api.mjs';
import { createTeamSetup } from '../server/worker-setup.mjs';

const backend = 'https://aureon-android.nemofresh.chatgpt.site';
const frontend = 'https://aureon-partnership.netlify.app';
const allowedOrigins = `${backend}, ${frontend}`;

// These tests model the HTTP boundary after Netlify rewrites /api/* to Sites.
// They deliberately keep the upstream Request URL and browser Origin different.
// They do not claim to emulate Netlify's deployed cookie/header forwarding.
function anonymousStore() {
  const sessions = new Map();
  return {
    rateLimit: async () => {},
    transaction: async callback => callback(),
    prepare(sql) {
      return {
        async get(...args) {
          if (sql.startsWith('SELECT s.*, u.role FROM sessions')) return sessions.get(args[0]);
          return undefined;
        },
        async all() { return []; },
        async run(...args) {
          if (sql.startsWith('INSERT INTO sessions VALUES')) sessions.set(args[0], {
            cookie_hash: args[0], csrf_token: args[1], user_id: args[2], expires_at: args[3], created_at: args[4]
          });
          if (sql.startsWith('DELETE FROM sessions WHERE cookie_hash =')) sessions.delete(args[0]);
          return { changes: 1 };
        }
      };
    }
  };
}

function upstream(path, { method = 'GET', origin = frontend, cookie, body, headers = {} } = {}) {
  return new Request(`${backend}/api${path}`, {
    method,
    headers: { Origin: origin, 'Sec-Fetch-Site': 'same-origin',
      ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
}

test('proxied anonymous sessions set a host-only secure cookie and accept it at the upstream URL', async () => {
  const db = anonymousStore();
  const handle = createWorkerApi({ createDb: () => db, publicOrigin: allowedOrigins });
  const first = await handle(upstream('/auth/session'));
  assert.equal(first.status, 200);
  const cookie = first.headers.get('set-cookie');
  assert.match(cookie, /^aureon_crm_session=[\w-]{43};/);
  assert.match(cookie, /; HttpOnly;/);
  assert.match(cookie, /; SameSite=Lax;/);
  assert.match(cookie, /; Path=\//);
  assert.match(cookie, /; Secure(?:;|$)/);
  assert.doesNotMatch(cookie, /(?:^|;)\s*Domain=/i);
  assert.equal(first.headers.get('cache-control'), 'no-store');
  assert.equal(first.headers.get('location'), null);
  const firstData = await first.json();
  const second = await handle(upstream('/auth/session', { cookie: cookie.split(';')[0] }));
  const secondData = await second.json();
  assert.equal(second.status, 200);
  assert.equal(second.headers.get('set-cookie'), null);
  assert.equal(secondData.csrfToken, firstData.csrfToken);
});

test('proxy Origin allowlist accepts both exact origins while rejecting suffixes and cross-site requests', async () => {
  const handle = createWorkerApi({ createDb: anonymousStore, publicOrigin: allowedOrigins });
  for (const origin of [backend, frontend]) {
    const response = await handle(upstream('/profile', { method: 'PATCH', origin, body: { name: 'Allowed origin' } }));
    assert.equal(response.status, 401);
    assert.equal((await response.json()).error.code, 'auth_required');
  }
  for (const origin of [`${frontend}.evil.test`, 'https://evil.test', 'null']) {
    const response = await handle(upstream('/profile', { method: 'PATCH', origin, body: {} }));
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, 'origin_rejected');
  }
  const crossSite = await handle(upstream('/profile', { method: 'PATCH', body: {}, headers: { 'Sec-Fetch-Site': 'cross-site' } }));
  assert.equal(crossSite.status, 403);
  assert.equal((await crossSite.json()).error.code, 'origin_rejected');
});

test('team setup accepts an allowlisted frontend origin without accepting a different setup token', async () => {
  const setup = createTeamSetup({ createDb: anonymousStore, login: () => { throw new Error('Invalid token must never reach login'); },
    token: 'real-private-invitation', setupEmail: 'owner@example.test', expiresAt: '2099-01-01T00:00:00Z', publicOrigin: allowedOrigins });
  for (const origin of [backend, frontend]) {
    const response = await setup(upstream('/auth/setup-team', { method: 'POST', origin, body: { token: 'different-token' } }));
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, 'setup_unavailable');
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  const response = await setup(upstream('/auth/setup-team', { method: 'POST', origin: `${frontend}.evil.test`, body: { token: 'real-private-invitation' } }));
  assert.equal((await response.json()).error.code, 'origin_rejected');
});

const { readFile, readdir } = await import('node:fs/promises');
const { existsSync } = await import('node:fs');
const repository = new URL('../../', import.meta.url);

function redirectRules(source) {
  return source.split('[[redirects]]').slice(1).map(section => {
    const block = section.split(/^\s*\[\[/m)[0];
    const fields = {};
    for (const line of block.split('\n')) {
      const match = line.match(/^\s*(from|to|status|force)\s*=\s*("[^"\n]*"|true|false|\d+)\s*(?:#.*)?$/);
      if (match) fields[match[1]] = JSON.parse(match[2]);
    }
    return { ...fields, source: block };
  });
}

test('Netlify registers one signed edge API path and never falls back to an unsigned rewrite', async () => {
  const config = await readFile(new URL('netlify.toml', repository), 'utf8');
  const rules = redirectRules(config);
  const fallbackIndex = rules.findIndex(rule => rule.from === '/crm/*');
  assert.notEqual(fallbackIndex, -1);
  assert.ok(!rules.some(rule => rule.from === '/api/*' || rule.from === '/*'), 'The API must not fall through to an unsigned rewrite or main-site HTML');
  const { config: edgeConfig } = await import('../../netlify/edge-functions/crm-api.js');
  assert.equal(edgeConfig.path, '/api/*');
  assert.doesNotMatch(config, /^\s*\[\[edge_functions\]\]/m, 'Register the edge path once, through inline config');
  assert.equal(rules[fallbackIndex].to, '/crm/index.html');
  assert.equal(rules[fallbackIndex].status, 200);
  assert.notEqual(rules[fallbackIndex].force, true);
  assert.ok(!rules.some(rule => rule.from?.replace(/\/+$/, '') === '/crm' && rule.to?.replace(/\/+$/, '') === '/crm'), 'Trailing-slash-only redirects loop under Netlify path normalization');
  for (const from of ['/crm/assets/*', '/crm/theme-init.js']) {
    const index = rules.findIndex(rule => rule.from === from);
    assert.ok(index >= 0 && index < fallbackIndex, `${from} must reject missing assets before the SPA fallback`);
    assert.equal(rules[index].status, 404);
    assert.notEqual(rules[index].force, true, 'Existing assets must shadow the missing-asset guard');
  }
});

const publishDirectory = new URL('.netlify-publish/', repository);
test('Netlify artifact keeps CRM assets and theme initialization scoped to /crm', {
  skip: !existsSync(new URL('crm/index.html', publishDirectory)) && 'Build with npm run build:netlify to validate the generated artifact'
}, async () => {
  const html = await readFile(new URL('crm/index.html', publishDirectory), 'utf8');
  const assetReferences = [...html.matchAll(/(?:src|href)="(\/[^"\s]+\.(?:js|css)(?:\?[^"\s]*)?)"/g)].map(match => match[1]);
  assert.ok(assetReferences.some(path => path.startsWith('/crm/assets/')));
  assert.ok(assetReferences.some(path => path.split('?')[0] === '/crm/theme-init.js'));
  for (const path of assetReferences) {
    assert.ok(path.startsWith('/crm/'), `The CRM asset ${path} would load the main site's runtime`);
    assert.ok(existsSync(new URL(path.split('?')[0].slice(1), publishDirectory)), `Missing published asset ${path}`);
  }
  assert.ok(existsSync(new URL('404.html', publishDirectory)));
  const published = [];
  async function walk(directory, prefix = '') {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = `${prefix}${entry.name}`;
      if (entry.isDirectory()) await walk(new URL(`${entry.name}/`, directory), `${path}/`);
      else published.push(path);
    }
  }
  await walk(publishDirectory);
  assert.ok(published.length > 10);
  assert.ok(!published.some(path => /(?:^|\/)(?:server|data|node_modules|drizzle|\.env)(?:\/|$)|\.(?:sqlite(?:-wal|-shm)?|db|sql|map)$/i.test(path)));
});

const { createHmac } = await import('node:crypto');
const { verifiedProxyIp } = await import('../server/worker-proxy.mjs');
const proxySecret = 'local-proxy-test-secret-at-least-32-characters';
const currentTime = Date.UTC(2026, 11, 2, 12, 0, 0);

function signedProxyRequest({ url = `${backend}/api/profile?source=crm&view=details`, method = 'PATCH', ip = '203.0.113.45',
  timestamp = String(currentTime), secret = proxySecret, signature } = {}) {
  const target = new URL(url);
  const message = `${timestamp}\n${ip}\n${method}\n${target.pathname}${target.search}`;
  return new Request(target, { method, headers: {
    'X-Aureon-Proxy-IP': ip, 'X-Aureon-Proxy-Time': timestamp,
    'X-Aureon-Proxy-Signature': signature ?? createHmac('sha256', secret).update(message).digest('hex')
  } });
}

test('signed proxy identity authenticates the IP, method, path and query within the clock window', () => {
  assert.equal(verifiedProxyIp(signedProxyRequest(), proxySecret, currentTime), '203.0.113.45');
  assert.equal(verifiedProxyIp(signedProxyRequest({ ip: '2001:db8::45' }), proxySecret, currentTime), '2001:db8::45');
  assert.equal(verifiedProxyIp(signedProxyRequest({ timestamp: String(currentTime - 60000) }), proxySecret, currentTime), '203.0.113.45');
  assert.equal(verifiedProxyIp(signedProxyRequest({ timestamp: String(currentTime + 60000) }), proxySecret, currentTime), '203.0.113.45');
  const original = signedProxyRequest();
  for (const [name, value] of [
    ['X-Aureon-Proxy-IP', '203.0.113.46'],
    ['X-Aureon-Proxy-Time', String(currentTime - 1)],
    ['X-Aureon-Proxy-Signature', '0'.repeat(64)]
  ]) {
    const headers = new Headers(original.headers); headers.set(name, value);
    assert.equal(verifiedProxyIp(new Request(original.url, { method: original.method, headers }), proxySecret, currentTime), null, name);
  }
  for (const [url, method] of [
    [original.url, 'POST'],
    [`${backend}/api/payments?source=crm&view=details`, original.method],
    [`${backend}/api/profile?view=details&source=crm`, original.method]
  ]) assert.equal(verifiedProxyIp(new Request(url, { method, headers: original.headers }), proxySecret, currentTime), null);
});

test('signed proxy identity rejects expired, malformed, missing and wrong-secret signatures', () => {
  for (const timestamp of [String(currentTime - 60001), String(currentTime + 60001), `${currentTime}.5`, 'NaN', '-1']) {
    assert.equal(verifiedProxyIp(signedProxyRequest({ timestamp }), proxySecret, currentTime), null, timestamp);
  }
  for (const secret of [undefined, '', 'too-short', `${proxySecret}-wrong`]) {
    assert.equal(verifiedProxyIp(signedProxyRequest(), secret, currentTime), null);
  }
  for (const name of ['X-Aureon-Proxy-IP', 'X-Aureon-Proxy-Time', 'X-Aureon-Proxy-Signature']) {
    const original = signedProxyRequest(); const headers = new Headers(original.headers); headers.delete(name);
    assert.equal(verifiedProxyIp(new Request(original.url, { method: original.method, headers }), proxySecret, currentTime), null, name);
  }
  assert.equal(verifiedProxyIp(signedProxyRequest({ signature: 'not-hex' }), proxySecret, currentTime), null);
});

test('Netlify edge forwards same-origin auth headers and JSON while replacing spoofed proxy identity', async () => {
  const { createCrmProxy } = await import('../../netlify/edge-functions/crm-api.js');
  let forwarded;
  const upstreamHeaders = new Headers({ 'Content-Type': 'application/json', 'X-Upstream-Test': 'preserved' });
  upstreamHeaders.append('Set-Cookie', 'aureon_crm_session=first; Path=/; HttpOnly; Secure; SameSite=Lax');
  upstreamHeaders.append('Set-Cookie', 'other_preference=second; Path=/; Secure; SameSite=Lax');
  const proxy = createCrmProxy({
    getSecret: async () => proxySecret, now: () => currentTime,
    fetchImpl: async (input, init) => {
      forwarded = input instanceof Request ? input : new Request(input, { ...init, duplex: 'half' });
      assert.deepEqual(JSON.parse(await forwarded.clone().text()), { name: 'Updated through Netlify', note: 'Keep body unchanged' });
      return new Response(JSON.stringify({ ok: true }), { status: 201, headers: upstreamHeaders });
    }
  });
  const request = new Request(`${frontend}/api/profile?tag=one&tag=two&next=%2Fcrm%2F`, {
    method: 'PATCH', headers: {
      Origin: frontend, Cookie: 'aureon_crm_session=browser-session; preference=keep',
      'Content-Type': 'application/json', 'X-CSRF-Token': 'browser-csrf', 'Sec-Fetch-Site': 'same-origin',
      'X-Aureon-Proxy-IP': '192.0.2.250', 'X-Aureon-Proxy-Time': '1',
      'X-Aureon-Proxy-Signature': 'f'.repeat(64), 'X-Aureon-Proxy-Untrusted': 'remove-me'
    }, body: JSON.stringify({ name: 'Updated through Netlify', note: 'Keep body unchanged' })
  });
  const response = await proxy(request, { ip: '203.0.113.77' });
  assert.equal(forwarded.url, `${backend}/api/profile?tag=one&tag=two&next=%2Fcrm%2F`);
  assert.equal(forwarded.method, 'PATCH');
  assert.equal(forwarded.redirect, 'manual');
  for (const name of ['Origin', 'Cookie', 'X-CSRF-Token', 'Sec-Fetch-Site', 'Content-Type']) {
    assert.equal(forwarded.headers.get(name), request.headers.get(name), name);
  }
  assert.equal(forwarded.headers.get('X-Aureon-Proxy-Untrusted'), null);
  assert.equal(verifiedProxyIp(forwarded, proxySecret, currentTime), '203.0.113.77');
  assert.equal(response.status, 201);
  assert.match(response.headers.get('cache-control'), /(?:^|,)\s*no-store(?:,|$)/);
  assert.equal(response.headers.get('x-upstream-test'), 'preserved');
  assert.deepEqual(response.headers.getSetCookie(), upstreamHeaders.getSetCookie());
  assert.deepEqual(await response.json(), { ok: true });
});

test('Netlify edge fails closed without credentials or visitor identity and refreshes its secret per request', async () => {
  const { createCrmProxy } = await import('../../netlify/edge-functions/crm-api.js');
  let calls = 0;
  let secret = proxySecret;
  const proxy = createCrmProxy({ getSecret: () => secret, now: () => currentTime,
    fetchImpl: async () => { calls += 1; return Response.json({ ok: true }); } });
  const request = () => new Request(`${frontend}/api/auth/session`);
  let response = await proxy(request(), { ip: '203.0.113.5' });
  assert.equal(response.status, 200); await response.arrayBuffer();
  assert.equal(calls, 1);
  secret = '';
  response = await proxy(request(), { ip: '203.0.113.5' });
  assert.equal(response.status, 503); await response.arrayBuffer();
  assert.equal(calls, 1);
  secret = 'too-short';
  response = await proxy(request(), { ip: '203.0.113.5' });
  assert.equal(response.status, 503); await response.arrayBuffer();
  assert.equal(calls, 1);
  secret = proxySecret;
  response = await proxy(request(), { ip: 'f'.repeat(65) });
  assert.equal(response.status, 503); await response.arrayBuffer();
  assert.equal(calls, 1);
  response = await proxy(request(), {});
  assert.equal(response.status, 503); await response.arrayBuffer();
  assert.equal(calls, 1);
});

test('Netlify edge preserves upstream errors and redirects without following another host', async () => {
  const { createCrmProxy } = await import('../../netlify/edge-functions/crm-api.js');
  for (const status of [401, 403, 409, 429, 302]) {
    let calls = 0;
    const headers = new Headers({ 'Content-Type': 'application/json', 'Retry-After': '60' });
    if (status === 302) headers.set('Location', 'https://another-host.example/auth');
    const proxy = createCrmProxy({ getSecret: () => proxySecret, now: () => currentTime,
      fetchImpl: async (input, init) => {
        calls += 1;
        const forwarded = input instanceof Request ? input : new Request(input, init);
        assert.equal(forwarded.redirect, 'manual');
        return new Response(JSON.stringify({ error: { code: 'upstream_status' } }), { status, headers });
      } });
    const response = await proxy(new Request(`${frontend}/api/dashboard`), { ip: '203.0.113.5' });
    assert.equal(response.status, status);
    assert.equal(response.headers.get('retry-after'), '60');
    if (status === 302) assert.equal(response.headers.get('location'), 'https://another-host.example/auth');
    assert.equal(calls, 1);
    assert.deepEqual(await response.json(), { error: { code: 'upstream_status' } });
  }
});

test('Netlify edge reports network failures and caller cancellation without exposing upstream details', async () => {
  const { createCrmProxy } = await import('../../netlify/edge-functions/crm-api.js');
  const unavailable = createCrmProxy({ getSecret: () => proxySecret,
    fetchImpl: async () => { throw new Error('Private upstream diagnostics must not reach the client'); } });
  const response = await unavailable(new Request(`${frontend}/api/auth/session`), { ip: '203.0.113.5' });
  assert.equal(response.status, 502);
  assert.equal((await response.json()).error.code, 'proxy_error');
  const controller = new AbortController();
  let markStarted;
  const started = new Promise(resolve => { markStarted = resolve; });
  let sentSignal;
  const proxy = createCrmProxy({ getSecret: () => proxySecret,
    fetchImpl: async (_input, init) => {
      sentSignal = init.signal;
      markStarted();
      return new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true }));
    } });
  const pending = proxy(new Request(`${frontend}/api/dashboard`, { signal: controller.signal }), { ip: '203.0.113.5' });
  await started;
  controller.abort(new DOMException('Client disconnected', 'AbortError'));
  const cancelled = await pending;
  assert.equal(sentSignal.aborted, true);
  assert.equal(cancelled.status, 499);
  assert.equal((await cancelled.json()).error.code, 'request_aborted');
});

test('Netlify edge enforces its upstream deadline without waiting 26 real seconds', async t => {
  const { createCrmProxy } = await import('../../netlify/edge-functions/crm-api.js');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let markStarted;
  const started = new Promise(resolve => { markStarted = resolve; });
  const proxy = createCrmProxy({ getSecret: () => proxySecret,
    fetchImpl: async (_input, init) => {
      markStarted();
      return new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true }));
    } });
  const pending = proxy(new Request(`${frontend}/api/dashboard`), { ip: '203.0.113.5' });
  await started;
  t.mock.timers.tick(26_001);
  const response = await pending;
  assert.equal(response.status, 504);
  assert.equal((await response.json()).error.code, 'proxy_timeout');
});

test('Netlify edge keeps cancellation connected while streaming a private download', async () => {
  const { createCrmProxy } = await import('../../netlify/edge-functions/crm-api.js');
  const controller = new AbortController();
  let upstreamCancelled = false;
  const proxy = createCrmProxy({ getSecret: () => proxySecret,
    fetchImpl: async () => new Response(new ReadableStream({
      start(stream) { stream.enqueue(new Uint8Array([1, 2, 3])); },
      cancel() { upstreamCancelled = true; }
    }), { headers: { 'Content-Type': 'application/pdf' } }) });
  const response = await proxy(new Request(`${frontend}/api/attachments/private/download`, { signal: controller.signal }), { ip: '203.0.113.5' });
  const reader = response.body.getReader();
  assert.deepEqual((await reader.read()).value, new Uint8Array([1, 2, 3]));
  controller.abort(new DOMException('Client disconnected', 'AbortError'));
  await assert.rejects(reader.read(), { name: 'AbortError' });
  assert.equal(upstreamCancelled, true);
});
