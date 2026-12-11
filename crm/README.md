# Aureon Workspace CRM

A separate React workspace served at `/crm/`, with a Node.js HTTP API and persistent SQLite storage. Requires Node.js 24. No third-party backend runtime packages are used.

## Hosted deployment

Production runs in the owner's Cloudflare account. The website and CRM are
configured to share the primary origin:

- Website: https://aureonenterprise-global.com/
- CRM: https://aureonenterprise-global.com/crm/

`www.aureonenterprise-global.com` is an additional hostname on the same Pages
project. The original `https://aureon-enterprise-wize1007.pages.dev` address remains
available as a fallback. The domain's Cloudflare nameservers are
`brian.ns.cloudflare.com` and `tara.ns.cloudflare.com`; existing MX and SPF TXT
records were preserved. Complete the cutover only after custom-domain HTTPS and
the managed certificate are verified. Session cookies are host-only, so users
sign in again on the new hostname with their existing email and password; account
and partnership data stays in the same database.

See [`CLOUDFLARE.md`](../CLOUDFLARE.md) for current resources, deployment, private
backups and restore instructions. GitHub Actions publishes pushes to `main` after
the regression suite and public-artifact build pass, then verifies the live
website, CRM assets, private gateway and video playback.

Cloudflare Pages serves the public allowlist and signs requests to
`cloudflare/api-worker.mjs`. The owner-controlled API Worker uses D1 (`DB`) and
private R2 attachments (`BUCKET`). Runtime secrets remain in Cloudflare; GitHub
Actions receives only a dedicated deployment token and account ID through
repository Secrets. No local SQLite database, demo seed, private export, uploaded
file or operator setup credential enters the public artifact.

The initial migration preserved users, password hashes and business records.
Routine code releases do not import a database or seed demo records. D1 writes
retain the optimistic revision guard and atomic batches; colliding requests retry
validation. R2 attachments stay private and pending storage cleanup is retried.
Future schema changes require an explicit, tested D1 migration; do not assume a
code deployment runs the historical Sites migration service.

The previous Netlify and Sites addresses redirect to Cloudflare. Netlify automatic
builds are stopped; the old Sites API is retired and its source data is frozen.
Do not republish a legacy full-site build or re-enable the old data writer.
Production client registration remains available. The migrated team account uses
its existing credentials; the public first-team bootstrap is not exposed by the
Cloudflare API.

The CLI backup/reset commands below apply to a local Node/SQLite installation.
They do not administer the hosted D1 database. Hosted database exports and private
R2 snapshots are separate; see `CLOUDFLARE.md`. Tests use disposable data and never
copy local sample accounts into production.

## Working features

- Separate client and Aureon team workspaces, with English, Ukrainian, Russian and Spanish interfaces, including localized dates, forms, validation and status labels.
- Persistent dark and light themes, with matching custom dropdowns, calendars, filters and keyboard-accessible controls throughout the workspace and sign-in pages.
- Console submission, account review, commercial terms, correction and resubmission, duplicate detection, and a recoverable archive.
- Independent application lifecycles: preparing, moderation, live, rejected and banned, with review, release, update and ban dates.
- Application table and publication board; calendar of application milestones and payment due dates.
- Client records, precise client filters, searchable and sortable tables, pagination and filtered CSV exports.
- Team-only client access management: change a client's sign-in email or set a new password after confirming the administrator's password; revoke all client sessions and record the change in the activity history.
- Shared notes and private review attachments: PDF, PNG, JPEG or WebP; up to 5 MiB each and 20 per console.
- Payment agreements and ledger entries in USDT TRC20 or USD through PayPal, recipient snapshots, due dates, references and recorded paid dates.
- Persistent personal notifications and read state, activity history, automatic refresh and conflict detection when editing stale records.
- Hosted Telegram alerts for new and resubmitted consoles, with durable retry delivery to a private team channel and an administrator connection test in Settings. See `CLOUDFLARE.md` for activation and secret configuration; this integration runs in the production Cloudflare Worker.
- Sign-in changes synchronize across browser tabs: account changes clear cached drawers, editors and filters, refresh roles and CSRF, and ignore responses from the previous session.
- Profile and payout preferences, password changes, active session management, operator account recovery and consistent database backups.

