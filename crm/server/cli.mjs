import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { backup } from 'node:sqlite';
import { open, unlink } from 'node:fs/promises';
import { openStore, transaction, newId, nowIso, businessDate, activity } from './store.mjs';
import { hashPassword, email, text } from './security.mjs';

export const demoCredentials = Object.freeze([
  { role: 'team', name: 'Aureon Operations', email: 'team@aureon.demo', password: 'AureonTeamDemo!2026' },
  { role: 'client', name: 'Maya Reed', email: 'client@aureon.demo', password: 'AureonClientDemo!2026' },
  { role: 'client', name: 'Alex Morgan', email: 'partner@aureon.demo', password: 'AureonPartnerDemo!2026' }
]);

// A deterministic sample-format TRON address, generated locally; no network or wallet.
export function demoTronAddress() {
  const payload = Buffer.concat([Buffer.from([0x41]), createHash('sha256').update('Aureon local demo address').digest().subarray(0, 20)]);
  const checksum = createHash('sha256').update(createHash('sha256').update(payload).digest()).digest().subarray(0, 4);
  let value = BigInt(`0x${Buffer.concat([payload, checksum]).toString('hex')}`);
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let result = '';
  while (value) { result = alphabet[Number(value % 58n)] + result; value /= 58n; }
  return result;
}

export async function createTeam(db, { name, email: address, password }) {
  const normalizedEmail = email(address);
  const normalizedName = text(name || 'Aureon Team', 'name', 100, true);
  if (typeof password !== 'string' || password.length < 10 || password.length > 128) throw new Error('Set AUREON_TEAM_PASSWORD to a password between 10 and 128 characters.');
  if (db.prepare('SELECT id FROM users WHERE email=?').get(normalizedEmail)) throw new Error('This email already exists. Use a different team email.');
  const id = newId();
  const passwordHash = await hashPassword(password);
  db.prepare('INSERT INTO users (id,role,name,email,password_hash,created_at) VALUES (?,?,?,?,?,?)').run(id, 'team', normalizedName, normalizedEmail, passwordHash, nowIso());
  return id;
}

export async function backupDatabase(db, destination) {
  if (!destination) throw new Error('Choose a backup destination with --output PATH.');
  const filename = resolve(destination);
  // Exclusive creation keeps a mistyped path from replacing an existing backup.
  const file = await open(filename, 'wx', 0o600);
  await file.close();
  try { await backup(db, filename); }
  catch (error) { await unlink(filename).catch(() => {}); throw error; }
  return filename;
}

export async function resetPassword(db, address, password) {
  const user = db.prepare('SELECT id,is_demo FROM users WHERE email=?').get(email(address));
  if (!user) throw new Error('No account exists for this email.');
  if (user.is_demo) throw new Error('Demo account passwords cannot be changed.');
  if (typeof password !== 'string' || password.length < 10 || password.length > 128) throw new Error('Set AUREON_RESET_PASSWORD to a password between 10 and 128 characters.');
  const hash = await hashPassword(password);
  transaction(db, () => {
    db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hash, user.id);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
  });
}

