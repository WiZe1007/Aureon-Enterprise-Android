-- One-time additive migration for existing deployments. Check
-- PRAGMA table_info(consoles) first; fresh installations already have this
-- column in drizzle/0000_aureon.sql. Existing known account types stay intact.
ALTER TABLE consoles ADD COLUMN account_type_provided INTEGER NOT NULL DEFAULT 1 CHECK(account_type_provided IN (0,1));
ALTER TABLE consoles ADD COLUMN contact_method TEXT NOT NULL DEFAULT '';
ALTER TABLE consoles ADD COLUMN contact_value TEXT NOT NULL DEFAULT '';
