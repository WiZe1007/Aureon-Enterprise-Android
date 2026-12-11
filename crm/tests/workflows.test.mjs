import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCrmServer } from '../server/index.mjs';
import { openStore } from '../server/store.mjs';
import { createTeam, seedDemo, demoCredentials, demoTronAddress } from '../server/cli.mjs';

const originalPassword = 'WorkflowClientPassword!2026';
let sequence = 0;
async function workspace(t, { demo = false } = {}) {
  const db = openStore(':memory:');
  if (demo) await seedDemo(db);
  else await createTeam(db, { email: 'team@example.com', name: 'Aureon Team', password: 'WorkflowTeamPassword!2026' });
  const server = createCrmServer({ db, demo });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); db.close(); });
  function client() {
    return {
      cookie: '', csrf: '', user: null,
      async request(path, method = 'GET', body, extra = {}) {
        const response = await fetch(`${base}/api${path}`, { method, headers: { ...(this.cookie ? { Cookie: this.cookie } : {}), ...(method !== 'GET' ? { Origin: base, 'X-CSRF-Token': this.csrf } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...extra }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
        const cookie = response.headers.get('set-cookie'); if (cookie) this.cookie = cookie.split(';')[0];
        const bytes = Buffer.from(await response.arrayBuffer());
        const data = response.headers.get('content-type')?.includes('application/json') ? JSON.parse(bytes.toString()) : bytes;
        if (data.csrfToken) this.csrf = data.csrfToken; if (data.user) this.user = data.user;
        return { status: response.status, data, bytes, headers: response.headers };
      },
      async register(email = `partner${++sequence}@example.com`) {
        const result = await this.request('/auth/register', 'POST', { name: 'Workflow Partner', email, password: originalPassword });
        assert.equal(result.status, 201, JSON.stringify(result.data)); return result.data.user;
      },
      async login(email = 'team@example.com', password = 'WorkflowTeamPassword!2026') {
        const result = await this.request('/auth/login', 'POST', { email, password }); assert.equal(result.status, 200, JSON.stringify(result.data)); return result;
      }
    };
  }
  const owner = client(); const other = client(); const team = client();
  if (!demo) { await owner.register(); await other.register(); await team.login(); }
  return { db, client, owner, other, team, base, server };
}
async function beginStreamedRequest(workspace, actor, path, method, body) {
  const payload = JSON.stringify(body);
  const requestPath = `/api${path}`;
  let pending;
  const started = new Promise(resolve => {
    const seen = request => { if (request.url === requestPath) { workspace.server.off('request', seen); resolve(); } };
    workspace.server.on('request', seen);
  });
  const result = new Promise((resolve, reject) => {
    pending = httpRequest(`${workspace.base}${requestPath}`, { method, headers: { Origin: workspace.base, Cookie: actor.cookie, 'X-CSRF-Token': actor.csrf, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } }, response => {
      let value = '';
      response.on('data', chunk => { value += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, data: JSON.parse(value) }));
      response.on('error', reject);
    });
    pending.on('error', reject);
    pending.setTimeout(3000, () => pending.destroy(new Error('Streamed test request timed out')));
    pending.write(payload.slice(0, -1));
  });
  result.catch(() => {});
  await started;
  return { finish() { pending.end(payload.slice(-1)); return result; } };
}
async function submit(client, override = {}) {
  const id = String(9000000 + ++sequence);
  const response = await client.request('/consoles', 'POST', { name: `Workflow ${id}`, googlePlayId: id, consoleUrl: `https://play.google.com/console/u/0/developers/${id}`, accountEmail: 'developer@example.com', country: 'Portugal', accountType: 'personal', dealType: 'rent', ...override });
  assert.equal(response.status, 201, JSON.stringify(response.data)); return response.data.console;
}
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+lmGQAAAAASUVORK5CYII=', 'base64');
const file = (name = 'Evidence.png') => ({ name, mime: 'image/png', dataBase64: png.toString('base64') });

test('submission corrections resubmit rejected consoles and protect identity, ownership and concurrent edits', async t => {
  const { owner, other, team } = await workspace(t);
  const row = await submit(owner);
  assert.equal((await other.request(`/consoles/${row.id}/submission`, 'PATCH', { name: 'Hijack' })).status, 404);
  assert.equal((await owner.request(`/consoles/${row.id}/submission`, 'PATCH', { status: 'account_approved' })).data.error.code, 'unknown_fields');
  const edited = await owner.request(`/consoles/${row.id}/submission`, 'PATCH', { name: 'Corrected name', updatedAt: row.updatedAt });
  assert.equal(edited.status, 200); assert.notEqual(edited.data.console.updatedAt, row.updatedAt);
  assert.equal((await owner.request(`/consoles/${row.id}/submission`, 'PATCH', { name: 'Stale change', updatedAt: row.updatedAt })).data.error.code, 'conflict');
  const rejected = await team.request(`/consoles/${row.id}`, 'PATCH', { status: 'account_rejected', reviewNote: 'Please correct the registration country.' });
  assert.equal(rejected.status, 200);
  const resubmitted = await owner.request(`/consoles/${row.id}/submission`, 'PATCH', { country: 'Spain', updatedAt: rejected.data.console.updatedAt });
  assert.equal(resubmitted.status, 200);
  assert.equal(resubmitted.data.console.status, 'account_review');
  assert.equal(resubmitted.data.console.reviewedAt, null); assert.equal(resubmitted.data.console.reviewNote, '');
  const detail = await owner.request(`/consoles/${row.id}`);
  assert.ok(detail.data.activity.some(item => item.kind === 'console_resubmitted'));
  const duplicateId = await other.request('/consoles', 'POST', { name: 'Another claimed console', googlePlayId: ` ${row.googlePlayId} `, accountEmail: 'other@example.com', country: 'UK' });
  assert.equal(duplicateId.status, 409); assert.equal(duplicateId.data.error.code, 'console_identity_exists'); assert.ok(!JSON.stringify(duplicateId.data).includes(owner.user.id));
  const duplicateUrl = await other.request('/consoles', 'POST', { name: 'Duplicate URL', consoleUrl: `${row.consoleUrl.replace('/u/0/', '/u/4/')}/app-list?hl=en#section`, accountEmail: 'other@example.com', country: 'UK' });
  assert.equal(duplicateUrl.status, 409);
  const approved = await team.request(`/consoles/${row.id}`, 'PATCH', { status: 'account_approved' }); assert.equal(approved.status, 200);
  assert.equal((await owner.request(`/consoles/${row.id}/submission`, 'PATCH', { name: 'Client cannot revise approval' })).data.error.code, 'submission_locked');
  assert.equal((await team.request(`/consoles/${row.id}/submission`, 'PATCH', { name: 'Team correction' })).status, 200);
});

test('soft archive preserves records, blocks new work and allows restoration and outstanding payment completion', async t => {
  const { owner, team } = await workspace(t);
  const row = await submit(owner);
  await owner.request('/profile', 'PATCH', { paymentMethod: 'usdt_trc20', usdtAddress: demoTronAddress() });
  const payment = await team.request('/payments', 'POST', { consoleId: row.id, amount: 80, currency: 'USDT', method: 'usdt_trc20' }); assert.equal(payment.status, 201);
  assert.equal((await owner.request(`/consoles/${row.id}/archive`, 'POST', { archived: true })).status, 403);
  const archived = await team.request(`/consoles/${row.id}/archive`, 'POST', { archived: true }); assert.ok(archived.data.console.archivedAt);
  assert.ok((await owner.request('/dashboard')).data.consoles.find(item => item.id === row.id).archivedAt);
  for (const [path, method, body] of [[`/consoles/${row.id}/submission`, 'PATCH', { name: 'Cannot edit' }], [`/consoles/${row.id}/notes`, 'POST', { body: 'Cannot add' }], [`/consoles/${row.id}/attachments`, 'POST', file()]]) assert.equal((await owner.request(path, method, body)).data.error.code, 'console_archived');
  assert.equal((await team.request('/payments', 'POST', { consoleId: row.id, amount: 90, method: 'usdt_trc20', currency: 'USDT' })).data.error.code, 'console_archived');
  const paid = await team.request(`/payments/${payment.data.payment.id}`, 'PATCH', { status: 'paid', reference: 'Recorded separately' }); assert.equal(paid.status, 200);
  assert.equal((await owner.request(`/consoles/${row.id}`)).data.payments.length, 1);
  const restored = await team.request(`/consoles/${row.id}/archive`, 'POST', { archived: false }); assert.equal(restored.data.console.archivedAt, null);
  assert.equal((await owner.request(`/consoles/${row.id}/notes`, 'POST', { body: 'Restored console note' })).status, 201);
});

test('private attachments enforce signatures, decoded size, ownership, count limits and uploader deletion', async t => {
  const { db, owner, other, team } = await workspace(t);
  const row = await submit(owner);
  assert.equal((await other.request(`/consoles/${row.id}/attachments`, 'POST', file())).status, 404);
  assert.equal((await owner.request(`/consoles/${row.id}/attachments`, 'POST', { ...file(), mime: 'application/pdf' })).status, 422);
  assert.equal((await owner.request(`/consoles/${row.id}/attachments`, 'POST', { ...file(), dataBase64: 'not valid base64' })).status, 422);
  const oversized = Buffer.alloc(5242881); png.subarray(0, 8).copy(oversized);
  assert.equal((await owner.request(`/consoles/${row.id}/attachments`, 'POST', { ...file(), dataBase64: oversized.toString('base64') })).status, 413);
  const uploaded = await owner.request(`/consoles/${row.id}/attachments`, 'POST', file('../Evidence.png'));
  assert.equal(uploaded.status, 201, JSON.stringify(uploaded.data));
  const attachment = uploaded.data.attachment;
  assert.equal(attachment.authorId, owner.user.id); assert.equal(attachment.size, png.length); assert.ok(!attachment.name.includes('/'));
  const download = await owner.request(attachment.downloadUrl.replace('/api', ''));
  assert.equal(download.status, 200); assert.ok(download.bytes.equals(png)); assert.equal(download.headers.get('cache-control'), 'no-store'); assert.match(download.headers.get('content-disposition'), /^attachment;/);
  assert.equal((await other.request(attachment.downloadUrl.replace('/api', ''))).status, 404);
  assert.equal((await other.request(`/attachments/${attachment.id}`, 'DELETE')).status, 404);
  const teamFile = await team.request(`/consoles/${row.id}/attachments`, 'POST', file('Team.png'));
  assert.equal((await owner.request(`/attachments/${teamFile.data.attachment.id}`, 'DELETE')).status, 403);
  assert.equal((await team.request(`/attachments/${teamFile.data.attachment.id}`, 'DELETE')).status, 200);
  assert.equal((await owner.request(`/attachments/${attachment.id}`, 'DELETE')).status, 200);
  assert.equal((await owner.request(attachment.downloadUrl.replace('/api', ''))).status, 404);
  for (let index = 0; index < 20; index += 1) assert.equal((await owner.request(`/consoles/${row.id}/attachments`, 'POST', file(`Evidence-${index}.png`))).status, 201);
  assert.equal((await owner.request(`/consoles/${row.id}/attachments`, 'POST', file())).data.error.code, 'attachment_limit');
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM attachments WHERE console_id=?').get(row.id).count, 20);
});

test('notifications are persistent, exclude the actor and cannot be read across client boundaries', async t => {
  const { db, owner, other, team } = await workspace(t);
  const a = await submit(owner); const b = await submit(other);
  assert.equal((await owner.request('/dashboard')).data.unreadCount, 0);
  const teamDashboard = (await team.request('/dashboard')).data;
  assert.equal(teamDashboard.unreadCount, 2); assert.equal(teamDashboard.notifications.length, 2);
  await team.request(`/consoles/${a.id}`, 'PATCH', { status: 'account_rejected', reviewNote: 'Please add evidence.' });
  const ownerDashboard = (await owner.request('/dashboard')).data;
  assert.equal(ownerDashboard.unreadCount, 1); assert.equal(ownerDashboard.notifications[0].consoleId, a.id);
  assert.equal((await other.request('/notifications/read', 'PATCH', { ids: [ownerDashboard.notifications[0].id] })).status, 404);
  const marked = await owner.request('/notifications/read', 'PATCH', { ids: [ownerDashboard.notifications[0].id] });
  assert.equal(marked.data.updated, 1); assert.equal(marked.data.unreadCount, 0);
  assert.ok((await owner.request('/dashboard')).data.notifications[0].readAt);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM notification_reads WHERE user_id=?').get(owner.user.id).count, 1);
  await team.request(`/consoles/${b.id}/notes`, 'POST', { body: 'A note for the second client' });
  const all = await team.request('/notifications/read', 'PATCH', { all: true }); assert.equal(all.data.unreadCount, 0);
  assert.equal((await other.request('/dashboard')).data.unreadCount, 1);
});

test('password changes verify the current secret, rotate the session and revoke every other login', async t => {
  const { owner, client, other } = await workspace(t);
  const second = client(); await second.login(owner.user.email, originalPassword);
  const sessions = await owner.request('/auth/sessions'); assert.equal(sessions.data.sessions.length, 2);
  const current = sessions.data.sessions.find(item => item.current); const remote = sessions.data.sessions.find(item => !item.current);
  assert.ok(current.id && remote.id); assert.equal((await owner.request(`/auth/sessions/${current.id}`, 'DELETE')).status, 409);
  assert.equal((await other.request(`/auth/sessions/${remote.id}`, 'DELETE')).status, 404);
  assert.equal((await owner.request(`/auth/sessions/${remote.id}`, 'DELETE')).status, 200);
  assert.equal((await second.request('/dashboard')).status, 401);
  await second.login(owner.user.email, originalPassword);
  assert.equal((await owner.request('/auth/sessions/revoke-others', 'POST', {})).data.count, 1);
  await second.login(owner.user.email, originalPassword);
  const invalid = await owner.request('/auth/password', 'POST', { currentPassword: 'IncorrectPassword2026', newPassword: 'ReplacementPassword!2026' });
  assert.equal(invalid.status, 422); assert.ok(invalid.data.error.fields.currentPassword);
  const tooShort = await owner.request('/auth/password', 'POST', { currentPassword: originalPassword, newPassword: 'short' }); assert.ok(tooShort.data.error.fields.newPassword);
  const oldCookie = owner.cookie; const oldCsrf = owner.csrf;
  const changed = await owner.request('/auth/password', 'POST', { currentPassword: originalPassword, newPassword: 'ReplacementPassword!2026' });
  assert.equal(changed.status, 200); assert.notEqual(owner.cookie, oldCookie); assert.notEqual(owner.csrf, oldCsrf);
  assert.equal((await second.request('/dashboard')).status, 401);
  assert.equal((await owner.request('/dashboard', 'GET', undefined, { Cookie: oldCookie })).status, 401);
  assert.equal((await client().request('/auth/login', 'POST', { email: owner.user.email, password: originalPassword })).status, 401);
  await client().login(owner.user.email, 'ReplacementPassword!2026');
  assert.equal((await owner.request('/auth/sessions')).data.sessions.length, 2);
});

test('demo passwords remain stable and paid references and active-application review guards are enforced', async t => {
  const demo = await workspace(t, { demo: true });
  const demoClient = demo.client(); await demoClient.login(demoCredentials[1].email, demoCredentials[1].password);
  assert.equal((await demoClient.request('/auth/password', 'POST', { currentPassword: demoCredentials[1].password, newPassword: 'CannotChangeDemo!2026' })).data.error.code, 'demo_readonly');
  const { owner, team } = await workspace(t);
  const row = await submit(owner);
  assert.equal((await team.request(`/consoles/${row.id}`, 'PATCH', { status: 'account_rejected' })).status, 422);
  await owner.request('/profile', 'PATCH', { paymentMethod: 'paypal', paypalEmail: 'payout@example.com' });
  assert.equal((await team.request('/payments', 'POST', { consoleId: row.id, amount: 80, method: 'paypal', currency: 'USD', status: 'paid' })).status, 422);
  await team.request(`/consoles/${row.id}`, 'PATCH', { status: 'account_approved' });
  const app = await team.request(`/consoles/${row.id}/applications`, 'POST', { name: 'Live app', status: 'app_live' });
  assert.equal(app.status, 201);
  const edited = await team.request(`/applications/${app.data.application.id}`, 'PATCH', { name: 'Updated app', updatedAt: app.data.application.updatedAt }); assert.equal(edited.status, 200);
  assert.equal((await team.request(`/applications/${app.data.application.id}`, 'PATCH', { name: 'Stale app', updatedAt: app.data.application.updatedAt })).data.error.code, 'conflict');
  assert.equal((await team.request(`/consoles/${row.id}`, 'PATCH', { status: 'account_review' })).data.error.code, 'console_has_active_apps');
  assert.equal((await owner.request('/profile', 'PATCH', { role: 'team' })).data.error.code, 'unknown_fields');
});

test('version-one databases migrate without losing records and future schema versions are rejected', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'aureon-migration-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const filename = join(directory, 'legacy.sqlite');
  const old = openStore(filename); await seedDemo(old);
  const originalId = old.prepare('SELECT id FROM consoles LIMIT 1').get().id;
  old.exec('DROP TABLE attachments; DROP TABLE notification_reads; ALTER TABLE consoles DROP COLUMN archived_at; ALTER TABLE consoles DROP COLUMN account_type_provided; ALTER TABLE consoles DROP COLUMN contact_method; ALTER TABLE consoles DROP COLUMN contact_value; DROP TABLE profile_avatars; ALTER TABLE users DROP COLUMN avatar_version; PRAGMA user_version=1;'); old.close();
  const migrated = openStore(filename);
  assert.equal(migrated.prepare('PRAGMA user_version').get().user_version, 4);
  assert.equal(migrated.prepare('SELECT avatar_version FROM users LIMIT 1').get().avatar_version, null);
  assert.equal(migrated.prepare('SELECT COUNT(*) AS n FROM profile_avatars').get().n, 0);
  assert.equal(migrated.prepare('SELECT COUNT(*) AS count FROM consoles').get().count, 8);
  assert.equal(migrated.prepare('SELECT archived_at FROM consoles WHERE id=?').get(originalId).archived_at, null);
  assert.deepEqual({ ...migrated.prepare('SELECT account_type_provided,contact_method,contact_value FROM consoles WHERE id=?').get(originalId) }, { account_type_provided: 1, contact_method: '', contact_value: '' });
  assert.equal(migrated.prepare('SELECT COUNT(*) AS count FROM payments').get().count, 6);
  migrated.exec('PRAGMA user_version=99'); migrated.close();
  assert.throws(() => openStore(filename), /newer Aureon CRM server/);
});

