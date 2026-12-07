import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker, { createCloudflareWorker } from '../../cloudflare/worker.mjs';

const origin = 'https://aureon.example';
const secret = 'cloudflare-test-secret-which-is-not-a-real-credential';
const stamp = 1796550000000;
const videoPath = '/hero-android-motion.mp4';
const contents = '0123456789';
const mediaRequest = (range, options = {}) => new Request(`${origin}${options.path || videoPath}`, {
  method: options.method || 'GET', headers: { ...(range ? { Range: range } : {}), ...options.headers }
});
function assets(overrides = {}) {
  const calls = [];
  return { calls, async fetch(request) {
    calls.push(request);
    return new Response(request.method === 'HEAD' ? null : contents, {
      headers: { 'Content-Type': 'video/mp4', 'Content-Length': '10', ETag: '"v1"',
        'Last-Modified': 'Sun, 06 Dec 2026 12:00:00 GMT', ...overrides }
    });
  } };
}

test('Cloudflare adapter signs the trusted edge IP while preserving the browser auth boundary', async () => {
  let observed;
  const instance = createCloudflareWorker({ now: () => stamp, fetchImpl: async (url, init) => {
    observed = { url, init, body: await new Response(init.body).text() };
    const headers = new Headers({ 'Content-Type': 'application/json' });
    headers.append('Set-Cookie', 'aureon_crm_session=test; HttpOnly; Secure; SameSite=Lax; Path=/');
    headers.append('Set-Cookie', 'second=test; HttpOnly; Secure; Path=/');
    return new Response('{"ok":true}', { headers });
  } });
  const request = new Request(`${origin}/api/profile?source=platform`, { method: 'PATCH',
    headers: { 'CF-Connecting-IP': '203.0.113.23', Origin: origin, Cookie: 'aureon_crm_session=existing',
      'X-CSRF-Token': 'csrf-test', 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json',
      'X-Aureon-Proxy-IP': '198.51.100.99', 'X-Aureon-Proxy-Signature': 'forged', 'X-Forwarded-For': 'forged' },
    body: '{"name":"Partner"}' });
  const response = await instance.fetch(request, { AUREON_PROXY_SECRET: secret,
    AUREON_API_ORIGIN: 'https://aureon-android.nemofresh.chatgpt.site' });
  assert.equal(await response.text(), '{"ok":true}');
  assert.equal(observed.url, 'https://aureon-android.nemofresh.chatgpt.site/api/profile?source=platform');
  assert.equal(observed.body, '{"name":"Partner"}');
  for (const [name, value] of Object.entries({ origin, cookie: 'aureon_crm_session=existing',
    'x-csrf-token': 'csrf-test', 'sec-fetch-site': 'same-origin' })) assert.equal(observed.init.headers.get(name), value);
  assert.equal(observed.init.headers.get('x-aureon-proxy-ip'), '203.0.113.23');
  assert.equal(observed.init.headers.get('cf-connecting-ip'), null);
  assert.equal(observed.init.headers.get('x-forwarded-for'), null);
  assert.equal(observed.init.headers.get('x-aureon-proxy-signature'), createHmac('sha256', secret)
    .update(`${stamp}\n203.0.113.23\nPATCH\n/api/profile?source=platform`).digest('hex'));
  assert.equal(observed.init.redirect, 'manual');
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.deepEqual(response.headers.getSetCookie(), [
    'aureon_crm_session=test; HttpOnly; Secure; SameSite=Lax; Path=/', 'second=test; HttpOnly; Secure; Path=/'
  ]);
});

test('API routes fail closed without a valid server secret or trusted edge IP', async () => {
  let forwarded = 0;
  const instance = createCloudflareWorker({ fetchImpl: async () => { forwarded++; return new Response(); } });
  for (const [key, ip] of [[undefined, '203.0.113.23'], ['short', '203.0.113.23'], [secret, null]]) {
    const response = await instance.fetch(new Request(`${origin}/api/auth/session`, {
      headers: { ...(ip ? { 'CF-Connecting-IP': ip } : {}), 'X-Aureon-Proxy-IP': '198.51.100.1' }
    }), { AUREON_PROXY_SECRET: key });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, 'proxy_unavailable');
  }
  const bare = await instance.fetch(new Request(`${origin}/api`));
  assert.equal(bare.status, 503);
  assert.equal(forwarded, 0);
});

