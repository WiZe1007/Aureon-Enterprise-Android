import assert from 'node:assert/strict';

// Exercise the same externally visible account-access rules on both runtimes.
export function clientAccessCases(test, label, fixture, {teamPassword, clientPassword}) {
  const update = (client, id, body, extra = {}) => client.request(`/api/clients/${id}/access`, {method: 'PATCH', body, ...extra});
  const nextPassword = 'UpdatedClientPassword!2026';
  const assertStatus = (result, status) => {
    assert.equal(result.status, status, JSON.stringify(result.body));
    return result.body;
  };

  test(`${label}: team can change client email and password, revoke all client sessions and preserve account ownership`, async t => {
    const f = await fixture(t);
    const alice = f.client(), anotherSession = f.client(), bob = f.client(), team = f.client();
    await alice.register('alice@example.com'); await anotherSession.login('alice@example.com', clientPassword);
    await bob.register('bob@example.com'); await team.login();
    const record = await f.submitConsole(alice);
    const id = alice.user.id;
    const before = await f.readUser(id);
    const result = assertStatus(await update(team, id, {email: '  New.Alice@EXAMPLE.com  ', newPassword: nextPassword, currentPassword: teamPassword}), 200);
    assert.equal(result.client.id, id);
    assert.equal(result.client.email, 'new.alice@example.com');
    assert.equal(result.client.role, 'client');
    assert.equal(result.sessionsRevoked, true);
    assert.equal(result.client.passwordHash, undefined);
    assert.equal(result.client.password_hash, undefined);
    assert.equal(await f.sessionCount(id), 0);
    assert.notEqual((await f.readUser(id)).password_hash, before.password_hash);
    assertStatus(await alice.request('/api/dashboard'), 401);
    assertStatus(await anotherSession.request('/api/dashboard'), 401);
    assertStatus(await bob.request('/api/dashboard'), 200);
    assertStatus(await team.request('/api/dashboard'), 200);
    assertStatus(await f.client().request('/api/auth/login', {method: 'POST', body: {email: 'alice@example.com', password: clientPassword}}), 401);
    assertStatus(await f.client().request('/api/auth/login', {method: 'POST', body: {email: 'new.alice@example.com', password: clientPassword}}), 401);
    const replacement = f.client(); await replacement.login('new.alice@example.com', nextPassword);
    const dashboard = assertStatus(await replacement.request('/api/dashboard'), 200);
    assert.equal(dashboard.consoles[0].id, record.id);
    assert.equal(dashboard.consoles[0].accountEmail, record.accountEmail);
    const events = await f.audit(id);
    assert.equal(events.length, 1);
    assert.equal(events[0].actor_id, team.user.id);
    assert.equal(events[0].console_id, null);
    assert.doesNotMatch(JSON.stringify(events), /UpdatedClientPassword|New\.Alice|new\.alice|password_hash|scrypt:/i);
  });

  test(`${label}: email-only and password-only changes each revoke sessions and keep the other credential`, async t => {
    const f = await fixture(t);
    const owner = f.client(), team = f.client(); await owner.register(); await team.login();
    const id = owner.user.id, originalHash = (await f.readUser(id)).password_hash;
    assertStatus(await update(team, id, {email: 'changed@example.com', currentPassword: teamPassword}), 200);
    assert.equal((await f.readUser(id)).password_hash, originalHash);
    assertStatus(await owner.request('/api/dashboard'), 401);
    await owner.login('changed@example.com', clientPassword);
    assertStatus(await update(team, id, {newPassword: nextPassword, currentPassword: teamPassword}), 200);
    assert.equal((await f.readUser(id)).email, 'changed@example.com');
    assertStatus(await owner.request('/api/dashboard'), 401);
    await owner.login('changed@example.com', nextPassword);
    assert.equal((await f.audit(id)).length, 2);
  });

  test(`${label}: failed access edits leave credentials and sessions unchanged`, async t => {
    const f = await fixture(t);
    const owner = f.client(), other = f.client(), team = f.client();
    await owner.register(); await other.register('taken@example.com'); await team.login();
    const id = owner.user.id, before = await f.readUser(id), sessions = await f.sessionCount(id);
    const attempts = [
      [{email: 'bad-email', currentPassword: teamPassword}, 422],
      [{email: 'TAKEN@example.com', currentPassword: teamPassword}, 409],
      [{newPassword: 'short', currentPassword: teamPassword}, 422],
      [{email: 'changed@example.com', currentPassword: 'WrongAdminPassword!2026'}, 422],
      [{email: 'CLIENT@example.com', currentPassword: teamPassword}, 422],
      [{email: 'changed@example.com', currentPassword: teamPassword, role: 'team'}, 422],
      [{email: 'changed@example.com'}, 422]
    ];
    for (const [body, status] of attempts) assertStatus(await update(team, id, body), status);
    assert.deepEqual(await f.readUser(id), before);
    assert.equal(await f.sessionCount(id), sessions);
    assert.equal((await f.audit(id)).length, 0);
    assertStatus(await owner.request('/api/dashboard'), 200);
  });

  test(`${label}: access management is team-only, client-only, CSRF-protected and unavailable for demo targets`, async t => {
    const f = await fixture(t);
    const owner = f.client(), other = f.client(), team = f.client();
    await owner.register(); await other.register('other@example.com'); await team.login();
    const id = owner.user.id, body = {email: 'changed@example.com', currentPassword: teamPassword};
    assertStatus(await update(f.client(), id, body), 401);
    assertStatus(await update(owner, id, body), 403);
    assertStatus(await update(other, id, body), 403);
    assertStatus(await update(team, id, body, {csrf: false}), 403);
    assertStatus(await update(team, id, body, {headers: {Origin: 'https://untrusted.example'}}), 403);
    assertStatus(await update(team, team.user.id, body), 404);
    assertStatus(await update(team, 'missing-client', body), 404);
    await f.markDemo(id);
    assertStatus(await update(team, id, body), 403);
    assert.equal((await f.readUser(id)).email, 'client@example.com');
    assert.equal((await f.audit(id)).length, 0);
  });

  test(`${label}: repeated wrong administrator passwords are rate-limited without changing the client`, async t => {
    const f = await fixture(t);
    const owner = f.client(), team = f.client(); await owner.register(); await team.login();
    const id = owner.user.id, before = await f.readUser(id);
    const body = {email: 'changed@example.com', currentPassword: 'WrongAdminPassword!2026'};
    for (let i = 0; i < 8; i++) assertStatus(await update(team, id, body), 422);
    assertStatus(await update(team, id, {email: 'changed@example.com', currentPassword: teamPassword}), 429);
    assert.deepEqual(await f.readUser(id), before);
    assert.equal((await f.audit(id)).length, 0);
  });
}
