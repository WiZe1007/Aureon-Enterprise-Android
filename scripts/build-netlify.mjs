import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const publish = join(root, '.netlify-publish');
const fallbackOrigin = 'https://aureon-android.nemofresh.chatgpt.site';
const suppliedOrigin = process.env.AUREON_SITE_ORIGIN || process.env.URL || process.env.DEPLOY_PRIME_URL || fallbackOrigin;
const deploymentUrl = new URL(suppliedOrigin);
if (!['https:', 'http:'].includes(deploymentUrl.protocol) || deploymentUrl.username || deploymentUrl.password) {
  throw new Error('The site origin must be an HTTP or HTTPS URL without credentials.');
}
const deploymentOrigin = deploymentUrl.origin;

// Keep this explicit public-file list aligned with build-sites.mjs, except for
// the video MP4s: Netlify serves them as public CDN assets for both sites. Never
// copy the repository root: it also contains private runtime data and server code.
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

const publicFiles = await Promise.all(files.map(async file => {
  const contents = await readFile(join(root, file));
  let adjusted = ['.html', '.xml', '.txt'].includes(extname(file))
    ? contents.toString('utf8').replaceAll('https://aureonenterprises.com', deploymentOrigin)
    : contents;
  // Pretty URLs may serve privacy-policy.html as /privacy-policy/. Keep its
  // resources and page links rooted while preserving in-page and external links.
  if (extname(file) === '.html') adjusted = adjusted.replace(/(\s(?:src|href)=)(["'])([^"']+)\2/g,
    (attribute, prefix, quote, address) => /^(?:[a-z][a-z0-9+.-]*:|\/|#|\?)/i.test(address)
      ? attribute : `${prefix}${quote}/${address.replace(/^\.\//, '')}${quote}`);
  return { file, contents: adjusted };
}));

await rm(publish, { recursive: true, force: true });
await mkdir(publish, { recursive: true });
await Promise.all(publicFiles.map(({ file, contents }) => writeFile(join(publish, file), contents)));

// Build the browser application directly into this artifact. Give Vite a
// temporary public directory containing only its explicitly allowed early theme
// script; Vite then correctly rebases that script URL under /crm/. This leaves
// the separate Sites/Worker artifact and crm/dist untouched.
const { build } = await import('../crm/node_modules/vite/dist/node/index.js');
const publicDirectory = await mkdtemp(join(tmpdir(), 'aureon-netlify-public-'));
try {
  await writeFile(join(publicDirectory, 'theme-init.js'), await readFile(join(root, 'crm/public/theme-init.js')));
  await build({
    root: join(root, 'crm'),
    configFile: join(root, 'crm/vite.config.js'),
    publicDir: publicDirectory,
    build: { outDir: join(publish, 'crm'), emptyOutDir: true, sourcemap: false }
  });
} finally {
  await rm(publicDirectory, { recursive: true, force: true });
}

// A custom 404 is also used by asset guards before the scoped CRM SPA rewrite.
await writeFile(join(publish, '404.html'), `<!doctype html>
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
  <nav aria-label="Continue browsing"><a href="/">Visit website</a><a href="/crm/">Open CRM</a></nav>
</main></body>
</html>
`);

// Fail the build if a future configuration change introduces runtime/private
// files, source maps, or symlinks into the publish tree.
async function verifyPublicTree(directory, prefix = '') {
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${item.name}` : item.name;
    if (item.name.startsWith('.') || /^(?:data|server|node_modules|drizzle)$/i.test(item.name)
      || /\.(?:sqlite(?:-wal|-shm)?|db|sql|map|toml|ya?ml|env)$/i.test(item.name)) {
      throw new Error(`A private or unsupported file entered the publish directory: ${relative}`);
    }
    if (item.isDirectory()) await verifyPublicTree(join(directory, item.name), relative);
    else if (!item.isFile()) throw new Error(`Only regular public files may be published: ${relative}`);
  }
}
await verifyPublicTree(publish);
console.log(`Built Aureon website + CRM for Netlify in .netlify-publish (${deploymentOrigin}).`);