The workspace records account and publication decisions entered by the Aureon team. Google Play synchronization, outgoing email delivery and actual payment execution are external integrations and are not enabled by this repository. It never asks clients for Google passwords or recovery codes.

## Run locally

From `crm/`:

```sh
pnpm install
pnpm build
AUREON_PUBLIC_ORIGIN=http://127.0.0.1:4174 pnpm start
```

Open `http://127.0.0.1:4174/crm/`. The backend defaults to `127.0.0.1:4174` and `crm/data/aureon.sqlite`. A fresh database contains no users or sample records. Client registration is available in the app.

To create a team account, set `AUREON_TEAM_PASSWORD` in your shell, then run from the repository root:

```sh
node crm/server/cli.mjs create-team --email operations@example.com --name "Aureon Team"
```

The CLI creates a team user; the public registration API always creates a client. Passwords are hashed using salted scrypt. The team password is never printed.

Configuration: `AUREON_DB_PATH` changes the database file; `PORT` and `HOST` change the listener; `AUREON_PUBLIC_ORIGIN` lists trusted browser origins separated by commas. `AUREON_TIME_ZONE` sets the business calendar used for milestone dates and date validation; its default is `Europe/Kyiv`. For the Vite development server, include `http://127.0.0.1:4175` and use its `/api` proxy. Use a consistent hostname when signing in. With an HTTPS public origin the session cookie is `Secure`; cookies are always `HttpOnly` and `SameSite=Lax`.

## Backups and account recovery

From the repository root, use the same `AUREON_DB_PATH` as the running server:

```sh
node crm/server/cli.mjs backup --output /absolute/path/aureon-backup.sqlite
```

The SQLite backup includes committed WAL changes and review attachments, uses private file permissions, and refuses to replace an existing file. Back up before upgrades. Existing databases migrate in place; schema migration preserves users, sessions and all records. To restore, stop the server and use a backup as `AUREON_DB_PATH`; retain the original database for rollback.

An operator with server access can recover an account by setting `AUREON_RESET_PASSWORD` securely in their shell and running:

```sh
node crm/server/cli.mjs reset-password --email partner@example.com
```

Recovery hashes the new password and revokes all existing sessions. It does not print the password. Demo account passwords cannot be changed. Signed-in users can change their own password under Settings; the current password is required, other sessions are revoked, and the current session cookie and CSRF token rotate.

Team members can open **Clients → Client details → Manage access** to update a registered client's sign-in email, set a new password, or do both. Each save requires the acting team member's current password, is rate-limited, and signs the client out of every session. The client's identity, consoles and payment details are retained. Existing passwords are never returned. This action applies to client accounts only and is disabled for demo accounts. Concurrent credential changes and in-progress logins are checked again before committing or issuing a session.

## Optional explicit demo

From the repository root, choose a separate empty database:

```sh
AUREON_DB_PATH=/tmp/aureon-demo.sqlite node crm/server/cli.mjs seed-demo
AUREON_DB_PATH=/tmp/aureon-demo.sqlite AUREON_DEMO=1 AUREON_PUBLIC_ORIGIN=http://127.0.0.1:4174 node crm/server/index.mjs
```

The seed refuses to overwrite an existing user database. It creates two sample clients, eight consoles, three live apps, one app in moderation, shared history, and recorded paid amounts totalling 1260. Two additional pending records show upcoming bookkeeping entries: 80 USDT due in three days and 160 USD via PayPal due in seven days. Demo users have `isDemo: true`; authenticated session and dashboard responses also expose `demo: true`. Anonymous demo buttons require `AUREON_DEMO=1` (or `createCrmServer({ demo: true })`), a seeded database, a loopback listener and hostname, and a non-production environment. The flag cannot expose anonymous demo mode on a public host or with `NODE_ENV=production`. Demo credentials and existing demo sessions are also denied on public listeners/hostnames or in production. Explicit local demo login does not require the anonymous-buttons flag.

