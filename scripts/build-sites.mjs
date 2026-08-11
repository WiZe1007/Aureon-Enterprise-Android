import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const output = new URL("../dist/server/", import.meta.url);
const files = [
  "index.html",
  "privacy-policy.html",
  "styles.css",
  "app.js",
  "hero-android-render.png",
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
  ".svg": "image/svg+xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8"
};

const textExtensions = new Set([".css", ".html", ".js", ".svg", ".txt", ".xml"]);
const routes = {};

for (const file of files) {
  const extension = extname(file);
  const contents = await readFile(new URL(file, root));
  routes[`/${file}`] = {
    body: textExtensions.has(extension) ? contents.toString("utf8") : contents.toString("base64"),
    encoding: textExtensions.has(extension) ? "text" : "base64",
    type: contentTypes[extension] ?? "application/octet-stream"
  };
}

routes["/"] = routes["/index.html"];

const worker = `const routes = ${JSON.stringify(routes)};

function decodeBase64(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const pathname = url.pathname !== "/" && url.pathname.endsWith("/")
      ? url.pathname.slice(0, -1)
      : url.pathname;
    const asset = routes[pathname] ?? routes[pathname + ".html"];

    if (!asset) {
      return new Response("Not found", { status: 404 });
    }

    const body = asset.encoding === "base64" ? decodeBase64(asset.body) : asset.body;
    const headers = new Headers({ "Content-Type": asset.type });
    if (pathname !== "/" && pathname !== "/index.html") {
      headers.set("Cache-Control", "public, max-age=86400");
    }

    return new Response(body, { status: 200, headers });
  }
};
`;

await rm(new URL("../dist/", import.meta.url), { recursive: true, force: true });
await mkdir(output, { recursive: true });
await writeFile(join(fileURLToPath(output), "index.js"), worker);
