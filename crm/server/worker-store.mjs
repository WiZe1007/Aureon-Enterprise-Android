import { avatarFields } from './avatar-data.mjs';
export const nowIso = () => new Date().toISOString();
export const newId = () => crypto.randomUUID();
export function businessDate(value = new Date(), timeZone = 'Europe/Kyiv') {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value);
  const part = name => parts.find(item => item.type === name).value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
export async function transaction(db, callback) { return db.transaction(callback); }
export async function activity(db, clientId, consoleId, actorId, kind, message) {
  await (db.prepare('INSERT INTO activity VALUES (?, ?, ?, ?, ?, ?, ?)').run(newId(), clientId, consoleId, actorId, kind, message, nowIso()));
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

export async function listActivity(db, where = '', args = []) {
  return (await db.prepare(`SELECT a.*, u.name AS actor_name FROM activity a JOIN users u ON u.id = a.actor_id ${where} ORDER BY a.created_at DESC, a.rowid DESC LIMIT 100`).all(...args))
    .map(row => ({ id: row.id, consoleId: row.console_id, actorName: row.actor_name, kind: row.kind, message: row.message, createdAt: row.created_at }));
}

export async function listNotes(db, consoleId) {
  return (await db.prepare('SELECT n.*, u.name AS author_name, u.role AS author_role FROM notes n JOIN users u ON u.id = n.author_id WHERE n.console_id = ? ORDER BY n.created_at, n.rowid').all(consoleId))
    .map(row => ({ id: row.id, consoleId: row.console_id, authorId: row.author_id, authorName: row.author_name,
      authorRole: row.author_role, body: row.body, createdAt: row.created_at }));
}

export async function listAttachments(db, consoleId) {
  return (await db.prepare('SELECT a.id,a.console_id,a.author_id,a.name,a.mime,a.size,a.created_at,u.name AS author_name FROM attachments a JOIN users u ON u.id=a.author_id WHERE a.console_id=? ORDER BY a.created_at DESC,a.rowid DESC').all(consoleId))
    .map(row => ({ id: row.id, name: row.name, mime: row.mime, size: row.size, authorId: row.author_id,
      authorName: row.author_name, createdAt: row.created_at, downloadUrl: `/api/attachments/${row.id}/download` }));
}

export function notificationScope(user) {
  return { sql: `a.actor_id <> ?${user.role === 'team' ? '' : ' AND a.client_id = ?'}`,
    args: user.role === 'team' ? [user.id] : [user.id, user.id] };
}

export async function notifications(db, user) {
  const scope = notificationScope(user);
  const rows = (await db.prepare(`SELECT a.*,u.name AS actor_name,r.read_at FROM activity a JOIN users u ON u.id=a.actor_id LEFT JOIN notification_reads r ON r.activity_id=a.id AND r.user_id=? WHERE ${scope.sql} ORDER BY a.created_at DESC,a.rowid DESC LIMIT 100`).all(user.id, ...scope.args));
  const unreadCount = (await db.prepare(`SELECT COUNT(*) AS count FROM activity a LEFT JOIN notification_reads r ON r.activity_id=a.id AND r.user_id=? WHERE ${scope.sql} AND r.read_at IS NULL`).get(user.id, ...scope.args)).count;
  return { notifications: rows.map(row => ({ id: row.id, consoleId: row.console_id, actorName: row.actor_name,
    kind: row.kind, message: row.message, createdAt: row.created_at, readAt: row.read_at || null })), unreadCount };
}