test('authenticated request quotas are isolated per user behind a shared network address', async t => {
  const { owner, other } = await workspace(t);
  let result;
  for (let index = 0; index < 361; index += 1) result = await owner.request('/auth/session');
  assert.equal(result.status, 429);
  assert.equal((await other.request('/dashboard')).status, 200);
});

test('streamed request bodies cannot bypass optimistic record versions or overwrite intervening updates', async t => {
  const state = await workspace(t);
  const { owner, team } = state;
  let row = await submit(owner);
  const submission = await beginStreamedRequest(state, team, `/consoles/${row.id}/submission`, 'PATCH', { name: 'Slow stale name', updatedAt: row.updatedAt });
  const fastSubmission = await team.request(`/consoles/${row.id}/submission`, 'PATCH', { country: 'Spain', updatedAt: row.updatedAt });
  assert.equal(fastSubmission.status, 200);
  assert.equal((await submission.finish()).data.error.code, 'conflict');
  row = (await owner.request(`/consoles/${row.id}`)).data.console;
  assert.equal(row.country, 'Spain'); assert.notEqual(row.name, 'Slow stale name');

  const review = await beginStreamedRequest(state, team, `/consoles/${row.id}`, 'PATCH', { price: 55, updatedAt: row.updatedAt });
  const fastReview = await team.request(`/consoles/${row.id}`, 'PATCH', { status: 'account_approved', price: 90, updatedAt: row.updatedAt }); assert.equal(fastReview.status, 200);
  assert.equal((await review.finish()).status, 409);
  row = fastReview.data.console;
  assert.equal((await owner.request(`/consoles/${row.id}`)).data.console.price, 90);

  const archive = await beginStreamedRequest(state, team, `/consoles/${row.id}/archive`, 'POST', { archived: true, updatedAt: row.updatedAt });
  assert.equal((await team.request(`/consoles/${row.id}/submission`, 'PATCH', { country: 'France', updatedAt: row.updatedAt })).status, 200);
  assert.equal((await archive.finish()).status, 409);
  assert.equal((await owner.request(`/consoles/${row.id}`)).data.console.archivedAt, null);

  const app = (await team.request(`/consoles/${row.id}/applications`, 'POST', { name: 'Original app', status: 'app_preparing', version: '1.0' })).data.application;
  const update = await beginStreamedRequest(state, team, `/applications/${app.id}`, 'PATCH', { name: 'Stale app name', updatedAt: app.updatedAt });
  assert.equal((await team.request(`/applications/${app.id}`, 'PATCH', { version: '1.1', updatedAt: app.updatedAt })).status, 200);
  assert.equal((await update.finish()).status, 409);
  const currentApp = (await owner.request(`/consoles/${row.id}`)).data.applications[0];
  assert.equal(currentApp.version, '1.1'); assert.equal(currentApp.name, 'Original app');

  const profile = await beginStreamedRequest(state, owner, '/profile', 'PATCH', { name: 'Updated partner name' });
  assert.equal((await owner.request('/profile', 'PATCH', { paypalEmail: 'new-payout@example.com' })).status, 200);
  assert.equal((await profile.finish()).status, 200);
  const currentUser = (await owner.request('/dashboard')).data.user;
  assert.equal(currentUser.paypalEmail, 'new-payout@example.com'); assert.equal(currentUser.name, 'Updated partner name');
});

