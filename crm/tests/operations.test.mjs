import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm, stat} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {openStore} from '../server/store.mjs';
import {backupDatabase, createTeam, resetPassword, seedDemo} from '../server/cli.mjs';
import {verifyPassword} from '../server/security.mjs';

test('database backup captures committed WAL records and refuses to replace an existing file', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'aureon-backup-'));
  const db = openStore(join(directory, 'source.sqlite'));
  t.after(async () => { db.close(); await rm(directory, {recursive: true, force: true}); });
  await createTeam(db, {email: 'team@example.com', name: 'Aureon Team', password: 'OperationsPassword!2026'});
  const destination = join(directory, 'snapshot.sqlite');
  await backupDatabase(db, destination);
  const copy = new DatabaseSync(destination, {readOnly: true});
  try { assert.equal(copy.prepare('SELECT name FROM users').get().name, 'Aureon Team'); }
  finally { copy.close(); }
  const before = await readFile(destination);
  await assert.rejects(backupDatabase(db, destination), {code: 'EEXIST'});
  assert.deepEqual(await readFile(destination), before);
  assert.equal((await stat(destination)).mode & 0o077, 0);
});

test('operator password recovery rehashes credentials and revokes all existing sessions', async t => {
  const db = openStore(':memory:');
  t.after(() => db.close());
  const id = await createTeam(db, {email: 'team@example.com', name: 'Team', password: 'OriginalPassword!2026'});
  db.prepare('INSERT INTO sessions VALUES (?,?,?,?,?)').run('test-cookie-hash', 'test-csrf', id, Date.now() + 60000, Date.now());
  await assert.rejects(resetPassword(db, 'team@example.com', 'short'));
  await resetPassword(db, 'team@example.com', 'RecoveredPassword!2026');
  const stored = db.prepare('SELECT password_hash FROM users WHERE id=?').get(id).password_hash;
  assert.equal(await verifyPassword('RecoveredPassword!2026', stored), true);
  assert.equal(await verifyPassword('OriginalPassword!2026', stored), false);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM sessions WHERE user_id=?').get(id).count, 0);
});

test('demo seeding remains compatible with schema migrations', async t => {
  const db = openStore(':memory:');
  t.after(() => db.close());
  await seedDemo(db);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM consoles').get().count, 8);
  await assert.rejects(resetPassword(db, 'team@aureon.demo', 'NewDemoPassword!2026'), /Demo account/);
});
