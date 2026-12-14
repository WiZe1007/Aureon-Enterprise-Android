import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const deploymentOrigin = process.env.AUREON_SITE_ORIGIN || "https://aureon-android.nemofresh.chatgpt.site";
// Our Cloudflare frontend serves the MP4s with byte-range support. Keep video bytes out
// of the embedded Worker asset map to avoid inflating its base64 bundle.
const mediaCdn = "https://aureon-enterprise-wize1007.pages.dev";
const files = [
  "index.html",
  "platform.html",
  "platform.css",
  "platform.js",
  "platform-client-dark-hd.png",
  "platform-client-light-hd.png",
  "platform-client-mobile-dark-hd.png",
  "platform-client-mobile-light-hd.png",
  "paypal-mark.svg",
  "tether-mark.svg",
  "privacy-policy.html",
  "privacy-i18n.js",
  "theme-init.js",
  "theme.js",
  "light-theme.css",
  "styles.css",
  "app.js",
  "motion.js",
  "motion.css",
  "aureon-glass-dark.webp",
  "aureon-glass-light.webp",
  "aureon-loop.webp",
  "aureon-tiles.webp",
  "aureon-globe.webp",
  "orbital-interaction.js",
  "orbital-experience.css",
  "enhancements.js",
  "offer-calculator.js",
  "offer-calculator.css",
  "brand-film.css",
  "brand-film.js",
  "hero-phone-video.js",
  "hero-phone-video.css",
  "hero-android-motion-poster.jpg",
  "hero-android-motion-poster-light.jpg",
  "aureon-brand-film-poster.jpg",
  "hero-android-render.png",
  "hero-android-render-light.png",
  "android-offer-logo.png",
  "aureon-developer-logo-clean.png",
  "usdt-offer-logo.png",
  "og.png",
  "favicon.svg",
  "favicon.png",
  "favicon-16x16.png",
  "favicon-32x32.png",
  "favicon-48x48.png",
  "favicon-180x180.png",
  "favicon-192x192.png",
  "favicon-512x512.png",
  "robots.txt",
  "sitemap.xml"
];

const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8"
};

const textExtensions = new Set([".css", ".html", ".js", ".svg", ".txt", ".xml"]);
const routes = {};

for (const file of files) {
  const extension = extname(file);
  const contents = await readFile(new URL(file, root));
  if ([".html", ".xml", ".txt"].includes(extension)) {
    let adjusted = contents.toString("utf8").replaceAll("https://aureonenterprises.com", deploymentOrigin);
    if (file === "index.html") adjusted = adjusted.replace(
      /(\s(?:src|data-src|data-mobile-src)\s*=\s*)(["'])((?:aureon-brand-film|hero-android-motion)(?:-mobile)?\.mp4)\2/g,
      (_, prefix, quote, filename) => `${prefix}${quote}${mediaCdn}/${filename}${quote}`
    );
    routes[`/${file}`] = { body: adjusted, encoding: "text", type: contentTypes[extension] };
    continue;
  }
  routes[`/${file}`] = {
    body: textExtensions.has(extension) ? contents.toString("utf8") : contents.toString("base64"),
    encoding: textExtensions.has(extension) ? "text" : "base64",
    type: contentTypes[extension] ?? "application/octet-stream"
  };
}

routes["/"] = routes["/index.html"];
routes["/platform"] = routes["/platform.html"];
routes["/platform/"] = routes["/platform.html"];

// Serve both products from one origin so the CRM's protected cookies and API
// requests remain same-origin. Runtime databases, credentials and uploads are
// never copied into this artifact.
const { build } = await import('../crm/node_modules/vite/dist/node/index.js');
await build({ root: fileURLToPath(new URL('../crm/', import.meta.url)), configFile: fileURLToPath(new URL('../crm/vite.config.js', import.meta.url)) });
const { readdir } = await import('node:fs/promises');
async function collect(directory, prefix) {
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const pathname = join(directory, item.name);
    if (item.isDirectory()) await collect(pathname, `${prefix}/${item.name}`);
    else {
      const extension = extname(item.name);
      const contents = await readFile(pathname);
      routes[`${prefix}/${item.name}`] = { body: textExtensions.has(extension) ? contents.toString('utf8') : contents.toString('base64'), encoding: textExtensions.has(extension) ? 'text' : 'base64', type: contentTypes[extension] || 'application/octet-stream' };
    }
  }
}
await collect(fileURLToPath(new URL('../crm/dist/', import.meta.url)), '/crm');
routes['/crm/'] = routes['/crm/index.html'];
await rm(new URL('../dist/', import.meta.url), { recursive: true, force: true });
await mkdir(new URL('../dist/.build/', import.meta.url), { recursive: true });
await writeFile(new URL('../dist/.build/assets.mjs', import.meta.url), `export default ${JSON.stringify(routes)};`);
await build({
  root: fileURLToPath(root), configFile: false,
  build: { target: 'es2022', outDir: 'dist/server', emptyOutDir: true, minify: true,
    lib: { entry: fileURLToPath(new URL('../crm/server/worker-entry.mjs', import.meta.url)), formats: ['es'], fileName: () => 'index.js' },
    rolldownOptions: { external: [/^node:/] }
  }
});
await rm(new URL('../dist/.build/', import.meta.url), { recursive: true, force: true });
await mkdir(new URL('../dist/.openai/', import.meta.url), { recursive: true });
await writeFile(new URL('../dist/.openai/hosting.json', import.meta.url), await readFile(new URL('../.openai/hosting.json', import.meta.url)));
console.log('Built Aureon website + CRM with managed D1/R2 storage.');