| Demo role | Email | Local demo password |
| --- | --- | --- |
| Team | `team@aureon.demo` | `AureonTeamDemo!2026` |
| Client | `client@aureon.demo` | `AureonClientDemo!2026` |
| Second client | `partner@aureon.demo` | `AureonPartnerDemo!2026` |

These credentials and the generated recipient address are sample data for local review. Payment entries are bookkeeping records. The CRM does not initiate PayPal transactions or blockchain transfers, connect to Google, or collect Google account passwords.

## API

Requests and responses use JSON with camelCase fields. Errors use `{ "error": { "code": "...", "message": "...", "fields": { "field": "..." } } }`; `fields` is optional. Non-GET API requests require an allowed `Origin`. Authenticated mutations also require `X-CSRF-Token` from the session or authentication response. Cookies identify the session; no authentication tokens are stored in browser local storage.

| Method | Path | Access / response |
| --- | --- | --- |
| GET | `/api/auth/session` | `{ user, csrfToken, demo }`; anonymous `user` is null |
| POST | `/api/auth/register` | `{ name, email, password }` → client session |
| POST | `/api/auth/login` | `{ email, password }` → session; rotates the session cookie |
| POST | `/api/auth/logout` | Revokes the current session |
| GET | `/api/auth/sessions` | Lists own active sessions with opaque IDs and the current-session flag |
| DELETE | `/api/auth/sessions/:id` | Revokes an own session other than the current one |
| POST | `/api/auth/sessions/revoke-others` | Revokes all own sessions except the current one |
| POST | `/api/auth/password` | `{ currentPassword, newPassword }`; rotates session and revokes other sessions |
| PATCH | `/api/clients/:id/access` | Team only; own `currentPassword` plus changed `email` and/or `newPassword`; `{ client, sessionsRevoked: true }` |
| GET | `/api/dashboard` | `{ user, consoles, applications, payments, activity, demo }`; team also receives `clients` |
| POST | `/api/consoles` | Client submits own console; team must supply an existing `clientId`; returns `{ console }` |
| GET | `/api/consoles/:id` | Own client or team; `{ console, client, applications, payments, notes, attachments, activity }` |
| PATCH | `/api/consoles/:id` | Team review, price and review note; `{ console }` |
| PATCH | `/api/consoles/:id/submission` | Correct submission fields; rejected client submissions return to review |
| POST | `/api/consoles/:id/archive` | Team `{ archived: boolean }`; archive or restore without deleting history |
| POST | `/api/consoles/:id/attachments` | `{ name, mime, dataBase64 }`; owner or team; validated private file |
| GET | `/api/attachments/:id/download` | Authorized file download with an attachment disposition and no public caching |
| DELETE | `/api/attachments/:id` | Uploader or team removes a file; records the action in history |
| POST | `/api/consoles/:id/applications` | Team; approved account required; `{ application }` |
| PATCH | `/api/applications/:id` | Team; `{ application }` |
| POST | `/api/consoles/:id/notes` | Own client or team; `{ body }` → `{ note }` |
| PATCH | `/api/profile` | Own name, `paymentMethod`, `usdtAddress`, `paypalEmail`; `{ user }` |
| PUT | `/api/profile/avatar` | Own `{ mime, dataBase64, version }`; validates and atomically saves a private profile thumbnail; `{ user }` |
| DELETE | `/api/profile/avatar` | Own `{ version }`; removes the photo and restores initials; `{ user }` |
| GET / HEAD | `/api/users/:id/avatar` | Own avatar or team access; authenticated image response with private, no-store caching |
| POST | `/api/payments` | Team creates a bookkeeping record; `{ payment }` |
| PATCH | `/api/payments/:id` | Team updates a record; cannot move it to another client or console |
| PATCH | `/api/notifications/read` | `{ ids: [...] }` or `{ all: true }`; marks own visible notifications as read |

The client submission form asks for `dealType` (`rent` / `purchase`), one cooperation contact (`contactMethod`: `whatsapp` / `telegram` / `email`, with `contactValue`), and either `consoleUrl` or `submissionScreenshot`; both evidence fields may be included. The contact is editable and separate from Google account credentials. A developer ID, console name, Google account email, registration country and account type are not required in the client form. The title is generated for the submitted record, and missing account details remain unknown rather than being inferred from the client's profile. Existing metadata fields (`name`, `googlePlayId`, `accountEmail`, `country`, `accountType`, `createdDate`) remain supported for compatibility and team corrections.

