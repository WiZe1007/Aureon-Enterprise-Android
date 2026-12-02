import { sql } from 'drizzle-orm';
import { sqliteTable, text, integer, customType, index, primaryKey, check } from 'drizzle-orm/sqlite-core';

// Initial migration remains the DDL authority, including STRICT tables.
// A custom text type preserves the case-insensitive email uniqueness rule.
const nocaseText = customType<{ data: string }>({ dataType: () => 'text COLLATE NOCASE' });

export const users = sqliteTable("users", {
  id: text("id").primaryKey().notNull(),
  role: text("role").notNull(),
  name: text("name").notNull(),
  email: nocaseText("email").notNull().unique("users_email_unique"),
  passwordHash: text("password_hash").notNull(),
  paymentMethod: text("payment_method"),
  usdtAddress: text("usdt_address").notNull().default(""),
  paypalEmail: text("paypal_email").notNull().default(""),
  isDemo: integer("is_demo").notNull().default(0),
  createdAt: text("created_at").notNull(),
}, (table) => [
  check("users_check_1", sql`role IN ('client','team')`),
  check("users_check_2", sql`payment_method IN ('usdt_trc20','paypal')`),
]);

export const sessions = sqliteTable("sessions", {
  cookieHash: text("cookie_hash").primaryKey().notNull(),
  csrfToken: text("csrf_token").notNull(),
  userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
  expiresAt: integer("expires_at").notNull(),
  createdAt: integer("created_at").notNull(),
}, (table) => [
  index("sessions_expiry").on(table.expiresAt),
]);

export const consoles = sqliteTable("consoles", {
  id: text("id").primaryKey().notNull(),
  clientId: text("client_id").notNull().references(() => users.id),
  name: text("name").notNull(),
  googlePlayId: text("google_play_id").notNull().default(""),
  consoleUrl: text("console_url").notNull().default(""),
  accountEmail: text("account_email").notNull(),
  country: text("country").notNull(),
  accountType: text("account_type").notNull(),
  createdDate: text("created_date"),
  dealType: text("deal_type").notNull(),
  status: text("status").notNull(),
  priceCents: integer("price_cents"),
  pricePeriod: text("price_period").notNull(),
  reviewNote: text("review_note").notNull().default(""),
  submittedAt: text("submitted_at").notNull(),
  reviewedAt: text("reviewed_at"),
  updatedAt: text("updated_at").notNull(),
  archivedAt: text("archived_at"),
}, (table) => [
  index("consoles_client").on(table.clientId),
  check("consoles_check_1", sql`account_type IN ('personal','organization')`),
  check("consoles_check_2", sql`deal_type IN ('rent','purchase')`),
  check("consoles_check_3", sql`status IN ('account_review','account_approved','account_rejected')`),
  check("consoles_check_4", sql`price_cents >= 0`),
  check("consoles_check_5", sql`price_period IN ('once','weekly','monthly')`),
]);

export const applications = sqliteTable("applications", {
  id: text("id").primaryKey().notNull(),
  consoleId: text("console_id").notNull().references(() => consoles.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  packageName: text("package_name").notNull().default(""),
  storeUrl: text("store_url").notNull().default(""),
  version: text("version").notNull().default(""),
  status: text("status").notNull(),
  reviewDate: text("review_date"),
  liveDate: text("live_date"),
  updateDate: text("update_date"),
  bannedDate: text("banned_date"),
  reviewNote: text("review_note").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("applications_console").on(table.consoleId),
  check("applications_check_1", sql`status IN ('app_preparing','app_moderation','app_live','app_rejected','app_banned')`),
]);

export const payments = sqliteTable("payments", {
  id: text("id").primaryKey().notNull(),
  consoleId: text("console_id").notNull().references(() => consoles.id),
  clientId: text("client_id").notNull().references(() => users.id),
  amountUnits: integer("amount_units").notNull(),
  currency: text("currency").notNull(),
  method: text("method").notNull(),
  recipient: text("recipient").notNull(),
  status: text("status").notNull(),
  dueDate: text("due_date"),
  paidDate: text("paid_date"),
  reference: text("reference").notNull().default(""),
  note: text("note").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("payments_client").on(table.clientId),
  check("payments_check_1", sql`amount_units > 0`),
  check("payments_check_2", sql`currency IN ('USDT','USD')`),
  check("payments_check_3", sql`method IN ('usdt_trc20','paypal')`),
  check("payments_check_4", sql`status IN ('pending','paid','cancelled')`),
]);

export const notes = sqliteTable("notes", {
  id: text("id").primaryKey().notNull(),
  consoleId: text("console_id").notNull().references(() => consoles.id, { onDelete: "cascade" }),
  authorId: text("author_id").notNull().references(() => users.id),
  body: text("body").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("notes_console").on(table.consoleId),
]);

export const activity = sqliteTable("activity", {
  id: text("id").primaryKey().notNull(),
  clientId: text("client_id").notNull().references(() => users.id),
  consoleId: text("console_id").references(() => consoles.id, { onDelete: "cascade" }),
  actorId: text("actor_id").notNull().references(() => users.id),
  kind: text("kind").notNull(),
  message: text("message").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("activity_client").on(table.clientId, table.createdAt),
]);

export const attachments = sqliteTable("attachments", {
  id: text("id").primaryKey().notNull(),
  consoleId: text("console_id").notNull().references(() => consoles.id, { onDelete: "cascade" }),
  authorId: text("author_id").notNull().references(() => users.id),
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  objectKey: text("object_key").notNull().unique("attachments_object_key_unique"),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("attachments_console").on(table.consoleId),
  check("attachments_check_1", sql`size > 0 AND size <= 5242880`),
]);

export const notificationReads = sqliteTable("notification_reads", {
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  activityId: text("activity_id").notNull().references(() => activity.id, { onDelete: "cascade" }),
  readAt: text("read_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.userId, table.activityId] }),
]);

export const crmRevision = sqliteTable("crm_revision", {
  id: integer("id").primaryKey(),
  version: integer("version").notNull().default(0),
}, (table) => [
  check("crm_revision_check_1", sql`id=1`),
]);

export const crmTransactionGuard = sqliteTable("crm_transaction_guard", {
  id: integer("id").primaryKey(),
  valid: integer("valid").notNull(),
}, (table) => [
  check("crm_transaction_guard_check_1", sql`id=1`),
  check("crm_revision_matches", sql`valid=1`),
]);

export const rateLimits = sqliteTable("rate_limits", {
  key: text("key").primaryKey().notNull(),
  hits: integer("hits").notNull(),
  expiresAt: integer("expires_at").notNull(),
}, (table) => [
  index("rate_limits_expiry").on(table.expiresAt),
]);

export const teamSetup = sqliteTable("team_setup", {
  id: integer("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id),
  completedAt: text("completed_at").notNull(),
}, (table) => [
  check("team_setup_check_1", sql`id=1`),
]);

export const attachmentCleanup = sqliteTable("attachment_cleanup", {
  objectKey: text("object_key").primaryKey().notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("attachment_cleanup_date").on(table.createdAt),
]);