test('uploads, notes and application creation recheck archive state after the entire request arrives', async t => {
  const state = await workspace(t);
  const { owner, team } = state;
  for (const kind of ['notes', 'attachments', 'applications']) {
    const row = await submit(owner);
    await team.request(`/consoles/${row.id}`, 'PATCH', { status: 'account_approved' });
    const body = kind === 'notes' ? { body: 'A pending note' } : kind === 'attachments' ? file() : { name: 'Pending app' };
    const pending = await beginStreamedRequest(state, kind === 'applications' ? team : owner, `/consoles/${row.id}/${kind}`, 'POST', body);
    assert.equal((await team.request(`/consoles/${row.id}/archive`, 'POST', { archived: true })).status, 200);
    const result = await pending.finish();
    assert.equal(result.status, 409, kind); assert.equal(result.data.error.code, 'console_archived', kind);
    assert.equal((await owner.request(`/consoles/${row.id}`)).data[kind].length, 0, kind);
  }
});

test('minimal console submission accepts a public Google Play link or a private screenshot without invented account details', async t => {
  const { db, owner, other, team } = await workspace(t);
  const missing = await owner.request('/consoles', 'POST', { dealType: 'rent', contactMethod: 'telegram', contactValue: '@AureonClient' });
  assert.equal(missing.status, 422);
  assert.ok(missing.data.error.fields.submissionScreenshot);
  assert.ok(missing.data.error.fields.consoleUrl);
  assert.equal(db.prepare('SELECT COUNT(*) AS total FROM consoles').get().total, 0);
  const link = 'https://play.google.com/store/apps/developer?id=Sankaram+IT+Consultant+Services';
  const submitted = await owner.request('/consoles', 'POST', { dealType: 'rent', consoleUrl: link, contactMethod: 'telegram', contactValue: 'https://t.me/AureonClient' });
  assert.equal(submitted.status, 201, JSON.stringify(submitted.data));
  const row = submitted.data.console;
  assert.equal(row.googlePlayId, ''); assert.equal(row.accountEmail, ''); assert.equal(row.country, ''); assert.equal(row.accountType, null);
  assert.equal(row.contactMethod, 'telegram'); assert.equal(row.contactValue, '@AureonClient');
  assert.match(row.name, /^Google Play Console · /);
  const duplicate = await other.request('/consoles', 'POST', { dealType: 'purchase', consoleUrl: `${link.replaceAll('+', '%20')}&hl=en#apps` });
  assert.equal(duplicate.status, 409);
  const imageResult = await owner.request('/consoles', 'POST', { dealType: 'purchase', submissionScreenshot: file('Console homepage.png'), contactMethod: 'whatsapp', contactValue: '+380 (50) 123-45-67' });
  assert.equal(imageResult.status, 201, JSON.stringify(imageResult.data));
  const imageRow = imageResult.data.console;
  assert.equal(imageRow.consoleUrl, ''); assert.equal(imageRow.contactValue, '+380501234567');
  const detail = await team.request(`/consoles/${imageRow.id}`);
  assert.equal(detail.data.attachments.length, 1);
  const download = detail.data.attachments[0].downloadUrl.replace(/^\/api/, '');
  assert.deepEqual((await team.request(download)).bytes, png);
  assert.equal((await other.request(download)).status, 404);
  assert.equal((await owner.request(`/consoles/${imageRow.id}/submission`, 'PATCH', { createdDate: '2024-01-01', updatedAt: imageRow.updatedAt })).status, 200, 'The saved screenshot remains valid evidence when editing.');
  for (const override of [
    { submissionScreenshot: { name: 'Fake.png', mime: 'image/png', dataBase64: Buffer.from('not an image').toString('base64') } },
    { submissionScreenshot: { name: 'Document.pdf', mime: 'application/pdf', dataBase64: Buffer.from('%PDF-1.7\n%%EOF').toString('base64') } },
    { consoleUrl: 'https://example.com/store/apps/details?id=com.example' },
    { consoleUrl: 'https://play.google.com/store/apps/' }
  ]) assert.equal((await owner.request('/consoles', 'POST', { dealType: 'rent', ...override })).status, 422);
});

