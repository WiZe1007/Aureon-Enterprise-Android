# Aureon Cloudflare migration

## Observed state — 7 December 2026

- Owner Cloudflare account: `d9ec8eb70087476dbb8a966ac5c5d5b5`.
- Published website: <https://aureon-enterprise-wize1007.pages.dev/>.
- Published platform: <https://aureon-enterprise-wize1007.pages.dev/crm/>.
- Pages project: `aureon-enterprise-wize1007`; production deployment:
  `b31f0110.aureon-enterprise-wize1007.pages.dev`.
- Website, compiled CRM interface and all four MP4 files are on Cloudflare.
  Production HTTP checks confirm video byte ranges and matching file checksums.
- The Pages gateway still uses the existing Sites API, database and private
  attachments. Its server-side signing secret is configured in production.
- Sites now allows the exact Pages origin alongside its existing Sites/Netlify
  origins. Environment revision 3 was activated by an unchanged-source redeploy
  (`appgdep_6b168ab9e5c0819187fb7970b92a2cdc`). Existing data was not replaced.
- Own D1 database `aureon-platform`, EEUR,
  `50825269-f9a6-4431-9a6a-637416c39169`, is empty and not the live database.
- Workers Paid and R2 are NOT activated. The owner must complete billing setup.
  No custom domain has been bought or connected. Netlify stays available.

## Authorization and costs

The owner approved migrating the full system after reviewing an estimated
$6–10/month cost including a standard domain. This supersedes the earlier
frontend-only free migration restriction. No unrelated services, domains or
higher plans are authorized by this scope. Domain purchase remains separate.

The current Pages stage shares the Workers Free allowance: 100,000 dynamic
requests/day across API routes, the four MP4 paths and reserved-file probes.
Ordinary static pages/assets do not invoke Functions. The target own API uses
Workers Paid, base $5/account/month, plus D1/R2 usage. Extra usage can increase
costs. Storage/operation allowances are account-wide and include backup buckets.
A Workers spending limit does not cap D1/R2 or the subscription itself.

Official pricing:
- <https://developers.cloudflare.com/workers/platform/pricing/>
- <https://developers.cloudflare.com/d1/platform/pricing/>
- <https://developers.cloudflare.com/r2/pricing/>
- <https://developers.cloudflare.com/pages/functions/pricing/>

## Frontend build and publication

Use Node 24 and the existing frozen CRM dependencies:

```sh
AUREON_SITE_ORIGIN=https://aureon-enterprise-wize1007.pages.dev node scripts/build-cloudflare.mjs
node --test crm/tests/*.test.mjs
wrangler pages deploy .cloudflare-publish --project-name aureon-enterprise-wize1007 --branch main
```

The first project creation used `--force` to opt out of Wrangler's delegation
of new Pages projects to Workers. The project now exists; do not repeat that flag.
Upload only `.cloudflare-publish`, never the repository root. The public allowlist
excludes credentials, databases, uploads, source maps and server source, and
checks the 25 MiB asset limit. Scoped routes preserve static-request billing;
reserved control files and missing CRM assets return 404. `/crm/` hash navigation
is preserved. Add exact future custom origins before changing domains, and
preserve email DNS records. No wildcard preview origins are authorized.

## Full backend transfer — pending billing

Prepared code includes an API-only Worker and deployment configuration under
`cloudflare/`. The API requires gateway HMAC, exact HTTPS origins and existing
session/role/CSRF checks; no team bootstrap route is exposed. The private bucket
`aureon-platform-private` is only an intended name and does not exist yet.
Target maintenance stays enabled until data and files are verified.

The temporary source export bridge under `crm/server/migration-export.mjs` is
read-only and disabled by default. An independent secret, short UTC expiry and
source freeze are all required. Signatures expire within 60 seconds. The source
entry can freeze ALL API calls, including GETs that may write session/rate-limit
or cleanup state. These source changes have not been deployed to Sites yet.

Pages `AUREON_API_ORIGIN` selects a fixed operator-configured HTTPS upstream.
Missing configuration preserves the transitional Sites upstream; invalid supplied
configuration fails closed. Browser input never selects the destination.

Remaining order:
1. Owner completes Workers Paid checkout and R2 subscription activation.
2. Create private attachment and backup buckets; leave public access disabled.
3. Validate export/import tooling, publish source changes through the native Sites
   workflow, then enable bounded export configuration and source freeze at cutover.
4. Drain in-flight old requests. Check stable manifests/revision and repeated R2
   listings before accepting a consistent snapshot.
5. Export all fourteen tables, exact IDs/rowids/password hashes/roles/history and
   object keys. Copy all R2 objects and metadata with continuation completeness.
6. Validate private local backup against trusted repository schema, row counts,
   typed values, foreign keys and integrity. Never execute remote-supplied SQL.
   Import into the empty target once; verify object sizes/checksums and listings.
7. Configure and test backups. Deploy own API initially in maintenance, verify
   imported data, then enable it and switch Pages `AUREON_API_ORIGIN`.
8. Verify login, authorization, CSRF, roles, downloads, media and mobile/themes.
   Disable/remove temporary export access. Keep the old source read-only.
   There must be one writer; rollback after new writes requires reverse sync.

Do not claim backend/files/backups migrated because Pages or an empty D1 database
exists. Existing credentials must be preserved; users sign in again at the new
hostname. `scripts/build-sites.mjs` has a prepared Cloudflare media origin change
which is also not yet deployed to the old Sites website.

## Search on the owner's Mac

The agreed boundary is Cloudflare for website/CRM, with a separate search runner
on the owner's Mac. The runner connection is not implemented in this CRM yet.
The Mac must be awake and online. Use an authenticated outbound job/result
connection; never expose an unauthenticated local port or browser-side runner key.
Search concurrency, caching and deduplication remain subject to source limits.