export async function seedDemo(db) {
  if (db.prepare('SELECT COUNT(*) AS count FROM users').get().count) throw new Error('Demo seeding requires an empty database. Use AUREON_DB_PATH with a separate demo database.');
  const users = await Promise.all(demoCredentials.map(async entry => ({ ...entry, id: newId(), hash: await hashPassword(entry.password) })));
  const day = offset => { const value = new Date(`${businessDate()}T12:00:00.000Z`); value.setUTCDate(value.getUTCDate() - offset); return value.toISOString().slice(0, 10); };
  const stamp = offset => `${day(offset)}T12:00:00.000Z`;
  transaction(db, () => {
    users.forEach(user => db.prepare('INSERT INTO users (id,role,name,email,password_hash,payment_method,usdt_address,paypal_email,is_demo,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(user.id, user.role, user.name, user.email, user.hash, user.role === 'client' ? 'usdt_trc20' : null, user.role === 'client' ? demoTronAddress() : '', user.role === 'client' ? 'sample-recipient@example.com' : '', 1, stamp(70)));
    const [team, client, partner] = users;
    const consoleNames = ['Northstar Games', 'Blue Pine Studio', 'Atlas Mobile', 'Riverlight Apps', 'Orbit Interactive', 'Summit Digital', 'Harbor Publishing', 'Cedar Mobile'];
    const consoles = consoleNames.map((name, index) => ({ id: newId(), name, clientId: index < 6 ? client.id : partner.id,
      status: index < 4 ? 'account_approved' : index === 7 ? 'account_rejected' : 'account_review' }));
    consoles.forEach((row, index) => {
      db.prepare('INSERT INTO consoles (id,client_id,name,google_play_id,console_url,account_email,country,account_type,created_date,deal_type,status,price_cents,price_period,review_note,submitted_at,reviewed_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(row.id, row.clientId, row.name, `DEMO-${1000 + index}`, '', `console${index + 1}@example.com`, index % 2 ? 'Portugal' : 'United Kingdom', index % 2 ? 'organization' : 'personal', day(180 + index * 20), index === 3 ? 'purchase' : 'rent', row.status, row.status === 'account_approved' ? 8000 : null, index === 3 ? 'once' : 'weekly', row.status === 'account_rejected' ? 'Sample review: please confirm the account information.' : '', stamp(24 - index), row.status === 'account_review' ? null : stamp(20 - index), stamp(4));
      activity(db, row.clientId, row.id, team.id, 'console_created', `Demo: ${row.name} submitted for account review.`);
    });
    ['Pocket Trails', 'Focus Garden', 'Daily Compass', 'Cloud Notes'].forEach((name, index) => {
      db.prepare('INSERT INTO applications VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(newId(), consoles[index].id, name, `com.aureon.demo${index + 1}`, '', index === 3 ? '1.0.0' : '1.2.0', index === 3 ? 'app_moderation' : 'app_live', day(17 - index), index === 3 ? null : day(12 - index), index === 3 ? null : day(5), null, 'Sample application record. No store publication was performed.', stamp(18 - index), stamp(5));
    });
    [580, 320, 260, 100].forEach((amount, index) => {
      const row = consoles[index % 3];
      const method = index === 3 ? 'paypal' : 'usdt_trc20';
      db.prepare('INSERT INTO payments VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(newId(), row.id, client.id, amount * 1e6, method === 'paypal' ? 'USD' : 'USDT', method, method === 'paypal' ? 'sample-recipient@example.com' : demoTronAddress(), 'paid', day(10 - index * 2), day(10 - index * 2), `DEMO-RECORD-${index + 1}`, 'Sample bookkeeping entry. No money was transferred.', stamp(12 - index * 2), stamp(10 - index * 2));
      activity(db, row.clientId, row.id, team.id, 'payment_created', `Demo: a ${amount} payment record was added. No transfer occurred.`);
    });
    [{ amount: 80, method: 'usdt_trc20', currency: 'USDT', days: 3 }, { amount: 160, method: 'paypal', currency: 'USD', days: 7 }].forEach((entry, index) => {
      const row = consoles[index];
      db.prepare('INSERT INTO payments VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(newId(), row.id, client.id, entry.amount * 1e6, entry.currency, entry.method, entry.method === 'paypal' ? 'sample-recipient@example.com' : demoTronAddress(), 'pending', day(-entry.days), null, '', 'Sample scheduled bookkeeping entry. No money will be transferred automatically.', stamp(1), stamp(1));
      activity(db, row.clientId, row.id, team.id, 'payment_created', `Demo: a ${entry.amount} ${entry.currency} payment record was scheduled. No transfer occurred.`);
    });
    db.prepare('INSERT INTO notes VALUES (?,?,?,?,?)').run(newId(), consoles[0].id, team.id, 'This is a sample shared note. Account review and app moderation are tracked separately.', stamp(3));
  });
  return demoCredentials;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [command, ...args] = process.argv.slice(2);
  const flag = key => { const index = args.indexOf(key); return index >= 0 ? args[index + 1] : undefined; };
  const db = openStore();
  try {
    if (command === 'create-team') {
      await createTeam(db, { email: flag('--email'), name: flag('--name'), password: process.env.AUREON_TEAM_PASSWORD });
      console.log('Team account created. Sign in using the configured email and password.');
    } else if (command === 'backup') {
      console.log(`Database backup saved: ${await backupDatabase(db, flag('--output'))}`);
    } else if (command === 'reset-password') {
      await resetPassword(db, flag('--email'), process.env.AUREON_RESET_PASSWORD);
      console.log('Password reset. All existing sessions for this account have been revoked.');
    } else if (command === 'seed-demo') {
      await seedDemo(db);
      console.log('Explicit local demo created: 2 clients, 8 consoles, 3 live apps, paid records totalling 1260, and scheduled records of 80 USDT + 160 USD. No transfers occurred.');
      demoCredentials.forEach(entry => console.log(`${entry.role}: ${entry.email} / ${entry.password}`));
    } else throw new Error('Usage: create-team --email EMAIL --name NAME | reset-password --email EMAIL | backup --output PATH | seed-demo');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
  finally { db.close(); }
}