test('console collaboration contacts normalize valid channels and reject invalid values before saving', async t => {
  const { owner, team } = await workspace(t);
  for (const [contactMethod, contactValue] of [['email', 'missing-at'], ['whatsapp', '0501234567'], ['telegram', 'https://evil.example/AureonClient'], ['telegram', 'https://t.me/AureonClient?start=secret'], ['telegram', 'ab'], ['sms', '+380501234567']]) {
    const response = await owner.request('/consoles', 'POST', { dealType: 'rent', submissionScreenshot: file(), contactMethod, contactValue });
    assert.equal(response.status, 422, `${contactMethod}: ${contactValue}`);
  }
  const defaultContact = await owner.request('/consoles', 'POST', { dealType: 'rent', submissionScreenshot: file() });
  assert.equal(defaultContact.status, 201, JSON.stringify(defaultContact.data));
  assert.equal(defaultContact.data.console.contactValue, owner.user.email);
  assert.equal(defaultContact.data.console.accountEmail, '', 'A collaboration email is not the private Google account email.');
  const onBehalf = await team.request('/consoles', 'POST', { clientId: owner.user.id, dealType: 'rent', submissionScreenshot: file() });
  assert.equal(onBehalf.status, 201, JSON.stringify(onBehalf.data));
  assert.equal(onBehalf.data.console.contactValue, owner.user.email, 'A team-created submission defaults to the client email.');
});