test('an owner-configured API origin replaces Sites without accepting a browser-selected destination', async () => {
  const calls = [];
  const instance = createCloudflareWorker({ now: () => stamp, fetchImpl: async (url, init) => {
    calls.push({ url, headers: init.headers });
    return Response.json({ ok: true });
  } });
  const response = await instance.fetch(new Request(`${origin}/api/auth/session?upstream=https://attacker.example`, {
    headers: { 'CF-Connecting-IP': '203.0.113.23', 'X-Upstream-Origin': 'https://attacker.example', Origin: origin }
  }), { AUREON_PROXY_SECRET: secret, AUREON_API_ORIGIN: 'https://aureon-api.example/' });
  assert.equal(response.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://aureon-api.example/api/auth/session?upstream=https://attacker.example');
  assert.equal(calls[0].headers.get('origin'), origin);
  assert.match(calls[0].headers.get('x-aureon-proxy-signature'), /^[a-f0-9]{64}$/);
});

test('invalid configured API origins fail closed before forwarding credentials', async () => {
  let calls = 0;
  const instance = createCloudflareWorker({ fetchImpl: async () => { calls++; return new Response(); } });
  for (const apiOrigin of [undefined, '', 'http://aureon.example', 'https://user:password@aureon.example',
    'https://aureon.example/api', 'https://aureon.example?target=elsewhere', 'https://aureon.example#other']) {
    const response = await instance.fetch(new Request(`${origin}/api/auth/session`, {
      headers: { 'CF-Connecting-IP': '203.0.113.23', Cookie: 'aureon_crm_session=private' }
    }), { AUREON_PROXY_SECRET: secret, AUREON_API_ORIGIN: apiOrigin });
    assert.equal(response.status, 503, apiOrigin);
  }
  assert.equal(calls, 0);
});

test('authenticated file HEAD keeps upstream representation length through the gateway', async () => {
  const instance = createCloudflareWorker({ fetchImpl: async () => new Response(null, {
    headers: { 'Content-Type': 'application/pdf', 'Content-Length': '138', 'Content-Disposition': 'attachment; filename="file.pdf"' }
  }) });
  const response = await instance.fetch(new Request(`${origin}/api/attachments/test/download`, {
    method: 'HEAD', headers: { 'CF-Connecting-IP': '203.0.113.23', Cookie: 'aureon_crm_session=test' }
  }), { AUREON_PROXY_SECRET: secret, AUREON_API_ORIGIN: 'https://aureon-api.example' });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-length'), '138');
  assert.equal(response.headers.get('content-type'), 'application/pdf');
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.equal(await response.text(), '');
});

test('fixed, open-ended, suffix and oversized-end single ranges yield exact bytes', async () => {
  for (const [range, expected, contentRange] of [
    ['bytes=2-5', '2345', 'bytes 2-5/10'], ['bytes=7-', '789', 'bytes 7-9/10'],
    ['bytes=-3', '789', 'bytes 7-9/10'], ['bytes=8-99999999999999999999', '89', 'bytes 8-9/10'],
    ['bytes=-99', contents, 'bytes 0-9/10']
  ]) {
    const response = await worker.fetch(mediaRequest(range), { ASSETS: assets() });
    assert.equal(response.status, 206, range);
    assert.equal(response.headers.get('content-range'), contentRange);
    assert.equal(response.headers.get('accept-ranges'), 'bytes');
    assert.equal(response.headers.get('content-length'), String(expected.length));
    assert.equal(response.headers.get('etag'), '"v1"');
    assert.equal(await response.text(), expected);
  }
});

test('HEAD exposes range metadata without a response body', async () => {
  const binding = assets();
  const response = await worker.fetch(mediaRequest('bytes=2-5', { method: 'HEAD' }), { ASSETS: binding });
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('content-length'), '4');
  assert.equal(response.headers.get('content-range'), 'bytes 2-5/10');
  assert.equal(await response.text(), '');
  assert.equal(binding.calls.length, 1);
  const full = await worker.fetch(mediaRequest(null, { method: 'HEAD' }), { ASSETS: assets() });
  assert.equal(full.status, 200);
  assert.equal(full.headers.get('content-length'), '10');
  assert.equal(await full.text(), '');
});

test('unsatisfiable ranges return416 and unsupported multipart or malformed ranges stay full200', async () => {
  for (const range of ['bytes=10-', 'bytes=5-2', 'bytes=-0']) {
    const response = await worker.fetch(mediaRequest(range), { ASSETS: assets() });
    assert.equal(response.status, 416);
    assert.equal(response.headers.get('content-range'), 'bytes */10');
    assert.equal(await response.text(), '');
  }
  for (const range of ['bytes=0-1,4-5', 'items=0-1', 'bytes=invalid']) {
    const response = await worker.fetch(mediaRequest(range), { ASSETS: assets() });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), contents);
  }
});

