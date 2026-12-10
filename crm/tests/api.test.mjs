import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { get as httpGet } from 'node:http';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCrmServer } from '../server/index.mjs';
import { openStore, businessDate } from '../server/store.mjs';
import { createTeam, seedDemo, demoCredentials, demoTronAddress } from '../server/cli.mjs';
import { tronAddress, canExposeDemo, isLoopback } from '../server/security.mjs';
import { clientAccessCases } from './client-access-scenarios.mjs';

const password = 'ClientTestPassword!2026';

test('generic console URLs do not identify an account or block unrelated developer IDs', async t => {
  const { client } = await setup(t);
  const owner = client(), other = client();
  await owner.register('generic-owner@example.com');
  await other.register('generic-other@example.com');
  const details = { name: 'Developer studio', accountEmail: 'developer@example.com', country: 'Ukraine', consoleUrl: 'https://play.google.com/console/' };
  const unidentified = await owner.request('/api/consoles', { method: 'POST', body: details });
  assert.equal(unidentified.status, 422);
  assert.ok(unidentified.body.error.fields.consoleUrl);
  const first = await owner.request('/api/consoles', { method: 'POST', body: { ...details, googlePlayId: '710000001' } });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  const second = await other.request('/api/consoles', { method: 'POST', body: { ...details, googlePlayId: '710000002' } });
  assert.equal(second.status, 201, JSON.stringify(second.body));
  const duplicate = await other.request('/api/consoles', { method: 'POST', body: { ...details, googlePlayId: '', consoleUrl: 'https://play.google.com/console/u/4/developers/710000001/app-list' } });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.code, 'console_identity_exists');
});

async function setup(t, { seed = false, demo = false, host = '127.0.0.1' } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'aureon-crm-test-'));
  const publicDir = join(directory, 'dist');
  await mkdir(publicDir);
  await writeFile(join(publicDir, 'index.html'), '<!doctype html><title>CRM test</title><main>Aureon CRM</main>');
  const dbPath = join(directory, 'test.sqlite');
  const db = openStore(dbPath);
  if (seed) await seedDemo(db);
  else await createTeam(db, { name: 'Test Team', email: 'team@example.com', password: 'TeamTestPassword!2026' });
  const server = createCrmServer({ db, publicDir, demo });
  server.listen(0, host);
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    db.close();
    await rm(directory, { recursive: true, force: true });
  });
  function client() {
    const state = { cookie: '', csrf: '', user: null };
    return Object.assign(state, {
      async request(path, { method = 'GET', body, headers = {}, csrf = true } = {}) {
        const requestHeaders = { ...(state.cookie ? { Cookie: state.cookie } : {}), ...(method !== 'GET' ? { Origin: base } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(csrf && state.csrf ? { 'X-CSRF-Token': state.csrf } : {}), ...headers };
        const response = await fetch(`${base}${path}`, { method, headers: requestHeaders, ...(body !== undefined ? { body: JSON.stringify(body) } : {}), redirect: 'manual' });
        const cookie = response.headers.get('set-cookie');
        if (cookie) state.cookie = cookie.split(';')[0];
        const responseText = await response.text();
        const result = response.headers.get('content-type')?.includes('application/json') ? JSON.parse(responseText) : responseText;
        if (result?.csrfToken) state.csrf = result.csrfToken;
        if (result?.user) state.user = result.user;
        return { status: response.status, body: result, headers: response.headers };
      },
      async register(address = 'client@example.com') {
        const result = await this.request('/api/auth/register', { method: 'POST', body: { name: 'Test Client', email: address, password } });
        assert.equal(result.status, 201, JSON.stringify(result.body)); return result;
      },
      async login(address = 'team@example.com', secret = 'TeamTestPassword!2026') {
        const result = await this.request('/api/auth/login', { method: 'POST', body: { email: address, password: secret } });
        assert.equal(result.status, 200, JSON.stringify(result.body)); return result;
      }
    });
  }
  return { db, dbPath, client, base };
}

