# Netlify deployment from GitHub

Repository: https://github.com/WiZe1007/Aureon-Enterprise-Android

Production website: https://aureon-enterprise-android-wize1007.netlify.app/

Production CRM: https://aureon-enterprise-android-wize1007.netlify.app/crm/

Netlify project: `d6fb8026-30f5-4468-aec2-dec0b941812d`, team `wize1007`.

Publish the `main` branch with the repository's `netlify.toml`. It pins Node 24,
installs the CRM's frozen pnpm dependencies, and runs `npm run build:netlify`.
The publish directory is `.netlify-publish/`. Subsequent GitHub pushes should
trigger Netlify builds through the Netlify GitHub App's repository connection.
Do not enable a paid plan or automatic credit purchases for the free deployment.

The website and CRM browser application run on Netlify. The existing Sites
Worker continues to own the persistent D1 database and private R2 files:
https://aureon-android.nemofresh.chatgpt.site . No local SQLite databases, uploads,
environment files, operator setup links, or server source enter the public
static artifact. The `main` source branch itself contains the server code needed
to maintain that separate backend.

## Runtime configuration

After the Netlify site exists, configure these values without committing them:

1. Generate a random secret of at least 32 bytes. Set `AUREON_PROXY_SECRET` to the
   same value in Netlify (Functions scope) and the Sites backend. This is a
   server-only secret; never prefix it with `VITE_`.
2. Update Sites `AUREON_PUBLIC_ORIGIN` to include both the existing Sites origin
   and the exact production Netlify origin, separated by a comma. Authorize only
   a site controlled by the owner. Do not allow `*.netlify.app` or arbitrary
   deploy-preview origins.
3. Publish the backend source with `scripts/build-sites.mjs` through the existing
   Sites project, then trigger the repository-backed Netlify production build.

`netlify/edge-functions/crm-api.js` handles `/api/*`. It forwards browser Origin,
cookies, CSRF and Fetch Metadata unchanged; signs the trusted visitor IP for
rate limiting; streams uploads/downloads; and disables response caching. The
backend verifies this signature before using the forwarded IP. Missing proxy
configuration returns an error instead of falling back to an unsigned API.

Client registration uses `/crm/`. Existing Sites users use the same credentials
on Netlify and receive a separate host-only browser session. First-team setup,
when still unused, remains available from the owner's private local handoff.

## Verification

Run `node --test crm/tests/*.test.mjs` and `npm run build:netlify` with Node 24.
After publication verify the production URL, CRM assets, language and theme
controls, and the API cookie roundtrip. `/api/dashboard` must reject anonymous
requests; API responses must be `no-store`; missing CRM assets must return 404.
Do not copy demo records into the hosted database for verification.

Netlify Free has usage limits. The database/files remain on Sites and follow
Sites' separate hosting terms; moving the frontend does not migrate that data
or change the backend's billing conditions.
