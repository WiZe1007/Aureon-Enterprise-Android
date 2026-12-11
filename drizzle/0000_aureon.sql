CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, role TEXT NOT NULL CHECK(role IN ('client','team')),
      name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT NOT NULL,
      payment_method TEXT CHECK(payment_method IN ('usdt_trc20','paypal')),
      usdt_address TEXT NOT NULL DEFAULT '', paypal_email TEXT NOT NULL DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, avatar_version TEXT
    ) STRICT;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS sessions (
      cookie_hash TEXT PRIMARY KEY, csrf_token TEXT NOT NULL, user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL
    ) STRICT;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS consoles (
      id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL,
      google_play_id TEXT NOT NULL DEFAULT '', console_url TEXT NOT NULL DEFAULT '',
      account_email TEXT NOT NULL, country TEXT NOT NULL, account_type TEXT NOT NULL CHECK(account_type IN ('personal','organization')),
      created_date TEXT, deal_type TEXT NOT NULL CHECK(deal_type IN ('rent','purchase')),
      status TEXT NOT NULL CHECK(status IN ('account_review','account_approved','account_rejected')),
      price_cents INTEGER CHECK(price_cents >= 0), price_period TEXT NOT NULL CHECK(price_period IN ('once','weekly','monthly')),
      review_note TEXT NOT NULL DEFAULT '', submitted_at TEXT NOT NULL, reviewed_at TEXT, updated_at TEXT NOT NULL, archived_at TEXT,
      account_type_provided INTEGER NOT NULL DEFAULT 1 CHECK(account_type_provided IN (0,1)),
      contact_method TEXT NOT NULL DEFAULT '', contact_value TEXT NOT NULL DEFAULT ''
    ) STRICT;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS consoles_client ON consoles(client_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS applications (
      id TEXT PRIMARY KEY, console_id TEXT NOT NULL REFERENCES consoles(id) ON DELETE CASCADE,
      name TEXT NOT NULL, package_name TEXT NOT NULL DEFAULT '', store_url TEXT NOT NULL DEFAULT '',
      version TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK(status IN ('app_preparing','app_moderation','app_live','app_rejected','app_banned')),
      review_date TEXT, live_date TEXT, update_date TEXT, banned_date TEXT,
      review_note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    ) STRICT;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS applications_console ON applications(console_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY, console_id TEXT NOT NULL REFERENCES consoles(id), client_id TEXT NOT NULL REFERENCES users(id),
      amount_units INTEGER NOT NULL CHECK(amount_units > 0), currency TEXT NOT NULL CHECK(currency IN ('USDT','USD')),
      method TEXT NOT NULL CHECK(method IN ('usdt_trc20','paypal')), recipient TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('pending','paid','cancelled')),
      due_date TEXT, paid_date TEXT, reference TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    ) STRICT;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS payments_client ON payments(client_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY, console_id TEXT NOT NULL REFERENCES consoles(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES users(id), body TEXT NOT NULL, created_at TEXT NOT NULL
    ) STRICT;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS notes_console ON notes(console_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS activity (
      id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES users(id), console_id TEXT REFERENCES consoles(id) ON DELETE CASCADE,
      actor_id TEXT NOT NULL REFERENCES users(id), kind TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL
    ) STRICT;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS activity_client ON activity(client_id, created_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS attachments (
        id TEXT PRIMARY KEY, console_id TEXT NOT NULL REFERENCES consoles(id) ON DELETE CASCADE,
        author_id TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL,
        mime TEXT NOT NULL, size INTEGER NOT NULL CHECK(size > 0 AND size <= 5242880),
        object_key TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL
      ) STRICT;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS attachments_console ON attachments(console_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS notification_reads (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        activity_id TEXT NOT NULL REFERENCES activity(id) ON DELETE CASCADE,
        read_at TEXT NOT NULL, PRIMARY KEY(user_id, activity_id)
      ) STRICT;
--> statement-breakpoint
CREATE TABLE crm_revision (id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL DEFAULT 0) STRICT;
--> statement-breakpoint
CREATE TABLE crm_transaction_guard (id INTEGER PRIMARY KEY CHECK(id=1), valid INTEGER NOT NULL CONSTRAINT crm_revision_matches CHECK(valid=1)) STRICT;
--> statement-breakpoint
CREATE TABLE rate_limits (key TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires_at INTEGER NOT NULL) STRICT;
--> statement-breakpoint
CREATE INDEX rate_limits_expiry ON rate_limits(expires_at);
--> statement-breakpoint
CREATE TABLE team_setup (id INTEGER PRIMARY KEY CHECK(id=1), user_id TEXT NOT NULL REFERENCES users(id), completed_at TEXT NOT NULL) STRICT;
--> statement-breakpoint
CREATE TABLE attachment_cleanup (object_key TEXT PRIMARY KEY, created_at TEXT NOT NULL) STRICT;
--> statement-breakpoint
CREATE INDEX attachment_cleanup_date ON attachment_cleanup(created_at);

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS profile_avatars (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  mime TEXT NOT NULL CHECK(mime IN ('image/png','image/jpeg','image/webp')),
  size INTEGER NOT NULL CHECK(size > 0 AND size <= 524288),
  contents BLOB NOT NULL, updated_at TEXT NOT NULL
) STRICT;
