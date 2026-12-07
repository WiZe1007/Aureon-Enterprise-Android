# Aureon deployment

Production repository: https://github.com/WiZe1007/Aureon-Enterprise-Android

- Website: https://aureon-enterprise-wize1007.pages.dev/
- Aureon Platform: https://aureon-enterprise-wize1007.pages.dev/crm/
- Deployment instructions and resource inventory: [CLOUDFLARE.md](CLOUDFLARE.md).

## Automatic publication

`.github/workflows/cloudflare.yml` runs on pushes to `main` or a manual dispatch
from that branch. It installs locked dependencies, runs the regression suite,
builds the website and CRM, publishes the existing API Worker and Pages project,
and checks the published system. Releases run sequentially.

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
