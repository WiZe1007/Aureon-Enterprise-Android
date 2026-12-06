# Cloudflare Pages Free migration

This is a prepared frontend migration. It has not been published: a Cloudflare
account owned by Aureon must be created and authenticated first. The project name
in `wrangler.toml` is a proposed name; availability has not been confirmed.

The public website, `/crm/` browser application, and all four website MP4 files
are packaged for Pages. The existing Sites service continues to own the CRM API,
D1 database, user accounts and private attachments. No database is recreated and
no private attachment bucket is made public.

## Free-plan boundaries

Checked against provider documentation on 6 December 2026:

- Pages static requests are free and unlimited; its Free build allowance is 500
  builds per month. Custom domains are supported on Free.
- Pages Functions use the Workers Free allowance of 100,000 requests per day,
  shared across the account. This package invokes the Function only for `/api`,
  `/api/*`, the four explicit MP4 paths, and probes for three reserved control
  files (which return 404). Video requests therefore also consume
  this daily allowance; they do not have a separate unlimited dynamic quota.
- Each public asset must fit the Pages 25 MiB file limit. The build enforces it.
- A custom registered domain has its own registration/renewal cost. A Pages
  subdomain can be used before buying a domain.
- Existing Sites backend hosting and storage follow their own service terms.
  Moving the frontend does not establish unlimited free backend capacity.

Do not enable Workers Paid, R2 subscriptions, automatic purchases, or other paid
add-ons as part of this migration. No provider offers a guarantee of unlimited
free resources for the whole application.

Primary references:

- https://developers.cloudflare.com/pages/functions/pricing/
- https://developers.cloudflare.com/pages/platform/limits/
- https://developers.cloudflare.com/pages/configuration/custom-domains/
- https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/

## Prepare and verify

Use Node 24 and the existing frozen CRM dependencies. Confirm the intended Pages
project hostname before building; the following hostname is only an example:

```sh
AUREON_SITE_ORIGIN=https://aureon-enterprise-wize1007.pages.dev npm run build:cloudflare
node --test crm/tests/*.test.mjs
```

The output directory is `.cloudflare-publish`. Do not upload the repository root.
The builder includes only public site assets, compiled CRM files, Pages routing
and headers, and the Pages advanced-mode `_worker.js`. No secrets, databases,
uploads, server source directories or source maps belong in that artifact.

The scoped `_routes.json` keeps static pages and assets outside the daily
Function quota. The Worker delegates other paths to Pages assets and does not
turn missing CRM JavaScript files into HTML. The CRM uses hash navigation.

The Worker supports single byte-range video requests explicitly, including
Safari's initial byte probe. Do not assume Workers asset serving itself provides
206 responses. All MP4s are local to the new artifact, rather than proxied from
Netlify.

## Account setup and publication

1. Create and verify an owner-controlled Cloudflare account. Use Pages Free.
2. Authenticate Wrangler using Cloudflare's browser OAuth. Keep credentials out
   of the chat, command arguments, repository and build artifact.
3. Create or select the Pages project and confirm its exact hostname. Build again
   with that HTTPS origin if it differs from the proposed name.
4. Configure `AUREON_PROXY_SECRET` as a Pages production server-side secret, using
   the same existing secret as the Sites backend. Transfer it privately through
   the authenticated deployment tools; never print or paste it into chat.
5. Add the exact new production origin to the existing backend's
   `AUREON_PUBLIC_ORIGIN`, preserving its existing origins. Do not allow arbitrary
   Pages preview hosts or wildcard origins.
6. Publish `.cloudflare-publish` to Pages. No new Netlify deploy is required.
7. Verify website, languages, both themes, mobile layout, actual video decoding
   and 206 responses, and anonymous API rejection. Verify sign-in and CSRF using
   an authorized test account without sending real enquiries or modifying clients.

Users will sign in again on the new hostname. The same database and credentials
remain in use. Do not delete the Netlify project or change existing DNS until
the new site and CRM have passed production checks.

## Custom domain and remaining Netlify dependency

After a domain is purchased, add it to the Pages project's Custom domains and
follow its DNS records. An apex domain requires a Cloudflare zone and nameserver
configuration; a subdomain can use CNAME. Preserve any email-related DNS records.
Add the exact custom origin to the backend allowlist before testing authentication.

The intended URLs are `https://your-domain.com/` for the website and
`https://your-domain.com/crm/` for the platform. DNS changes and certificate
issuance are verified separately from a successful static build.

`scripts/build-sites.mjs` currently uses the old Netlify hostname as its MP4 CDN.
After the new media origin is confirmed live, update that constant and publish
the Sites source through its supported workflow. Until then, visitors using the
old Sites website can still request Netlify-hosted videos. This pending step must
not be reported as completed by preparing the Pages artifact alone.
