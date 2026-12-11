# Aureon production on Cloudflare

Migration completed on 7 December 2026. The configured primary addresses are
<https://aureonenterprise-global.com/> for the website and
<https://aureonenterprise-global.com/crm/> for Aureon Platform.
`www.aureonenterprise-global.com` is an additional hostname on the same Pages
project. The original <https://aureon-enterprise-wize1007.pages.dev/> hostname is
retained as a fallback during the domain cutover.

DNS resolution alone does not prove that custom-domain HTTPS is ready. Confirm
the Pages custom-hostname activation, managed certificate and HTTPS checks before
publishing a release whose canonical origin is the new domain.

## Custom domain and DNS

The domain is registered at Namecheap and its Cloudflare DNS zone is active.
The registrar nameservers are:

```text
brian.ns.cloudflare.com
tara.ns.cloudflare.com
```

Both web hostnames are associated with the existing Pages project. Their proxied
DNS records point to `aureon-enterprise-wize1007.pages.dev`: `CNAME @` and
`CNAME www`. Existing mail DNS was preserved: five MX records to the registrar's
forwarding service and the existing SPF TXT record. Web routing does not require
replacing these mail records or creating a separate CRM/API DNS hostname.

Cloudflare manages certificate validation automatically. Wait for its successful
activation and verify both HTTPS hostnames; do not bypass certificate warnings.
The primary canonical origin is `https://aureonenterprise-global.com`. The API
allowlist contains that exact origin, its exact `www` alias and the original Pages
origin; no wildcard is used. Runtime proxy secrets and the private API origin are
unchanged. Session cookies remain host-only, so users sign in again on the new
hostname with their existing credentials; database records are not migrated again.

## Production resources

- Owner account: `d9ec8eb70087476dbb8a966ac5c5d5b5`.
- Pages project: `aureon-enterprise-wize1007`.
- API-only Worker: `aureon-platform-api`;
  <https://aureon-platform-api.nemofresh8.workers.dev>.
- D1: `aureon-platform`, `50825269-f9a6-4431-9a6a-637416c39169`, EEUR.
- Private attachments: `aureon-platform-private` (R2 Standard).
- Private snapshots: `aureon-platform-backups` (R2 Standard).
- Both buckets have r2.dev disabled and no public custom domains.
- Workers Paid and R2 were activated with the owner's approval. Workers base
  subscription is $5/account/month; overages and domain registration are separate.

Pages proxies `/api` and `/api/*` to the fixed `AUREON_API_ORIGIN`, signs the trusted
edge IP, and keeps sessions host-only and secure. The API requires a valid HMAC
before database access and also enforces exact Origin, sessions, roles and CSRF.
No team bootstrap endpoint is exposed on the new API. A new gateway secret was
created for the own-account API; legacy hosting credentials cannot use it.

All four optimized MP4 files are hosted on Pages with byte-range support. Ordinary
static requests do not invoke Functions. Video/API requests use the shared Workers
request/CPU allowances. No Netlify media URL remains in the Pages artifact.

## Build and deployment

Use Node 24 and the existing frozen CRM dependencies:

```sh
AUREON_SITE_ORIGIN=https://aureonenterprise-global.com node scripts/build-cloudflare.mjs
node --test crm/tests/*.test.mjs
wrangler deploy --config cloudflare/wrangler-api.toml
wrangler pages deploy .cloudflare-publish --project-name aureon-enterprise-wize1007 --branch main
```

Only `.cloudflare-publish` is public. Its strict allowlist excludes credentials,
databases, uploads, server source and source maps and checks the 25 MiB asset limit.
Reserved deployment files return 404, missing assets stay 404, and `/crm/` uses hash
navigation. Production runtime secrets live in Cloudflare, never VITE/source files.

Pages needs server-side `AUREON_API_ORIGIN` and `AUREON_PROXY_SECRET`. Missing or
invalid upstream configuration fails closed; browser input never chooses a host.
Keep the API origin allowlist exact, including each hostname actually served.
A Workers spending limit does not cover D1/R2 charges or the subscription itself.

## Automatic releases from GitHub

`.github/workflows/cloudflare.yml` publishes releases on pushes to `main` and
manual dispatches from that branch. Both repository Actions secrets below must be
configured before running it. Check the repository's Actions page for the status
and logs of each production release.