let consoleSequence = 0;
async function submitConsole(client, body = {}) {
  const developerId = String(123456789 + ++consoleSequence);
  const response = await client.request('/api/consoles', { method: 'POST', body: { name: 'Test Studio', accountEmail: 'play@example.com', country: 'Portugal', accountType: 'organization', dealType: 'rent', googlePlayId: developerId, consoleUrl: `https://play.google.com/console/u/0/developers/${developerId}`, createdDate: '2024-06-15', ...body } });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return response.body.console;
}

clientAccessCases(test, 'Node API', async t => {
  const f = await setup(t);
  return {...f, submitConsole,
    readUser: id => f.db.prepare('SELECT * FROM users WHERE id=?').get(id),
    sessionCount: id => f.db.prepare('SELECT COUNT(*) AS count FROM sessions WHERE user_id=?').get(id).count,
    audit: id => f.db.prepare("SELECT * FROM activity WHERE client_id=? AND kind='client_access_updated'").all(id),
    markDemo: id => f.db.prepare('UPDATE users SET is_demo=1 WHERE id=?').run(id)};
}, {teamPassword: 'TeamTestPassword!2026', clientPassword: password});

test('authentication persists secure sessions, hashes passwords, rejects escalation and revokes logout', async t => {
  const { db, client } = await setup(t);
  const anonymous = client();
  const initial = await anonymous.request('/api/auth/session');
  assert.equal(initial.status, 200);
  assert.equal(initial.body.user, null);
  assert.ok(initial.body.csrfToken);
  assert.match(initial.headers.get('set-cookie'), /HttpOnly/);
  assert.match(initial.headers.get('set-cookie'), /SameSite=Lax/);
  const oldCookie = anonymous.cookie;
  const initialToken = anonymous.csrf;
  const register = await anonymous.register();
  assert.equal(register.body.user.role, 'client');
  assert.equal(register.body.user.isDemo, false);
  assert.notEqual(anonymous.cookie, oldCookie);
  assert.notEqual(anonymous.csrf, initialToken);
  assert.equal(register.body.user.passwordHash, undefined);
  const stored = db.prepare('SELECT password_hash FROM users WHERE email=?').get('client@example.com');
  assert.match(stored.password_hash, /^scrypt:16384:8:1:/);
  assert.ok(!stored.password_hash.includes(password));
  assert.equal((await anonymous.request('/api/auth/session')).body.user.id, register.body.user.id);
  assert.equal((await client().request('/api/auth/register', { method: 'POST', body: { name: 'Attacker', email: 'attacker@example.com', password, role: 'team' } })).status, 422);
  assert.equal((await client().request('/api/auth/login', { method: 'POST', body: { email: 'client@example.com', password: 'IncorrectPassword!123' } })).status, 401);
  const authCookie = anonymous.cookie;
  assert.equal((await anonymous.request('/api/auth/logout', { method: 'POST' })).status, 200);
  assert.equal((await anonymous.request('/api/dashboard', { headers: { Cookie: authCookie } })).status, 401);
  assert.equal((await anonymous.request('/api/dashboard')).status, 401);
  await anonymous.login('client@example.com', password);
  assert.equal((await anonymous.request('/api/dashboard')).status, 200);
});