test('profile photos persist across sessions, replace and remove atomically, and enforce private access', async t => {
  const {owner, other, team, db} = await workspace(t);
  const photo = {mime: 'image/png', dataBase64: png.toString('base64'), version: null};
  assert.equal((await owner.request('/profile/avatar', 'PUT', photo, {'X-CSRF-Token': 'wrong'})).status, 403);
  const uploaded = await owner.request('/profile/avatar', 'PUT', photo);
  assert.equal(uploaded.status, 200, JSON.stringify(uploaded.data));
  const first = uploaded.data.user;
  assert.ok(first.avatarVersion); assert.ok(first.avatarUrl.startsWith(`/api/users/${owner.user.id}/avatar?v=`));
  const downloaded = await owner.request(first.avatarUrl.replace('/api', ''));
  assert.equal(downloaded.status, 200); assert.deepEqual(downloaded.bytes, png);
  assert.equal(downloaded.headers.get('content-type'), 'image/png');
  assert.equal(downloaded.headers.get('cache-control'), 'private, no-store');
  assert.equal((await other.request(first.avatarUrl.replace('/api', ''))).status, 404);
  assert.deepEqual((await team.request(first.avatarUrl.replace('/api', ''))).bytes, png);
  assert.equal((await owner.request('/auth/session')).data.user.avatarUrl, first.avatarUrl);
  assert.equal((await owner.request('/dashboard')).data.user.avatarUrl, first.avatarUrl);
  assert.equal((await owner.request('/profile/avatar', 'PUT', photo)).status, 409);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM profile_avatars').get().n, 1);
  const replaced = await owner.request('/profile/avatar', 'PUT', {...photo, version: first.avatarVersion});
  assert.equal(replaced.status, 200); assert.notEqual(replaced.data.user.avatarVersion, first.avatarVersion);
  assert.equal((await owner.request('/profile/avatar', 'DELETE', {version: first.avatarVersion})).status, 409);
  const removed = await owner.request('/profile/avatar', 'DELETE', {version: replaced.data.user.avatarVersion});
  assert.equal(removed.status, 200); assert.equal(removed.data.user.avatarUrl, null);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM profile_avatars').get().n, 0);
  assert.equal((await owner.request(first.avatarUrl.replace('/api', ''))).status, 404);
});