The workflow installs the frozen CRM dependencies, runs the regression suite,
builds the public allowlist, deploys the existing API Worker and Pages project,
and performs read-only production checks. Releases are serialized and an active
release is not cancelled by a newer commit. No database import, migration,
seeding or secret rotation runs in this workflow.

Configure `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` as repository Actions
secrets. Use a dedicated deployment token restricted to the production account
with Cloudflare Pages Edit and Workers Scripts Edit. Do not put the runtime
gateway secret, database snapshots or customer files in GitHub. The runtime
secrets remain in the existing Cloudflare applications.

The Actions job uses Node 24, pnpm 10.34.9 and Wrangler 4.171.0. Third-party actions
are pinned to full commit SHAs. After publication,
`scripts/check-cloudflare-deployment.mjs` checks the website, compiled CRM assets,
API/database readiness with a browser `Origin`, the original Pages hostname,
rejection of unrelated origins, direct API denial and byte-range video playback
without creating client records or sessions. The same `AUREON_SITE_ORIGIN`
controls canonical URLs, metadata, sitemap/robots rewriting and production smoke
checks, so change it only after the chosen HTTPS hostname is ready.

## Data transfer and verification

The previous Sites source was frozen before exporting. All 14 CRM tables and 13
original rows were restored and compared using SHA256 of exact typed values,
including user roles, scrypt hashes, sessions, IDs and rowids. FK and SQLite
integrity checks passed. Existing credentials were preserved. The source had zero
client attachment objects; the new private bucket is ready for new uploads.

The confirmed Sites-owned `__appgarden_migrations` deployment ledger remains on
its original provider. Its AUTOINCREMENT/TIMESTAMP schema is excluded explicitly
from the 14 business-table export; unknown tables are never silently skipped.
Remote D1 imports require parent-before-child ordering even when local SQL tests
pass with deferred FKs. The importer derives that order from trusted local FK
metadata, rejects cycles, and validates 100000-byte SQL statement limits.

Source exports and complete SQLite/SQL snapshots are in ignored `crm/data/`
directories with 0700/0600 permissions. The final directory is
`crm/data/cloudflare-migration-2026-12-07-final`. Verified snapshot files are also
in the private backup bucket; corrected restore files use a distinct content-hash
prefix and do not overwrite earlier snapshots. D1 Time Travel is active and its
bookmark was checked. Daily external SQL-export/file-versioning automation is not
yet configured and must not be represented as completed.

Fifteen production checks passed: registration, scrypt login, logout, client
workspace, CSRF denial, console submission, private PDF upload, exact download,
HEAD metadata, anonymous file denial and cleanup. Disposable test records and
objects were removed. Existing team password hashes match the source snapshot.

## Legacy hosting and temporary access

Legacy Netlify automatic builds are stopped to preserve the redirect and avoid
further build credits. Legacy addresses use temporary redirects to Cloudflare.
The domain cutover does not itself update their destinations: changing a retained
redirect file in GitHub is insufficient while Netlify builds are stopped. The old
source remains frozen with its database intact; there is only one active writer.
After new target writes, rollback requires reverse synchronization.

The temporary `aureon-migration-receiver` Worker has been deleted. Its source and
strict default-disabled configuration are retained only as migration tooling.
Source export secrets and setup credentials are removed during legacy cutover;
legacy API calls stay closed and export routes return 404. Do not re-enable old
writes. Do not republish a legacy full-site build over the redirect.

For another transfer, `scripts/cloudflare-migration-export.mjs` reads a short-lived
key through hidden stdin and exports typed pages plus complete R2 inventory.
`cloudflare-migration-upload.mjs` verifies SHA256/metadata, is create-only, and
stores content-addressed immutable snapshots. `cloudflare-migration-verify.mjs`
compares the target through read-only CLI queries without printing private values.
Never upload the source repository or `crm/data` as a static deployment directory.

## Search on the owner's Mac

Cloudflare hosts the website/CRM. Search is intended to run separately on the
owner's Mac, which must be awake and online. The local search-runner integration
is not implemented in this CRM yet. Use an authenticated outbound job/result
connection; never expose an unauthenticated local port or browser-side runner key.
Concurrency, caching and deduplication remain subject to source limits.

