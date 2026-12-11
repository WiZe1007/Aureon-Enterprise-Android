import { avatarFields } from './avatar-data.mjs';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

export const defaultDbPath = resolve(import.meta.dirname, '../data/aureon.sqlite');
export const nowIso = () => new Date().toISOString();
export const newId = () => randomUUID();
export function businessDate(value = new Date(), timeZone = process.env.AUREON_TIME_ZONE || 'Europe/Kyiv') {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value);
  const part = name => parts.find(item => item.type === name).value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function openStore(filename = process.env.AUREON_DB_PATH || defaultDbPath) {
  if (filename !== ':memory:') mkdirSync(dirname(resolve(filename)), { recursive: true });
  const db = new DatabaseSync(filename);
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (version > 4) { db.close(); throw new Error('This database requires a newer Aureon CRM server.'); }
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, role TEXT NOT NULL CHECK(role IN ('client','team')),
      name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT NOT NULL,
      payment_method TEXT CHECK(payment_method IN ('usdt_trc20','paypal')),
      usdt_address TEXT NOT NULL DEFAULT '', paypal_email TEXT NOT NULL DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (
      cookie_hash TEXT PRIMARY KEY, csrf_token TEXT NOT NULL, user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
    CREATE TABLE IF NOT EXISTS consoles (
      id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL,
      google_play_id TEXT NOT NULL DEFAULT '', console_url TEXT NOT NULL DEFAULT '',
      account_email TEXT NOT NULL, country TEXT NOT NULL, account_type TEXT NOT NULL CHECK(account_type IN ('personal','organization')),
      created_date TEXT, deal_type TEXT NOT NULL CHECK(deal_type IN ('rent','purchase')),
      status TEXT NOT NULL CHECK(status IN ('account_review','account_approved','account_rejected')),
      price_cents INTEGER CHECK(price_cents >= 0), price_period TEXT NOT NULL CHECK(price_period IN ('once','weekly','monthly')),
      review_note TEXT NOT NULL DEFAULT '', submitted_at TEXT NOT NULL, reviewed_at TEXT, updated_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS consoles_client ON consoles(client_id);
    CREATE TABLE IF NOT EXISTS applications (
      id TEXT PRIMARY KEY, console_id TEXT NOT NULL REFERENCES consoles(id) ON DELETE CASCADE,
      name TEXT NOT NULL, package_name TEXT NOT NULL DEFAULT '', store_url TEXT NOT NULL DEFAULT '',
      version TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK(status IN ('app_preparing','app_moderation','app_live','app_rejected','app_banned')),
      review_date TEXT, live_date TEXT, update_date TEXT, banned_date TEXT,
      review_note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS applications_console ON applications(console_id);
    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY, console_id TEXT NOT NULL REFERENCES consoles(id), client_id TEXT NOT NULL REFERENCES users(id),
      amount_units INTEGER NOT NULL CHECK(amount_units > 0), currency TEXT NOT NULL CHECK(currency IN ('USDT','USD')),
      method TEXT NOT NULL CHECK(method IN ('usdt_trc20','paypal')), recipient TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('pending','paid','cancelled')),
      due_date TEXT, paid_date TEXT, reference TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS payments_client ON payments(client_id);
    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY, console_id TEXT NOT NULL REFERENCES consoles(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES users(id), body TEXT NOT NULL, created_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS notes_console ON notes(console_id);
    CREATE TABLE IF NOT EXISTS activity (
      id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES users(id), console_id TEXT REFERENCES consoles(id) ON DELETE CASCADE,
      actor_id TEXT NOT NULL REFERENCES users(id), kind TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS activity_client ON activity(client_id, created_at);
  `);
  transaction(db, () => {
    if (!db.prepare('PRAGMA table_info(users)').all().some(column => column.name === 'avatar_version')) db.exec('ALTER TABLE users ADD COLUMN avatar_version TEXT');
    db.exec(`CREATE TABLE IF NOT EXISTS profile_avatars (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, mime TEXT NOT NULL CHECK(mime IN ('image/png','image/jpeg','image/webp')), size INTEGER NOT NULL CHECK(size > 0 AND size <= 524288), contents BLOB NOT NULL, updated_at TEXT NOT NULL) STRICT;`);
    if (!db.prepare('PRAGMA table_info(consoles)').all().some(column => column.name === 'archived_at')) db.exec('ALTER TABLE consoles ADD COLUMN archived_at TEXT');
    if (!db.prepare('PRAGMA table_info(consoles)').all().some(column => column.name === 'account_type_provided')) db.exec('ALTER TABLE consoles ADD COLUMN account_type_provided INTEGER NOT NULL DEFAULT 1 CHECK(account_type_provided IN (0,1))');
    for (const column of ['contact_method', 'contact_value']) if (!db.prepare('PRAGMA table_info(consoles)').all().some(item => item.name === column)) db.exec(`ALTER TABLE consoles ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
    db.exec(`
      CREATE TABLE IF NOT EXISTS attachments (
        id TEXT PRIMARY KEY, console_id TEXT NOT NULL REFERENCES consoles(id) ON DELETE CASCADE,
        author_id TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL,
        mime TEXT NOT NULL, size INTEGER NOT NULL CHECK(size > 0 AND size <= 5242880),
        contents BLOB NOT NULL, created_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS attachments_console ON attachments(console_id);
      CREATE TABLE IF NOT EXISTS notification_reads (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        activity_id TEXT NOT NULL REFERENCES activity(id) ON DELETE CASCADE,
        read_at TEXT NOT NULL, PRIMARY KEY(user_id, activity_id)
      ) STRICT;
      PRAGMA user_version = 4;
    `);
  });
  return db;
}

export function transaction(db, callback) {
  db.exec('BEGIN IMMEDIATE');
  try { const result = callback(); db.exec('COMMIT'); return result; }
  catch (error) { db.exec('ROLLBACK'); throw error; }
}

export function activity(db, clientId, consoleId, actorId, kind, message) {
  db.prepare('INSERT INTO activity VALUES (?, ?, ?, ?, ?, ?, ?)').run(newId(), clientId, consoleId, actorId, kind, message, nowIso());
}

export function publicUser(row) {
  if (!row) return null;
  return { ...avatarFields(row), id: row.id, role: row.role, name: row.name, email: row.email, paymentMethod: row.payment_method,
    usdtAddress: row.usdt_address, paypalEmail: row.paypal_email, isDemo: Boolean(row.is_demo), createdAt: row.created_at };
}

export function publicConsole(row) {
  return { id: row.id, clientId: row.client_id, name: row.name, googlePlayId: row.google_play_id,
    consoleUrl: row.console_url, contactMethod: row.contact_method || '', contactValue: row.contact_value || '', accountEmail: row.account_email, country: row.country, accountType: row.account_type_provided === 0 ? null : row.account_type,
    createdDate: row.created_date, dealType: row.deal_type, status: row.status,
    price: row.price_cents === null ? null : row.price_cents / 100, pricePeriod: row.price_period,
    reviewNote: row.review_note, submittedAt: row.submitted_at, reviewedAt: row.reviewed_at, updatedAt: row.updated_at,
    archivedAt: row.archived_at || null };
}

export function publicApplication(row) {
  return { id: row.id, consoleId: row.console_id, name: row.name, packageName: row.package_name,
    storeUrl: row.store_url, version: row.version, status: row.status, reviewDate: row.review_date,
    liveDate: row.live_date, updateDate: row.update_date, bannedDate: row.banned_date,
    reviewNote: row.review_note, createdAt: row.created_at, updatedAt: row.updated_at };
}

export function publicPayment(row) {
  return { id: row.id, consoleId: row.console_id, clientId: row.client_id, amount: row.amount_units / 1e6,
    currency: row.currency, method: row.method, recipient: row.recipient, status: row.status,
    dueDate: row.due_date, paidDate: row.paid_date, reference: row.reference, note: row.note,
    createdAt: row.created_at, updatedAt: row.updated_at };
}

export function listActivity(db, where = '', args = []) {
  return db.prepare(`SELECT a.*, u.name AS actor_name FROM activity a JOIN users u ON u.id = a.actor_id ${where} ORDER BY a.created_at DESC, a.rowid DESC LIMIT 100`).all(...args)
    .map(row => ({ id: row.id, consoleId: row.console_id, actorName: row.actor_name, kind: row.kind, message: row.message, createdAt: row.created_at }));
}

export function listNotes(db, consoleId) {
  return db.prepare('SELECT n.*, u.name AS author_name, u.role AS author_role FROM notes n JOIN users u ON u.id = n.author_id WHERE n.console_id = ? ORDER BY n.created_at, n.rowid').all(consoleId)
    .map(row => ({ id: row.id, consoleId: row.console_id, authorId: row.author_id, authorName: row.author_name,
      authorRole: row.author_role, body: row.body, createdAt: row.created_at }));
}

export function listAttachments(db, consoleId) {
  return db.prepare('SELECT a.id,a.console_id,a.author_id,a.name,a.mime,a.size,a.created_at,u.name AS author_name FROM attachments a JOIN users u ON u.id=a.author_id WHERE a.console_id=? ORDER BY a.created_at DESC,a.rowid DESC').all(consoleId)
    .map(row => ({ id: row.id, name: row.name, mime: row.mime, size: row.size, authorId: row.author_id,
      authorName: row.author_name, createdAt: row.created_at, downloadUrl: `/api/attachments/${row.id}/download` }));
}

export function notificationScope(user) {
  return { sql: `a.actor_id <> ?${user.role === 'team' ? '' : ' AND a.client_id = ?'}`,
    args: user.role === 'team' ? [user.id] : [user.id, user.id] };
}

export function notifications(db, user) {
  const scope = notificationScope(user);
  const rows = db.prepare(`SELECT a.*,u.name AS actor_name,r.read_at FROM activity a JOIN users u ON u.id=a.actor_id LEFT JOIN notification_reads r ON r.activity_id=a.id AND r.user_id=? WHERE ${scope.sql} ORDER BY a.created_at DESC,a.rowid DESC LIMIT 100`).all(user.id, ...scope.args);
  const unreadCount = db.prepare(`SELECT COUNT(*) AS count FROM activity a LEFT JOIN notification_reads r ON r.activity_id=a.id AND r.user_id=? WHERE ${scope.sql} AND r.read_at IS NULL`).get(user.id, ...scope.args).count;
  return { notifications: rows.map(row => ({ id: row.id, consoleId: row.console_id, actorName: row.actor_name,
    kind: row.kind, message: row.message, createdAt: row.created_at, readAt: row.read_at || null })), unreadCount };
}