test('Origin and CSRF checks reject cross-site and stale-token mutations', async t => {
  const { client } = await setup(t);
  const owner = client(); await owner.register();
  const data = { method: 'PATCH', body: { name: 'Changed Name' } };
  assert.equal((await owner.request('/api/profile', { ...data, csrf: false })).status, 403);
  assert.equal((await owner.request('/api/profile', { ...data, headers: { Origin: 'https://attacker.example' } })).status, 403);
  assert.equal((await owner.request('/api/profile', { ...data, headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
  assert.equal((await owner.request('/api/profile', { ...data, headers: { 'X-CSRF-Token': 'é'.repeat(43) } })).status, 403);
  assert.equal((await client().request('/api/auth/register', { method: 'POST', body: { name: 'Cross Site', email: 'cross@example.com', password }, headers: { Origin: 'https://attacker.example' } })).status, 403);
  assert.equal((await owner.request('/api/profile', data)).status, 200);
});

test('clients are isolated in details, dashboards, shared notes, applications and payment operations', async t => {
  const { client } = await setup(t);
  const alice = client(); const bob = client(); const team = client();
  await alice.register('alice@example.com'); await bob.register('bob@example.com'); await team.login();
  const a = await submitConsole(alice, { name: 'Alice Console' });
  const b = await submitConsole(bob, { name: 'Bob Console' });
  assert.equal((await alice.request('/api/consoles', { method: 'POST', body: { name: 'Hijack', accountEmail: 'x@example.com', country: 'UK', clientId: bob.user.id } })).status, 403);
  assert.equal((await alice.request(`/api/consoles/${b.id}`)).status, 404);
  assert.equal((await alice.request(`/api/consoles/${b.id}/notes`, { method: 'POST', body: { body: 'Not permitted' } })).status, 404);
  assert.equal((await alice.request(`/api/consoles/${a.id}`, { method: 'PATCH', body: { status: 'account_approved', price: 900 } })).status, 403);
  assert.equal((await alice.request(`/api/consoles/${a.id}/applications`, { method: 'POST', body: { name: 'Not permitted' } })).status, 403);
  assert.equal((await alice.request('/api/payments', { method: 'POST', body: { consoleId: b.id, amount: 80 } })).status, 403);
  const note = await alice.request(`/api/consoles/${a.id}/notes`, { method: 'POST', body: { body: 'My shared note' } });
  assert.equal(note.status, 201);
  assert.equal(note.body.note.authorId, alice.user.id);
  const ownDashboard = (await alice.request('/api/dashboard')).body;
  assert.deepEqual(ownDashboard.consoles.map(row => row.id), [a.id]);
  assert.equal(ownDashboard.clients, undefined);
  assert.ok(ownDashboard.activity.every(row => row.consoleId === a.id));
  const staffDashboard = (await team.request('/api/dashboard')).body;
  assert.equal(staffDashboard.consoles.length, 2);
  assert.equal(staffDashboard.clients.length, 2);
  assert.equal((await team.request(`/api/consoles/${a.id}`)).body.notes[0].body, 'My shared note');
  assert.equal((await bob.request(`/api/consoles/${a.id}`)).status, 404);
  assert.equal((await team.request('/api/consoles', { method: 'POST', body: { name: 'Missing client', accountEmail: 'test@example.com', country: 'UK' } })).status, 422);
  const teamCreated = await submitConsole(team, { clientId: bob.user.id, name: 'Team Submitted' });
  assert.equal(teamCreated.clientId, bob.user.id);
});

test('account review and application moderation are separate state machines with automatic dates', async t => {
  const { client } = await setup(t);
  const owner = client(); const team = client(); await owner.register(); await team.login();
  const consoleRow = await submitConsole(owner);
  assert.equal(consoleRow.status, 'account_review');
  assert.equal((await team.request(`/api/consoles/${consoleRow.id}`, { method: 'PATCH', body: { status: 'app_live' } })).status, 422);
  assert.equal((await team.request(`/api/consoles/${consoleRow.id}/applications`, { method: 'POST', body: { name: 'Pending Account App' } })).status, 409);
  const approval = await team.request(`/api/consoles/${consoleRow.id}`, { method: 'PATCH', body: { status: 'account_approved', price: 80, pricePeriod: 'weekly', reviewNote: 'Verified.' } });
  assert.equal(approval.body.console.price, 80);
  assert.ok(approval.body.console.reviewedAt);
  const app = await team.request(`/api/consoles/${consoleRow.id}/applications`, { method: 'POST', body: { name: 'Test App', packageName: 'com.company.app', version: '1.0', status: 'app_moderation' } });
  assert.equal(app.status, 201, JSON.stringify(app.body));
  assert.equal(app.body.application.reviewDate, businessDate());
  const live = await team.request(`/api/applications/${app.body.application.id}`, { method: 'PATCH', body: { status: 'app_live' } });
  assert.equal(live.status, 200);
  assert.ok(live.body.application.liveDate);
  const updated = await team.request(`/api/applications/${app.body.application.id}`, { method: 'PATCH', body: { version: '1.1' } });
  assert.ok(updated.body.application.updateDate);
  assert.equal((await owner.request(`/api/consoles/${consoleRow.id}`)).body.console.status, 'account_approved');
  assert.equal((await owner.request(`/api/applications/${app.body.application.id}`, { method: 'PATCH', body: { status: 'app_live' } })).status, 403);
});

test('calendar dates, status dates, URLs, package names and monetary precision are validated', async t => {
  const { client } = await setup(t);
  const owner = client(); const team = client(); await owner.register(); await team.login();
  const standard = { name: 'Studio', accountEmail: 'play@example.com', country: 'UK', googlePlayId: '123456789' };
  const missingIdentifiers = await owner.request('/api/consoles', { method: 'POST', body: { ...standard, googlePlayId: '', consoleUrl: '' } });
  assert.equal(missingIdentifiers.status, 422);
  assert.ok(missingIdentifiers.body.error.fields.submissionScreenshot);
  assert.ok(missingIdentifiers.body.error.fields.consoleUrl);
  assert.equal((await owner.request('/api/consoles', { method: 'POST', body: { ...standard, googlePlayId: '', consoleUrl: 'https://play.google.com/console/u/0/developers/123' } })).status, 201);
  for (const extra of [ { createdDate: '2025-02-30' }, { createdDate: '2099-01-01' }, { consoleUrl: 'https://attacker.example/console' }, { consoleUrl: 'http://play.google.com/console' }, { consoleUrl: 'https://play.google.com/console-evil' }, { googlePassword: 'never collect passwords' } ]) {
    assert.equal((await owner.request('/api/consoles', { method: 'POST', body: { ...standard, ...extra } })).status, 422, JSON.stringify(extra));
  }
  const row = await submitConsole(owner);
  assert.equal((await team.request(`/api/consoles/${row.id}`, { method: 'PATCH', body: { price: 1.001 } })).status, 422);
  await team.request(`/api/consoles/${row.id}`, { method: 'PATCH', body: { status: 'account_approved' } });
  const path = `/api/consoles/${row.id}/applications`;
  for (const body of [ { name: 'Bad Dates', status: 'app_live', reviewDate: '2025-04-10', liveDate: '2025-04-09' }, { name: 'Impossible Date', reviewDate: '2025-02-29' }, { name: 'Invalid Package', packageName: 'invalid-package' }, { name: 'Missing Date', status: 'app_live', liveDate: null }, { name: 'Future Ban', status: 'app_banned', bannedDate: '2099-01-01' } ]) {
    const result = await team.request(path, { method: 'POST', body });
    assert.equal(result.status, 422, JSON.stringify(result.body));
    assert.ok(result.body.error.fields);
  }
});

test('payment records validate recipients, preserve snapshots and stay private to each client', async t => {
  const { client } = await setup(t);
  const owner = client(); const bob = client(); const team = client(); await owner.register(); await bob.register('bob@example.com'); await team.login();
  const a = await submitConsole(owner); const b = await submitConsole(bob);
  const basePayment = { consoleId: a.id, amount: 80, method: 'usdt_trc20', currency: 'USDT' };
  assert.equal((await team.request('/api/payments', { method: 'POST', body: basePayment })).status, 422);
  assert.ok(tronAddress(demoTronAddress()));
  assert.equal((await owner.request('/api/profile', { method: 'PATCH', body: { paymentMethod: 'usdt_trc20', usdtAddress: 'T' + 'a'.repeat(33) } })).status, 422);
  assert.equal((await owner.request('/api/profile', { method: 'PATCH', body: { paymentMethod: 'usdt_trc20', usdtAddress: demoTronAddress(), paypalEmail: 'first@example.com' } })).status, 200);
  for (const amount of [0, -1, '80', 1.0000001]) assert.equal((await team.request('/api/payments', { method: 'POST', body: { ...basePayment, amount } })).status, 422);
  const payment = await team.request('/api/payments', { method: 'POST', body: { ...basePayment, amount: 580, status: 'paid', reference: 'Manual record, no transfer' } });
  assert.equal(payment.status, 201, JSON.stringify(payment.body));
  assert.equal(payment.body.payment.recipient, demoTronAddress());
  assert.ok(payment.body.payment.paidDate);
  const paypal = await team.request('/api/payments', { method: 'POST', body: { consoleId: a.id, amount: 80.12, method: 'paypal', currency: 'USD', status: 'pending' } });
  assert.equal(paypal.status, 201);
  await owner.request('/api/profile', { method: 'PATCH', body: { paypalEmail: 'second@example.com' } });
  const patch = await team.request(`/api/payments/${paypal.body.payment.id}`, { method: 'PATCH', body: { status: 'paid', reference: 'Recorded PayPal transfer reference' } });
  assert.equal(patch.body.payment.recipient, 'first@example.com');
  assert.equal((await team.request(`/api/payments/${payment.body.payment.id}`, { method: 'PATCH', body: { consoleId: b.id } })).status, 422);
  assert.equal((await bob.request('/api/dashboard')).body.payments.length, 0);
  assert.equal((await bob.request(`/api/consoles/${a.id}`)).status, 404);
  assert.equal((await owner.request('/api/dashboard')).body.payments.length, 2);
});

test('explicit demo seeding is persistent, marked and cannot overwrite a populated database', async t => {
  const { db, client } = await setup(t, { seed: true });
  const owner = client(); await owner.login(demoCredentials[1].email, demoCredentials[1].password);
  const dashboard = (await owner.request('/api/dashboard')).body;
  assert.equal(dashboard.demo, true);
  assert.equal(dashboard.user.isDemo, true);
  assert.equal(dashboard.payments.filter(entry => entry.status === 'paid').reduce((sum, entry) => sum + entry.amount, 0), 1260);
  assert.deepEqual(dashboard.payments.filter(entry => entry.status === 'pending').map(entry => [entry.amount, entry.currency]).sort((a, b) => a[0] - b[0]), [[80, 'USDT'], [160, 'USD']]);
  assert.equal(dashboard.applications.filter(entry => entry.status === 'app_live').length, 3);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM consoles').get().count, 8);
  await assert.rejects(seedDemo(db), /empty database/);
  const directory = await mkdtemp(join(tmpdir(), 'aureon-persistence-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const filename = join(directory, 'persistent.sqlite');
  const first = openStore(filename); await seedDemo(first); const id = first.prepare('SELECT id FROM consoles LIMIT 1').get().id; first.close();
  const second = openStore(filename);
  assert.equal(second.prepare('SELECT id FROM consoles WHERE id=?').get(id).id, id);
  assert.equal(second.prepare('SELECT COUNT(*) AS count FROM users').get().count, 3);
  second.close();
});

test('static SPA routes, API misses and asset misses remain separate', async t => {
  const { client } = await setup(t);
  const owner = client(); await owner.register();
  assert.equal((await owner.request('/')).headers.get('location'), '/crm/');
  const detail = await owner.request('/crm/consoles/any-client-route');
  assert.equal(detail.status, 200); assert.match(detail.body, /Aureon CRM/);
  assert.equal((await owner.request('/crm/assets/missing.js')).status, 404);
  const miss = await owner.request('/api/not-a-route'); assert.equal(miss.status, 404); assert.equal(miss.body.error.code, 'not_found');
  assert.equal((await owner.request('/crm/%2e%2e/server/security.mjs')).status, 404);
});

test('authentication attempts are rate limited', async t => {
  const { client } = await setup(t);
  const caller = client();
  let response;
  for (let index = 0; index < 26; index += 1) response = await caller.request('/api/auth/login', { method: 'POST', body: { email: 'unregistered@example.com', password: 'short' } });
  assert.equal(response.status, 429);
  assert.ok(response.headers.get('retry-after'));
});

test('anonymous demo access is explicit, seeded and restricted to non-production loopback hosts', async t => {
  const seeded = await setup(t, { seed: true, demo: true });
  assert.equal((await seeded.client().request('/api/auth/session')).body.demo, true);
  const anonymous = await seeded.client().request('/api/auth/session');
  assert.equal(anonymous.body.user, null);
  const publicHostSession = await new Promise((resolve, reject) => {
    httpGet(`${seeded.base}/api/auth/session`, { headers: { Host: 'public.example.com' } }, response => {
      let value = '';
      response.on('data', chunk => { value += chunk; });
      response.on('end', () => resolve(JSON.parse(value)));
      response.on('error', reject);
    }).on('error', reject);
  });
  assert.equal(publicHostSession.demo, false);
  const previousEnvironment = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    assert.equal((await seeded.client().request('/api/auth/session')).body.demo, false);
  } finally {
    if (previousEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnvironment;
  }
  const normal = await setup(t, { demo: true });
  assert.equal((await normal.client().request('/api/auth/session')).body.demo, false);
  const inactive = await setup(t, { seed: true });
  assert.equal((await inactive.client().request('/api/auth/session')).body.demo, false);
  const allowed = { requested: true, hasDemoUsers: true, environment: 'development', listenAddress: '127.0.0.1', hostname: 'localhost' };
  assert.equal(canExposeDemo(allowed), true);
  for (const override of [{ requested: false }, { hasDemoUsers: false }, { environment: 'production' }, { listenAddress: '0.0.0.0' }, { listenAddress: '192.168.1.2' }, { hostname: 'public.example.com' }]) assert.equal(canExposeDemo({ ...allowed, ...override }), false);
});

test('business calendar uses configured time zones at winter and summer midnight boundaries', () => {
  assert.equal(businessDate(new Date('2026-12-01T22:15:00.000Z')), '2026-12-02');
  assert.equal(businessDate(new Date('2026-07-01T21:15:00.000Z')), '2026-07-02');
  assert.equal(businessDate(new Date('2026-12-01T21:59:00.000Z')), '2026-12-01');
  assert.equal(businessDate(new Date('2026-12-01T22:15:00.000Z'), 'UTC'), '2026-12-01');
  assert.throws(() => businessDate(new Date(), 'Invalid/TimeZone'), RangeError);
});

test('demo credentials and existing sessions cannot access production or non-loopback listeners', async t => {
  const seeded = await setup(t, { seed: true });
  const owner = seeded.client();
  // An explicit local login works without exposing anonymous demo buttons.
  await owner.login(demoCredentials[1].email, demoCredentials[1].password);
  const previousEnvironment = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    const denied = await seeded.client().request('/api/auth/login', { method: 'POST', body: { email: demoCredentials[1].email, password: demoCredentials[1].password } });
    assert.equal(denied.status, 403);
    assert.equal(denied.body.error.code, 'demo_local_only');
    assert.equal((await owner.request('/api/dashboard')).status, 401);
    const reset = await owner.request('/api/auth/session');
    assert.equal(reset.body.user, null);
    assert.equal(reset.body.demo, false);
  } finally {
    if (previousEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnvironment;
  }
  const exposed = await setup(t, { seed: true, demo: true, host: '0.0.0.0' });
  const blocked = await exposed.client().request('/api/auth/login', { method: 'POST', body: { email: demoCredentials[1].email, password: demoCredentials[1].password } });
  assert.equal(blocked.status, 403);
  assert.equal((await exposed.client().request('/api/auth/session')).body.demo, false);
});

test('loopback checks accept actual local IPs and reject lookalike hostnames', () => {
  for (const address of ['localhost', 'LOCALHOST', '127.0.0.1', '127.1.2.3', '127.255.255.254', '::1', '[::1]', '0:0:0:0:0:0:0:1', '::ffff:127.0.0.1', '::FFFF:127.9.8.7', '[::ffff:7f00:1]']) assert.equal(isLoopback(address), true, address);
  for (const address of ['127.attacker.example', '127.evil.com', '127.0.0.1.evil.com', 'localhost.evil', 'localhost.', '127.999.0.1', '127.0.0.1:4174', '192.168.1.1', '0.0.0.0', '::', '::ffff:192.168.1.1', '::ffff:7e00:1', '', null]) assert.equal(isLoopback(address), false, String(address));
});