## Telegram console-review notifications

The production API Worker sends a Ukrainian summary to a private Telegram channel
when a real console is submitted or a rejected console is resubmitted. The message
includes the console/client names, partnership and account type, country, submission
time in Kyiv, and an authenticated console link. It excludes Google credentials,
account email, payment details, attachments and notes. Demo events are excluded.

Before first activation, apply the additive delivery-journal schema explicitly:

```sh
wrangler d1 execute aureon-platform --remote --config cloudflare/wrangler-api.toml --file cloudflare/migrations/telegram-notifications.sql
```

Keep these API Worker runtime secrets in Cloudflare, outside GitHub and browser
bundles: `AUREON_TELEGRAM_BOT_TOKEN`, `AUREON_TELEGRAM_CHAT_ID`,
`AUREON_TELEGRAM_STARTED_AT`, and optional `AUREON_TELEGRAM_ADMIN_EMAILS`.
The activation cutoff must be a UTC ISO timestamp including milliseconds, set
once. Redeployments must preserve it; moving it forward can skip pending events,
and moving it backward can replay historical submissions. The canonical
`AUREON_TELEGRAM_PLATFORM_ORIGIN` is tracked in Wrangler configuration. Missing or
invalid settings disable delivery. Give the bot only the channel's Post Messages
permission. Do not publish the private channel invite or bot token in this repo.

The committed activity log is the durable event source. Successful submissions
start a bounded background delivery, while an every-minute Cron Trigger recovers
pending events and retries failures. Telegram latency or outages never roll back a
submitted console. A lease, delivery receipt and retry timestamp prevent ordinary
concurrent duplicate sends. As Telegram provides no sendMessage idempotency key,
a timeout or crash after acceptance can occasionally cause a duplicate on retry.
Maintenance and migration freeze pause notification processing too.
The API configuration explicitly enables `fetch_redirect_error` for its pinned
runtime date; without that flag, Workers rejects the sender's `redirect: "error"`
before making a network request. Keep it in both production and template configs.

Configured administrators can use Settings → Telegram notifications → Send test
notification. Authorization requires a non-demo team account whose current email
is in the server-only admin allowlist. The status endpoint returns only an enabled
flag; the test endpoint requires Origin, session and CSRF checks, accepts no custom
message or recipient, and limits tests to one per minute per account. A test posts
only a fixed connection notice and creates no client or console. Other accounts
do not see the settings card. Telegram output errors are sanitized before logging.

The additive journal is included in subsequent typed backups. The restore importer
recognizes its trusted local schema while continuing to support older backups.
Do not delete delivery receipts during routine releases. Notification migrations
and secrets are operator setup steps; GitHub Actions continues deploying code only.

## Console submissions and cooperation contacts

On 10 December 2026, `cloudflare/migrations/console-submission-evidence.sql`
was applied to the production `aureon-platform` database after checking
`PRAGMA table_info(consoles)`. It adds `account_type_provided`, `contact_method`
and `contact_value` without replacing tables or changing existing submissions.
Do not replay these three ALTER statements on an already upgraded database.
Fresh installations use the updated trusted schema; routine Actions releases
continue deploying code without running database migrations.

New submissions accept a private screenshot or a specific Google Play link and
one cooperation contact. Screenshots commit with the submission before its
notification event. Contact details remain behind CRM authentication and are
not included in Telegram channel notifications. Unspecified Google account
metadata remains unknown; existing account types retain their prior values.

## Profile photos and settings

On 11 December 2026, the additive `cloudflare/migrations/profile-avatars.sql`
migration was applied after confirming that `users.avatar_version` and
`profile_avatars` did not exist. It preserves existing users and credentials.
Do not replay its ALTER statement on an upgraded database.

The settings page prepares a 512 × 512 thumbnail locally from JPG, PNG or WebP
photos up to 5 MiB. The API validates image signatures, bounds thumbnails to
512 KiB and atomically updates the private image row and profile version.
Only the owner can change their photo; authenticated owners and team members
can read permitted avatar URLs. Normal user/session queries exclude image bytes.
Console attachments remain in private R2. Typed backups include avatar bytes,
and the importer retains compatibility with snapshots predating avatars.
