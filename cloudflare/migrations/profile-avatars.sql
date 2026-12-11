-- One-time additive migration. Check PRAGMA table_info(users) before running.
ALTER TABLE users ADD COLUMN avatar_version TEXT;
CREATE TABLE IF NOT EXISTS profile_avatars (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  mime TEXT NOT NULL CHECK(mime IN ('image/png','image/jpeg','image/webp')),
  size INTEGER NOT NULL CHECK(size > 0 AND size <= 524288),
  contents BLOB NOT NULL, updated_at TEXT NOT NULL
) STRICT;
