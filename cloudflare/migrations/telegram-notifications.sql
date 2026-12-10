-- Additive delivery journal. Apply explicitly before enabling Telegram secrets.
-- The existing activity log remains the durable event source; no triggers,
-- client-record changes, credential values or historical replay are introduced.
CREATE TABLE IF NOT EXISTS telegram_notification_deliveries (
  activity_id TEXT PRIMARY KEY REFERENCES activity(id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK(state IN ('sending','retry','sent')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK(attempt_count >= 0),
  lease_token TEXT,
  lease_expires_at INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  sent_at TEXT,
  telegram_message_id INTEGER,
  last_error_code TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS telegram_notification_deliveries_due
  ON telegram_notification_deliveries(state,next_attempt_at,lease_expires_at);

CREATE INDEX IF NOT EXISTS activity_telegram_review_events
  ON activity(kind,created_at,id);