test('native correct206 passes through; inconsistent native partial is refetched as full representation', async () => {
  const native = new Response('2345', { status: 206, headers: { 'Content-Range': 'bytes 2-5/10', 'Content-Length': '4' } });
  assert.equal(await worker.fetch(mediaRequest('bytes=2-5'), { ASSETS: { fetch: async () => native } }), native);
  assert.equal(await native.text(), '2345');
  const calls = [];
  const response = await worker.fetch(mediaRequest('bytes=2-5'), { ASSETS: { fetch: async request => {
    calls.push(request);
    return calls.length === 1 ? new Response('234', { status: 206, headers: { 'Content-Range': 'bytes 2-4/10' } })
      : new Response(contents, { headers: { 'Content-Length': '10' } });
  } } });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].headers.get('range'), null);
  assert.equal(response.status, 206);
  assert.equal(await response.text(), '2345');
});

test('If-Range requires a matching strong ETag or exact Last-Modified date', async () => {
  for (const [validator, status] of [['"v1"', 206], ['"old"', 200], ['W/"v1"', 200],
    ['Sun, 06 Dec 2026 12:00:00 GMT', 206], ['Sun, 06 Dec 2026 11:00:00 GMT', 200]]) {
    const response = await worker.fetch(mediaRequest('bytes=2-5', { headers: { 'If-Range': validator } }), { ASSETS: assets() });
    assert.equal(response.status, status, validator);
    assert.equal(await response.text(), status === 206 ? '2345' : contents);
    if (status === 200) assert.equal(response.headers.get('content-range'), null);
  }
});

test('native conditional statuses and conditional full200 are not reinterpreted', async () => {
  const unchanged = new Response(null, { status: 304, headers: { ETag: '"v1"' } });
  assert.equal(await worker.fetch(mediaRequest('bytes=0-1', { headers: { 'If-None-Match': '"v1"' } }),
    { ASSETS: { fetch: async () => unchanged } }), unchanged);
  const full = await worker.fetch(mediaRequest('bytes=0-1', { headers: { 'If-None-Match': '"old"' } }), { ASSETS: assets() });
  assert.equal(full.status, 200);
  assert.equal(await full.text(), contents);
});

test('missing length is measured and asset reads are bounded even when metadata lies', async () => {
  const measured = await worker.fetch(mediaRequest('bytes=-2'), { ASSETS: { fetch: async () => new Response(contents) } });
  assert.equal(measured.status, 206);
  assert.equal(measured.headers.get('content-range'), 'bytes 8-9/10');
  assert.equal(await measured.text(), '89');
  const declared = await worker.fetch(mediaRequest('bytes=0-1'), { ASSETS: assets({ 'Content-Length': String(25 * 1024 * 1024 + 1) }) });
  assert.equal(declared.status, 502);
  const dishonest = await worker.fetch(mediaRequest('bytes=0-1'), { ASSETS: assets({ 'Content-Length': '3' }) });
  assert.equal(dishonest.status, 502);
  const streamed = await worker.fetch(mediaRequest('bytes=0-1'), { ASSETS: {
    fetch: async () => new Response(new Uint8Array(25 * 1024 * 1024 + 1))
  } });
  assert.equal(streamed.status, 502);
});

test('only the four public MP4 paths receive special treatment; unknown assets preserve404', async () => {
  for (const path of ['/aureon-brand-film.mp4', '/aureon-brand-film-mobile.mp4', '/hero-android-motion.mp4', '/hero-android-motion-mobile.mp4']) {
    assert.equal((await worker.fetch(mediaRequest('bytes=0-1', { path }), { ASSETS: assets() })).status, 206);
  }
  for (const path of ['/private.mp4', '/apiary', '/crm/assets/missing.js']) {
    const request = mediaRequest('bytes=0-1', { path });
    let passed;
    const response = await worker.fetch(request, { ASSETS: { fetch: async value => { passed = value; return new Response('Not found', { status: 404 }); } } });
    assert.equal(passed, request);
    assert.equal(response.status, 404);
    assert.equal(await response.text(), 'Not found');
  }
  const binding = assets();
  assert.equal((await worker.fetch(mediaRequest(null, { method: 'POST' }), { ASSETS: binding })).status, 405);
  assert.equal(binding.calls.length, 0);
});

test('reserved Pages deployment files are404 without invoking assets or the upstream proxy', async () => {
  const instance = createCloudflareWorker({ fetchImpl: async () => { throw new Error('Reserved path reached proxy'); } });
  const binding = { fetch: async () => { throw new Error('Reserved path reached assets'); } };
  for (const path of ['/_worker.js', '/_headers', '/_routes.json']) {
    for (const method of ['GET', 'HEAD']) {
      const response = await instance.fetch(new Request(`${origin}${path}`, { method }), { ASSETS: binding });
      assert.equal(response.status, 404, path);
      assert.equal(response.headers.get('cache-control'), 'no-store');
    }
  }
});