`consoleUrl` accepts a public Google Play developer or application page, or a developer-specific Google Play Console URL. A generic Google Play home or Console landing page does not identify a submission. `submissionScreenshot` uses `{ name, mime, dataBase64 }`: PNG, JPEG or WebP, up to 5 MiB. The screenshot should show the Console home page with all existing applications; an empty account can show its empty application list. Screenshots are stored as private console attachments, available only to the submitting client and the Aureon team. A screenshot and the console are saved together before a submission notification is created. Existing image attachments can support a corrected submission without requiring the client to upload them again.

New consoles start in `account_review`. Team review accepts `status` (`account_review` / `account_approved` / `account_rejected`), `price`, `pricePeriod` (`once` / `weekly` / `monthly`) and `reviewNote`.

Console identities are checked across submissions, including developer IDs embedded in console URLs. Duplicate errors do not disclose another client's information. Clients may correct pending or rejected submissions until applications or payment records exist. Resubmission clears the previous review decision and returns the account to review. Team members may correct other active submissions. Archived consoles remain available in the Archive filter and retain all records; restore before adding or changing publishing records. Existing payment records can still be reconciled.

`updatedAt` is accepted on record updates as a version check; stale edits return `409 conflict`. Unknown mutation fields are rejected. Rejected account decisions require a review explanation. Dashboard responses include `notifications`, `unreadCount` and each console's `archivedAt`. Notifications exclude actions performed by the current user; read state is stored per user and remains after signing out.

Application fields: `name`, `packageName`, `storeUrl`, `version`, `status`, `reviewDate`, `liveDate`, `updateDate`, `bannedDate`, `reviewNote`. Application states are independent of account review: `app_preparing`, `app_moderation`, `app_live`, `app_rejected`, `app_banned`. Entering moderation, live or banned status fills a missing milestone date with today's date in the configured business time zone, unless a date was explicitly supplied. Changing a version fills its update date when omitted. Dates use `YYYY-MM-DD`; recorded events cannot be in the future and must remain chronological. Timestamp fields remain UTC ISO instants.

Payment fields: `consoleId`, `amount`, `currency` (`USDT` / `USD`), `method` (`usdt_trc20` / `paypal`), `status` (`pending` / `paid` / `cancelled`), `dueDate`, `paidDate`, `reference`, `note`. Recipient details are snapshotted from the client's payment profile when creating a record; later profile edits do not rewrite old recipients. PayPal amounts use up to two decimal places; USDT amounts use up to six. Future due dates are allowed; paid dates describe completed records. TRON addresses are checked for Base58Check validity.

Paid records require a transaction reference. Recording a payment changes the CRM ledger; it does not send funds. Currency totals remain separate rather than assuming an exchange rate.

## Validation

From the repository root:

```sh
node --test crm/tests/*.test.mjs
```

The test suite covers session rotation and revocation, password hashing and recovery, role restrictions, cross-client isolation, Origin and CSRF protection, rate limits, account/app status separation, calendar validation, payment recipient snapshots and precision, private uploads/downloads, resubmission, archives, notifications, conflict handling, schema migration, backups, CSV formula protection and request cancellation. Tests use temporary databases and do not make external requests or payments.

Profile photos accept JPG, PNG or WebP files up to 5 MiB in the browser. A local center crop produces a 512 × 512 thumbnail before upload; the server accepts only verified PNG/JPEG/WebP bytes up to 512 KiB. Images are stored in a separate private `profile_avatars` table, so normal session and dashboard queries do not load image bytes. `users.avatar_version` supplies a versioned, authenticated URL and guards against stale replacements or removals. Profile and avatar updates never change sign-in credentials or payment details. Local SQLite upgrades to version 4; existing D1 installations require the one-time `cloudflare/migrations/profile-avatars.sql` migration before publishing the new API.
