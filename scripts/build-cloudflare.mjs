import { lstat, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const publish = join(root, '.cloudflare-publish');
const suppliedOrigin = process.env.AUREON_SITE_ORIGIN?.trim();
if (!suppliedOrigin) throw new Error('Set AUREON_SITE_ORIGIN to the HTTPS origin you control before building for Cloudflare.');
const deploymentUrl = new URL(suppliedOrigin);
if (deploymentUrl.protocol !== 'https:' || deploymentUrl.username || deploymentUrl.password
  || ![deploymentUrl.origin, `${deploymentUrl.origin}/`].includes(suppliedOrigin)) {
  throw new Error('AUREON_SITE_ORIGIN must be an HTTPS origin without credentials, a path, a query or a fragment.');
}
const deploymentOrigin = deploymentUrl.origin;
const maximumAssetSize = 25 * 1024 * 1024;
const textExtensions = new Set(['.html', '.xml', '.txt', '.css', '.js', '.svg', '.json']);
const previousSiteOrigins = ['https://aureonenterprises.com', 'https://aureon-enterprise-android-wize1007.netlify.app'];

// Keep this public allowlist aligned with build-netlify.mjs. Runtime data,
// credentials, source directories and private attachments are never copied.
const files = [
  'index.html',
  'platform.html',
  'platform.css',
  'platform.js',
  'platform-client-dark-hd.png',
  'platform-client-light-hd.png',
  'platform-client-mobile-dark-hd.png',
  'platform-client-mobile-light-hd.png',
  'paypal-mark.svg',
  'tether-mark.svg',
  'privacy-policy.html',
  'privacy-i18n.js',
  'theme-init.js',
  'theme.js',
  'light-theme.css',
  'styles.css',
  'app.js',
  'motion.js',
  'motion.css',
  'aureon-glass-dark.webp',
  'aureon-glass-light.webp',
  'aureon-loop.webp',
  'aureon-tiles.webp',
  'aureon-globe.webp',
  'orbital-interaction.js',
  'orbital-experience.css',
  'enhancements.js',
  'offer-calculator.js',
  'offer-calculator.css',
  'brand-film.css',
  'brand-film.js',
  'hero-phone-video.js',
  'hero-phone-video.css',
  'hero-android-motion-poster.jpg',
  'hero-android-motion-poster-light.jpg',
  'aureon-brand-film-poster.jpg',
  'aureon-brand-film.mp4',
  'aureon-brand-film-mobile.mp4',
  'hero-android-motion.mp4',
  'hero-android-motion-mobile.mp4',
  'hero-android-render.png',
  'hero-android-render-light.png',
  'android-offer-logo.png',
  'aureon-developer-logo-clean.png',
  'usdt-offer-logo.png',
  'og.png',
  'favicon.svg',
  'favicon.png',
  'favicon-16x16.png',
  'favicon-32x32.png',
  'favicon-48x48.png',
  'favicon-180x180.png',
  'favicon-192x192.png',
  'favicon-512x512.png',
  'robots.txt',
  'sitemap.xml'
];
const videoPaths = files.filter(file => extname(file) === '.mp4').map(file => `/${file}`);
const reservedFiles = new Set(['_worker.js', '_routes.json', '_headers', '404.html']);
const rootFiles = new Set([...files, ...reservedFiles]);

async function publicSource(file) {
  const pathname = join(root, file);
  const metadata = await lstat(pathname);
  if (!metadata.isFile()) throw new Error(`Only regular public source files are allowed: ${file}`);
  if (metadata.size > maximumAssetSize) throw new Error(`The Cloudflare asset exceeds 25 MiB: ${file}`);
  return readFile(pathname);
}

function rewritePublicText(file, contents) {
  let adjusted = contents.toString('utf8');
  for (const previousOrigin of previousSiteOrigins) adjusted = adjusted.replaceAll(previousOrigin, deploymentOrigin);
  // Pages serves clean HTML URLs. Keep the physical .html source/output file
  // for local and legacy hosting, but publish only its final URL in SEO and links.
  adjusted = adjusted.replaceAll('privacy-policy.html', 'privacy-policy').replaceAll('platform.html', 'platform');
  if (extname(file) === '.html') {
    // Root resources for Pages' clean HTML URLs. Keep external links, inline
    // data, query links and the CRM's existing hash navigation unchanged.
    adjusted = adjusted.replace(/(\s(?:src|href|data-src|data-mobile-src)\s*=\s*)(["'])([^"']+)\2/g,
      (attribute, prefix, quote, address) => /^(?:[a-z][a-z0-9+.-]*:|\/|#|\?)/i.test(address)
        ? attribute : `${prefix}${quote}/${address.replace(/^\.\//, '')}${quote}`);
  }
  return adjusted;
}

// Validate sources and the Worker entry before touching an earlier artifact.
const publicFiles = await Promise.all(files.map(async file => {
  const contents = await publicSource(file);
  return { file, contents: textExtensions.has(extname(file)) ? rewritePublicText(file, contents) : contents };
}));
await publicSource('cloudflare/worker.mjs');
const earlyTheme = await publicSource('crm/public/theme-init.js');
const { build } = await import('../crm/node_modules/vite/dist/node/index.js');
const staging = await mkdtemp(join(root, '.cloudflare-build-'));
const publicDirectory = await mkdtemp(join(tmpdir(), 'aureon-cloudflare-public-'));

try {
  await Promise.all(publicFiles.map(({ file, contents }) => writeFile(join(staging, file), contents)));

  // A temporary, minimal public directory preserves the CRM build's existing
  // allowlist. Do not use crm/public wholesale or alter crm/dist/Sites output.
  await writeFile(join(publicDirectory, 'theme-init.js'), earlyTheme);
  await build({
    root: join(root, 'crm'),
    configFile: join(root, 'crm/vite.config.js'),
    publicDir: publicDirectory,
    build: { outDir: join(staging, 'crm'), emptyOutDir: true, sourcemap: false }
  });

  // Pages advanced mode consumes this reserved file privately. Build in memory
  // so bundling the Worker cannot empty the already populated static directory.
  const workerBuild = await build({
    root,
    configFile: false,
    publicDir: false,
    build: {
      target: 'es2022',
      minify: true,
      sourcemap: false,
      write: false,
      lib: { entry: join(root, 'cloudflare/worker.mjs'), formats: ['es'], fileName: () => '_worker.js' }
    }
  });
  const bundles = Array.isArray(workerBuild) ? workerBuild : [workerBuild];
  const emitted = bundles.flatMap(bundle => bundle.output || []);
  if (emitted.length !== 1 || emitted[0].type !== 'chunk' || !emitted[0].isEntry
    || emitted[0].imports.length || emitted[0].dynamicImports.length) {
    throw new Error('The Cloudflare Worker must bundle into exactly one self-contained ESM entry without additional assets or imports.');
  }
  await writeFile(join(staging, '_worker.js'), emitted[0].code);
  await writeFile(join(staging, '_routes.json'), `${JSON.stringify({
    version: 1,
    include: ['/api', '/api/*', ...videoPaths, '/_worker.js', '/_headers', '/_routes.json'],
    exclude: []
  }, null, 2)}\n`);

  // These apply to static Assets responses. The API proxy separately preserves
  // the backend's no-store and security headers on its dynamic responses.
  await writeFile(join(staging, '_headers'), `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()

/api
  Cache-Control: no-store

/api/*
  Cache-Control: no-store

/crm
  X-Frame-Options: DENY
  Referrer-Policy: no-referrer
  X-Robots-Tag: noindex, nofollow
  Cache-Control: no-store
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'

/crm/*
  X-Frame-Options: DENY
  Referrer-Policy: no-referrer
  X-Robots-Tag: noindex, nofollow
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'

/crm/
  Cache-Control: no-store

/crm/index.html
  Cache-Control: no-store

/crm/assets/*
  Cache-Control: public, max-age=31536000, immutable

/crm/theme-init.js
  Cache-Control: no-store

/theme-init.js
  Cache-Control: no-store

/theme.js
  Cache-Control: no-store

/
  Cache-Control: no-store

/index.html
  Cache-Control: no-store

/app.js
  Cache-Control: public, max-age=0, must-revalidate

/platform
  Cache-Control: no-store

/platform/
  Cache-Control: no-store

/platform.html
  Cache-Control: no-store

/privacy-policy
  Cache-Control: no-store

/privacy-policy/
  Cache-Control: no-store

/privacy-policy.html
  Cache-Control: no-store
`);

  // A top-level 404 disables Pages' automatic SPA fallback. Aureon Platform
  // uses hash routes, so real /crm/index.html needs no catch-all rewrite and
  // missing JavaScript/CSS files retain their real 404 response.
  await writeFile(join(staging, '404.html'), `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex,nofollow">
  <title>Page not found — Aureon Enterprise</title>
  <style>
    body{margin:0;background:#101310;color:#f2f4ee;font:16px/1.6 system-ui,sans-serif;min-height:100svh;display:grid;place-items:center}
    main{box-sizing:border-box;padding:32px;max-width:600px;width:100%}
    p{color:#aeb5a7}h1{font-size:clamp(32px,8vw,52px);line-height:1.1;margin:20px 0}
    nav{display:flex;flex-wrap:wrap;gap:12px;margin-top:28px}
    a{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 20px;background:#c7ff00;color:#151a0d;text-decoration:none;font-weight:650}
    a:focus-visible{outline:2px solid #f2f4ee;outline-offset:4px}
  </style>
</head>
<body><main>
  <p>AUREON ENTERPRISE · 404</p>
  <h1>Page not found</h1>
  <p>This page may have moved. Continue to the website or open your workspace.</p>
  <nav aria-label="Continue browsing"><a href="/">Visit website</a><a href="/crm/">Open Aureon Platform</a></nav>
</main></body>
</html>
`);

  await verifyPublicTree(staging);
  await rm(publish, { recursive: true, force: true });
  await rename(staging, publish);
  console.log(`Built Aureon website + CRM for Cloudflare Pages in .cloudflare-publish (${deploymentOrigin}).`);
} finally {
  await rm(publicDirectory, { recursive: true, force: true });
  await rm(staging, { recursive: true, force: true });
}

async function verifyPublicTree(directory, prefix = '') {
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${item.name}` : item.name;
    if (item.name.startsWith('.') || /^(?:data|server|node_modules|drizzle)$/i.test(item.name)
      || /\.(?:sqlite(?:-wal|-shm)?|db|sql|map|toml|ya?ml|env|pem|key|log)$/i.test(item.name)) {
      throw new Error(`A private or unsupported file entered the publish directory: ${relative}`);
    }
    if (item.isDirectory()) {
      if (!['crm', 'crm/assets'].includes(relative) && !relative.startsWith('crm/assets/')) {
        throw new Error(`An unexpected directory entered the publish artifact: ${relative}`);
      }
      await verifyPublicTree(join(directory, item.name), relative);
      continue;
    }
    if (!item.isFile()) throw new Error(`Only regular files may be published: ${relative}`);
    if (!rootFiles.has(relative) && !['crm/index.html', 'crm/theme-init.js'].includes(relative) && !relative.startsWith('crm/assets/')) {
      throw new Error(`An unexpected file entered the publish artifact: ${relative}`);
    }
    const pathname = join(directory, item.name);
    const metadata = await lstat(pathname);
    if (metadata.size > maximumAssetSize) throw new Error(`The Cloudflare asset exceeds 25 MiB: ${relative}`);
    if (textExtensions.has(extname(item.name))) {
      const contents = await readFile(pathname, 'utf8');
      if (/https?:\/\/[^\s"'<>]*\.netlify\.app\b/i.test(contents)) {
        throw new Error(`A hardcoded Netlify URL remains in the Cloudflare artifact: ${relative}`);
      }
    }
  }
}
