import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

// Read-only production checks: /api/auth/session intentionally is not called,
// because creating an anonymous session writes to the production database.
const origin = process.env.AUREON_SITE_ORIGIN || 'https://aureonenterprise-global.com';
// A diagnostic check can target www while retaining the primary canonical host.
const canonicalOrigin = process.env.AUREON_CANONICAL_ORIGIN || origin;
const pagesOrigin = 'https://aureon-enterprise-wize1007.pages.dev';
const apiOrigin = 'https://aureon-platform-api.nemofresh8.workers.dev';
const parsed = new URL(origin);
assert.equal(parsed.protocol, 'https:');
assert.equal(parsed.origin, origin, 'AUREON_SITE_ORIGIN must be a bare HTTPS origin');
assert.equal(parsed.username, '');
assert.equal(parsed.password, '');
assert.equal(new URL(canonicalOrigin).origin, canonicalOrigin, 'The canonical address must be a bare origin');
assert.equal(new URL(canonicalOrigin).protocol, 'https:');

async function get(address, headers = {}) {
  return fetch(address, {
    redirect: 'manual',
    headers: { 'Cache-Control': 'no-cache', ...headers },
    signal: AbortSignal.timeout(15_000)
  });
}

function assertDarkThemeMarkup(html, name, controls = true) {
  const root = html.match(/<html\b[^>]*>/i)?.[0] || '';
  assert.match(root, /\bdata-aureon-theme=["']dark["']/i, `${name} must start in Aureon's own dark theme`);
  assert.doesNotMatch(root, /\sdata-theme=/i, `${name} must not depend on a generic extension-owned theme attribute`);
  if (controls) {
    assert.match(html, /\bdata-aureon-theme-toggle(?:\s|=|>)/i, `${name} must expose Aureon's own theme button`);
  }
}

function declaredAsset(html, tag, attribute, pathname) {
  const matches = [...html.matchAll(new RegExp(`<${tag}\\b[^>]*\\b${attribute}=["']([^"']+)["']`, 'gi'))];
  const address = matches.map(([, value]) => new URL(value, origin)).find(url => url.origin === origin && url.pathname === pathname);
  assert.ok(address, `The page must declare ${pathname}`);
  return address;
}

function assertOwnedThemeScript(source, name) {
  assert.match(source, /dataset\.aureonTheme|["']data-aureon-theme["']/, `${name} must use Aureon's private theme namespace`);
  assert.doesNotMatch(source, /\bdataset\.theme\s*=|\.setAttribute\(\s*["']data-theme["']\s*,/, `${name} must not write the generic theme attribute`);
}

async function verifyThemeScript(html, pathname, name, controls = false) {
  const asset = await get(declaredAsset(html, 'script', 'src', pathname));
  assert.equal(asset.status, 200, `${name} must load`);
  assert.match(asset.headers.get('content-type') || '', /(?:java|ecma)script/i);
  const source = await asset.text();
  assertOwnedThemeScript(source, name);
  if (controls) assert.match(source, /data-aureon-theme-toggle/, `${name} must listen only to Aureon's own theme controls`);
}

function assertOwnedThemeStyles(source, name) {
  assert.match(source, /:root\[data-aureon-theme\s*=\s*(?:["']light["']|light)\]/, `${name} must scope light mode to Aureon's private theme attribute`);
  assert.doesNotMatch(source, /:root\[data-theme\s*=/, `${name} must ignore generic theme attributes injected by extensions`);
}

async function verify() {
  const homepage = await get(`${origin}/`);
  assert.equal(homepage.status, 200, 'Website must return HTTP 200');
  assert.match(homepage.headers.get('content-type') || '', /text\/html/i);
  const homeHtml = await homepage.text();
  assertDarkThemeMarkup(homeHtml, 'Website');
  await verifyThemeScript(homeHtml, '/theme-init.js', 'Website first-paint theme script');
  await verifyThemeScript(homeHtml, '/theme.js', 'Website theme runtime', true);
  const themeStyles = await get(declaredAsset(homeHtml, 'link', 'href', '/light-theme.css'));
  assert.equal(themeStyles.status, 200, 'Website theme stylesheet must load');
  assert.match(themeStyles.headers.get('content-type') || '', /text\/css/i);
  assertOwnedThemeStyles(await themeStyles.text(), 'Website theme stylesheet');
  assert.match(homeHtml, /<title>[^<]*Aureon/i);
  assert.equal(homeHtml.match(/<link\b[^>]*\brel=["']canonical["'][^>]*\bhref=["']([^"']+)["']/i)?.[1], `${canonicalOrigin}/`, 'Homepage canonical must use the primary domain');
  assert.doesNotMatch(homepage.headers.get('x-robots-tag') || '', /noindex/i, 'The public website must remain indexable');
  assert.doesNotMatch(homeHtml, /<meta\b[^>]*\bname=["']robots["'][^>]*\bcontent=["'][^"']*noindex/i);
  const structured = [...homeHtml.matchAll(/<script\b[^>]*\btype=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
    .flatMap(([, json]) => { const value = JSON.parse(json); return value['@graph'] || [value]; });
  assert.ok(structured.some(item => item['@type'] === 'WebSite' && item.name === 'Aureon Enterprise' && item.url === `${canonicalOrigin}/`), 'Google site-name markup must describe the canonical website');
  assert.match(homeHtml, /class="platform-link"[^>]*href="\/platform"/, 'Website navigation must open the platform introduction');

  assert.doesNotMatch(homeHtml, /brand-cursor\.(?:css|js)|aureon-cursor/i, 'The website must use the system cursor');

  const platformInfo = await get(`${origin}/platform`);
  assert.equal(platformInfo.status, 200, 'The platform introduction must load without a redirect');
  const platformInfoHtml = await platformInfo.text();
  assertDarkThemeMarkup(platformInfoHtml, 'Platform introduction');
  assert.doesNotMatch(platformInfoHtml, /brand-cursor\.(?:css|js)|aureon-cursor/i, 'The platform introduction must use the system cursor');
  assert.equal(platformInfoHtml.match(/<link\b[^>]*\brel=["']canonical["'][^>]*\bhref=["']([^"']+)["']/i)?.[1], `${canonicalOrigin}/platform`);
  assert.doesNotMatch(platformInfo.headers.get('x-robots-tag') || '', /noindex/i, 'The platform introduction must be indexable');
  assert.doesNotMatch(platformInfoHtml, /<meta\b[^>]*\bname=["']robots["'][^>]*\bcontent=["'][^"']*noindex/i);
  assert.match(platformInfoHtml, /href="\/crm\/"/, 'The introduction must provide a direct platform entry');
  assert.doesNotMatch(platformInfoHtml, /data-px-view|px-team-tab|Team view/i, 'The public platform page must show only the client experience');
  assert.match(platformInfoHtml, /platform-client-dark-hd\.png/, 'The page must display an actual client dashboard capture');
  for (const path of ['/platform.css', '/platform.js']) {
    const asset = await get(`${origin}${path}`);
    assert.equal(asset.status, 200, `${path} must load`);
    assert.match(asset.headers.get('content-type') || '', path.endsWith('.css') ? /text\/css/i : /(?:java|ecma)script/i);
  }
  for (const name of ['platform-client-dark-hd.png', 'platform-client-light-hd.png', 'platform-client-mobile-dark-hd.png', 'platform-client-mobile-light-hd.png']) {
    const capture = await get(`${origin}/${name}`);
    assert.equal(capture.status, 200, `${name} must load`);
    assert.match(capture.headers.get('content-type') || '', /image\/png/i);
    const bytes = new Uint8Array(await capture.arrayBuffer());
    assert.ok(bytes.length > 10000 && bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71, `${name} must contain a PNG screenshot`);
    const dimensions = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const expected = name.includes('mobile') ? [780, 1688] : [2880, 2000];
    assert.equal(dimensions.getUint32(16), expected[0], `${name} must retain native double-density width`);
    assert.equal(dimensions.getUint32(20), expected[1], `${name} must retain native double-density height`);
  }
  for (const name of ['paypal-mark.svg', 'tether-mark.svg']) {
    const mark = await get(`${origin}/${name}`);
    assert.equal(mark.status, 200, `${name} must load`);
    assert.match(mark.headers.get('content-type') || '', /image\/svg\+xml/i);
    const svg = await mark.text();
    assert.match(svg, /<svg\b/);
    assert.doesNotMatch(svg, /<script\b|\bonload\s*=/i);
  }

  const privacy = await get(`${origin}/privacy-policy`);
  assert.equal(privacy.status, 200, 'The privacy canonical must load without a redirect');
  const privacyHtml = await privacy.text();
  assertDarkThemeMarkup(privacyHtml, 'Privacy page');
  assert.equal(privacyHtml.match(/<link\b[^>]*\brel=["']canonical["'][^>]*\bhref=["']([^"']+)["']/i)?.[1], `${canonicalOrigin}/privacy-policy`);
  const robots = await get(`${origin}/robots.txt`);
  assert.equal(robots.status, 200);
  assert.ok((await robots.text()).includes(`Sitemap: ${canonicalOrigin}/sitemap.xml`), 'Robots must advertise the canonical sitemap');
  const sitemap = await get(`${origin}/sitemap.xml`);
  assert.equal(sitemap.status, 200);
  const locations = [...(await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, address]) => address);
  assert.ok(locations.includes(`${canonicalOrigin}/`) && locations.includes(`${canonicalOrigin}/privacy-policy`) && locations.includes(`${canonicalOrigin}/platform`));
  for (const address of locations) {
    const url = new URL(address);
    assert.equal(url.origin, canonicalOrigin, 'Sitemap URLs must use the canonical origin');
    assert.ok(!url.hash && !url.search && !/^\/(?:crm|api)(?:\/|$)/.test(url.pathname), 'Private workspaces and URL fragments must stay out of the sitemap');
  }

  const platform = await get(`${origin}/crm/`);
  assert.equal(platform.status, 200, 'Platform must return HTTP 200');
  assert.match(platform.headers.get('content-type') || '', /text\/html/i);
  assert.match(platform.headers.get('x-robots-tag') || '', /noindex/i, 'The private platform must stay out of search results');
  const html = await platform.text();
  assertDarkThemeMarkup(html, 'Private platform', false);
  await verifyThemeScript(html, '/crm/theme-init.js', 'Platform first-paint theme script');
  assert.match(html, /<title>Aureon Platform<\/title>/);
  const icons = [...html.matchAll(/<link\b[^>]*\brel=["'](?:icon|apple-touch-icon)["'][^>]*\bhref=["'](\/crm\/assets\/[^"']+\.png)["']/g)];
  assert.ok(icons.length, 'Platform must declare its bundled Aureon favicon');
  for (const [, path] of icons) {
    const icon = await get(new URL(path, origin));
    assert.equal(icon.status, 200, 'Platform icon must load');
    assert.match(icon.headers.get('content-type') || '', /image\/png/i);
    const bytes = new Uint8Array(await icon.arrayBuffer());
    assert.deepEqual([...bytes.slice(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'Platform icon must contain a PNG image');
  }
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=["'](\/crm\/assets\/[^"']+\.js)["']/g)];
  assert.ok(scripts.length, 'Platform must include its built JavaScript');
  let platformJavaScript = '';
  for (const [, path] of scripts) {
    const asset = await get(new URL(path, origin));
    assert.equal(asset.status, 200, 'Platform JavaScript must load');
    assert.match(asset.headers.get('content-type') || '', /(?:java|ecma)script/i);
    const source = await asset.text();
    assert.ok(source.length, 'Platform JavaScript must not be empty');
    platformJavaScript += `\n${source}`;
  }
  assertOwnedThemeScript(platformJavaScript, 'Platform JavaScript');

  const styles = [...html.matchAll(/<link\b[^>]*\bhref=["'](\/crm\/assets\/[^"']+\.css)["']/g)];
  assert.ok(styles.length, 'Platform must include its built stylesheet');
  let platformStyles = '';
  for (const [, path] of styles) {
    const asset = await get(new URL(path, origin));
    assert.equal(asset.status, 200, 'Platform stylesheet must load');
    assert.match(asset.headers.get('content-type') || '', /text\/css/i);
    const source = await asset.text();
    assert.ok(source.length, 'Platform stylesheet must not be empty');
    platformStyles += `\n${source}`;
  }
  assertOwnedThemeStyles(platformStyles, 'Platform stylesheet');

  // Browser mutations send Origin. An Origin-less probe would miss a custom
  // hostname omitted from the API allowlist even while sign-in was broken.
  const health = await get(`${origin}/api/health`, { Origin: origin });
  assert.equal(health.status, 200, 'Pages gateway and platform database must be ready');
  assert.deepEqual(await health.json(), { ok: true });

  if (origin !== pagesOrigin) {
    const previousHost = await get(`${pagesOrigin}/api/health`, { Origin: pagesOrigin });
    assert.equal(previousHost.status, 200, 'The original Pages hostname must remain usable during domain propagation');
    assert.deepEqual(await previousHost.json(), { ok: true });
  }

  const unrelated = await get(`${origin}/api/health`, { Origin: 'https://untrusted.aureon.example' });
  assert.equal(unrelated.status, 403, 'The gateway must reject an unrelated browser Origin');
  assert.equal((await unrelated.json()).error?.code, 'origin_rejected');

  const direct = await get(`${apiOrigin}/api/health`);
  assert.equal(direct.status, 403, 'Private API must reject calls outside the Pages gateway');
  assert.equal((await direct.json()).error?.code, 'proxy_required');

  const video = await get(`${origin}/hero-android-motion.mp4`, { Range: 'bytes=0-1' });
  assert.equal(video.status, 206, 'Hero video must support byte-range playback');
  assert.match(video.headers.get('content-range') || '', /^bytes 0-1\/\d+$/);
  assert.equal((await video.arrayBuffer()).byteLength, 2);
}

// Allow edge propagation after a successful deployment, then fail the release
// visibly if the website, compiled platform, private gateway or video breaks.
let finalError;
for (let attempt = 1; attempt <= 12; attempt++) {
  try {
    await verify();
    console.log('Cloudflare release verified: website SEO/canonical/sitemap, private platform indexing policy, platform JavaScript, browser Origin checks, API/database readiness, original Pages hostname, private API boundary and video playback.');
    finalError = undefined;
    break;
  } catch (error) {
    finalError = error;
    if (attempt < 12) {
      console.log(`Cloudflare verification attempt ${attempt}/12 is waiting for deployment propagation.`);
      await delay(5_000);
    }
  }
}
if (finalError) throw finalError;