test('invalid profile photos never replace the saved image and revoked upload sessions cannot commit', async t => {
  const state = await workspace(t); const {owner, db} = state;
  const original = (await owner.request('/profile/avatar', 'PUT', {mime: 'image/png', dataBase64: png.toString('base64'), version: null})).data.user;
  for (const body of [
    {mime: 'image/svg+xml', dataBase64: Buffer.from('<svg/>').toString('base64')},
    {mime: 'image/png', dataBase64: Buffer.from('not an image').toString('base64')},
    {mime: 'image/png', dataBase64: Buffer.alloc(524289).toString('base64')},
    {mime: 'image/png', dataBase64: png.toString('base64'), userId: 'somebody-else'}
  ]) {
    const result = await owner.request('/profile/avatar', 'PUT', {...body, version: original.avatarVersion});
    assert.equal(result.status, 422); assert.equal((await owner.request('/auth/session')).data.user.avatarVersion, original.avatarVersion);
  }
  const pending = await beginStreamedRequest(state, owner, '/profile/avatar', 'PUT', {mime: 'image/png', dataBase64: png.toString('base64'), version: original.avatarVersion});
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(owner.user.id);
  assert.equal((await pending.finish()).status, 401);
  assert.equal(db.prepare('SELECT avatar_version FROM users WHERE id=?').get(owner.user.id).avatar_version, original.avatarVersion);
});
