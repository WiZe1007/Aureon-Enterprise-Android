# Aureon deployment

Production repository: https://github.com/WiZe1007/Aureon-Enterprise-Android

- Configured primary website: https://aureonenterprise-global.com/
- Aureon Platform: https://aureonenterprise-global.com/crm/
- Additional Pages hostname: https://www.aureonenterprise-global.com/
- Retained fallback: https://aureon-enterprise-wize1007.pages.dev/
- Deployment instructions and resource inventory: [CLOUDFLARE.md](CLOUDFLARE.md).

The domain uses Cloudflare nameservers `brian.ns.cloudflare.com` and
`tara.ns.cloudflare.com`. Apex and `www` CNAME records point to the existing Pages
project; the imported MX and SPF TXT records are preserved. Confirm custom-domain
and managed HTTPS certificate activation before completing the canonical cutover.
The site and platform share one origin, and users sign in on the new hostname
using their existing credentials.

## Automatic publication

`.github/workflows/cloudflare.yml` runs on pushes to `main` or a manual dispatch
from that branch. It installs locked dependencies, runs the regression suite,
builds the website and CRM, publishes the existing API Worker and Pages project,
and checks the published system. Releases run sequentially.
`AUREON_SITE_ORIGIN` is configured as `https://aureonenterprise-global.com` and
controls generated canonical URLs and the production checks. The API retains the
original Pages origin alongside the exact apex and `www` origins for propagation.

Required repository Actions Secrets are `CLOUDFLARE_ACCOUNT_ID` and
`CLOUDFLARE_API_TOKEN`. Runtime gateway secrets remain in Cloudflare. Database
exports, client attachments and local `.env` files must never enter GitHub or a
static deployment. Routine releases do not import or seed a database.

The first automatic production release completed successfully:
https://github.com/WiZe1007/Aureon-Enterprise-Android/actions/runs/47815428036 .

## Retired hosting

Netlify now serves only redirects to Cloudflare and its automatic builds are
stopped. The previous Sites API is retired and its source database remains frozen.
The retained Netlify/Sites build scripts are historical migration tooling, not
production deployment instructions. Do not publish them over the legacy redirect
or re-enable the old data writer. Current restore and rollback constraints are in
`CLOUDFLARE.md`.
