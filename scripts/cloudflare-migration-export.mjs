import { Buffer } from 'node:buffer';
import { createHash, createHmac } from 'node:crypto';
import { chmod, lstat, mkdir, mkdtemp, open, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createCloudflareMigrationBackup } from './cloudflare-migration-import.mjs';

const sourceOrigin = 'https://aureon-android.nemofresh.chatgpt.site';
const prefix = '/_aureon_migration/v1/';
const maximumJsonBytes = 8 * 1024 * 1024;
const maximumObjectBytes = 5 * 1024 * 1024 * 1024;
const failure = () => { throw new Error('Migration export failed.'); };

async function absent(pathname) {
  try { await lstat(pathname); } catch (error) { if (error.code === 'ENOENT') return; failure(); }
  failure();
}

function validateInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).some(name => !['origin', 'key', 'outputDirectory'].includes(name))
    || input.origin !== sourceOrigin || typeof input.key !== 'string'
    || !/^[a-f0-9]{64,1024}$/i.test(input.key) || input.key.length % 2
    || typeof input.outputDirectory !== 'string' || !isAbsolute(input.outputDirectory)
    || input.outputDirectory.includes('\0') || input.outputDirectory.toLowerCase().includes(input.key.toLowerCase())) failure();
  return { key: Buffer.from(input.key, 'hex'), outputDirectory: resolve(input.outputDirectory) };
}

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.keys(value).sort().map(name => `${JSON.stringify(name)}:${canonical(value[name])}`).join(',')}}`;
}

function inventoryFingerprint(objects) {
  return createHash('sha256').update(canonical(objects.map(object => ({ key: object.key, size: object.size, etag: object.etag,
    httpMetadata: object.httpMetadata ?? null, customMetadata: object.customMetadata ?? null,
    storageClass: object.storageClass ?? null })).sort((left, right) => left.key < right.key ? -1 : left.key > right.key ? 1 : 0))).digest('hex');
}

async function responseJson(response) {
  if (!(response.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) failure();
  const reader = response.body?.getReader();
  if (!reader) failure();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0, text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximumJsonBytes) { await reader.cancel(); failure(); }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } finally { reader.releaseLock(); }
  return JSON.parse(text);
}

/**
 * Download a complete, private LOCAL migration backup. All network operations
 * are GETs to the one source origin above. fetchImpl/schemaSql are test-only DI;
 * neither is accepted from stdin. Secrets are never persisted or logged.
 */
export async function runMigrationExport(input, { fetchImpl = globalThis.fetch, now = Date.now, schemaSql } = {}) {
  let staging, key;
  try {
    const validated = validateInput(input);
    key = validated.key;
    const target = validated.outputDirectory;
    await absent(target);
    if (typeof fetchImpl !== 'function') failure();
    let previousTimestamp = 0, manifest;
    async function get(pathname, query = {}, { binary = false, initial = false } = {}) {
      const url = new URL(`${prefix}${pathname}`, sourceOrigin);
      if (url.origin !== sourceOrigin || !url.pathname.startsWith(prefix)) failure();
      for (const [name, value] of Object.entries(query)) if (value !== null) url.searchParams.set(name, value);
      const currentTime = now();
      if (!Number.isSafeInteger(currentTime) || currentTime < 0) failure();
      const timestamp = String(Math.max(currentTime, previousTimestamp + 1));
      previousTimestamp = Number(timestamp);
      const signature = createHmac('sha256', key).update(`${timestamp}\nGET\n${url.pathname}${url.search}`).digest('hex');
      const response = await fetchImpl(url, {
        method: 'GET', redirect: 'error', signal: AbortSignal.timeout(120000),
        headers: { Authorization: `AureonMigration ${timestamp}:${signature}`,
          Accept: binary ? 'application/octet-stream' : 'application/json',
          'Accept-Encoding': 'identity',
          'Cache-Control': 'no-store', ...(initial ? {} : { 'If-Match': `"${manifest.manifestId}"` }) }
      });
      if (!response || response.status !== 200) { await response?.body?.cancel().catch(() => {}); failure(); }
      if (binary) {
        if (response.headers.get('x-aureon-migration-manifest') !== manifest.manifestId) {
          await response.body?.cancel().catch(() => {}); failure();
        }
        return response;
      }
      const body = await responseJson(response);
      if (body?.version !== 1 || !/^[a-f0-9]{64}$/.test(body.manifestId || '')
        || response.headers.get('x-aureon-migration-manifest') !== body.manifestId
        || (!initial && body.manifestId !== manifest.manifestId)) failure();
      if (pathname === 'manifest' && response.headers.get('etag') !== `"${body.manifestId}"`) failure();
      return body;
    }

    manifest = await get('manifest', {}, { initial: true });
    const foreignKeyCheck = await get('foreign-key-check');
    if (foreignKeyCheck.ok !== true || !Array.isArray(foreignKeyCheck.violations) || foreignKeyCheck.violations.length) failure();

    async function listObjects() {
      const objects = [], cursors = new Set(), keys = new Set();
      let cursor = null;
      while (true) {
        const page = await get('objects', { cursor });
        if (!Array.isArray(page.objects) || page.objects.length > 50 || typeof page.end !== 'boolean') failure();
        for (const object of page.objects) {
          if (!object || typeof object.key !== 'string' || !object.key || object.key.includes('\0')
            || Buffer.byteLength(object.key, 'utf8') > 1024 || keys.has(object.key)
            || !Number.isSafeInteger(object.size) || object.size < 0 || object.size > maximumObjectBytes
            || typeof object.etag !== 'string' || !object.etag) failure();
          keys.add(object.key);
          objects.push(object);
        }
        if (page.end) {
          if (page.continuation !== null) failure();
          return objects;
        }
        if (typeof page.continuation !== 'string' || !page.continuation || page.continuation.length > 8192
          || cursors.has(page.continuation)) failure();
        cursors.add(page.continuation);
        cursor = page.continuation;
      }
    }

    // Capture all R2 metadata before beginning the database backup. Stored
    // object metadata comes exclusively from this inventory, never GET headers.
    const initialObjects = await listObjects();
    const initialInventoryHash = inventoryFingerprint(initialObjects);
    await mkdir(dirname(target), { recursive: true, mode: 0o700 });
    staging = await mkdtemp(join(dirname(target), '.aureon-export-'));
    await chmod(staging, 0o700);
    async function* pagesForTable(name) {
      let after = null;
      const seen = new Set();
      while (true) {
        const page = await get(`tables/${encodeURIComponent(name)}`, { after });
        yield page;
        if (page.end === true) return;
        if (typeof page.continuation !== 'string' || !page.continuation || seen.has(page.continuation)) failure();
        seen.add(page.continuation);
        after = page.continuation;
      }
    }
    const backup = await createCloudflareMigrationBackup({ manifest, foreignKeyCheck, pagesForTable,
      outputDirectory: join(staging, 'database'), ...(schemaSql === undefined ? {} : { schemaSql }) });
    await mkdir(join(staging, 'objects'), { mode: 0o700 });
    const inventory = [];
    let totalBytes = 0;
    for (const object of initialObjects) {
      const filename = `${createHash('sha256').update(object.key, 'utf8').digest('hex')}.bin`;
      const response = await get('object', { key: object.key }, { binary: true });
      if (response.headers.get('content-length') !== String(object.size)
        || !['', 'identity'].includes(response.headers.get('content-encoding') || '')
        || (/^[A-Za-z0-9_-]{1,200}$/.test(object.etag) && response.headers.get('etag') !== `"${object.etag}"`)) {
        await response.body?.cancel().catch(() => {}); failure();
      }
      const file = await open(join(staging, 'objects', filename), 'wx', 0o600);
      const sha256 = createHash('sha256'), md5 = createHash('md5');
      const reader = response.body?.getReader();
      let size = 0;
      try {
        if (!reader && object.size) failure();
        if (reader) while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > object.size) { await reader.cancel(); failure(); }
          sha256.update(value); md5.update(value);
          await file.writeFile(value);
        }
        if (size !== object.size) failure();
        const digest = sha256.digest('hex'), md5Digest = md5.digest('hex');
        if (/^[a-f0-9]{32}$/i.test(object.etag) && md5Digest !== object.etag.toLowerCase()) failure();
        await file.sync();
        inventory.push({ ...object, filename, sha256: digest, md5: md5Digest });
        totalBytes += size;
        if (!Number.isSafeInteger(totalBytes)) failure();
      } finally {
        if (reader) { await reader.cancel().catch(() => {}); reader.releaseLock(); }
        await file.close();
      }
    }

    if (inventoryFingerprint(await listObjects()) !== initialInventoryHash) failure();
    const finalManifest = await get('manifest');
    if (finalManifest.manifestId !== manifest.manifestId) failure();
    const finalForeignKeys = await get('foreign-key-check');
    if (finalForeignKeys.ok !== true || !Array.isArray(finalForeignKeys.violations) || finalForeignKeys.violations.length) failure();
    const summary = { tableCount: backup.summary.tables.length,
      rowCount: backup.summary.tables.reduce((sum, table) => sum + BigInt(table.rows), 0n).toString(),
      databaseBackupDirectory: join(target, 'database'), objectCount: inventory.length, totalBytes };
    await writeFile(join(staging, 'objects.json'), JSON.stringify({ version: 1, manifestId: manifest.manifestId,
      sourceInventorySha256: initialInventoryHash, complete: true, objects: inventory }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    await writeFile(join(staging, 'export-complete.json'), JSON.stringify({ ...summary, complete: true }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    await absent(target);
    await rename(staging, target);
    staging = null;
    return summary;
  } catch {
    if (staging) await rm(staging, { recursive: true, force: true }).catch(() => {});
    failure();
  } finally { key?.fill(0); }
}

async function readPrivateInput() {
  if (!process.stdin.isTTY) {
    let input = '';
    process.stdin.setEncoding('utf8');
    for await (const chunk of process.stdin) {
      input += chunk;
      if (Buffer.byteLength(input, 'utf8') > 65536) failure();
    }
    return JSON.parse(input);
  }
  return new Promise((resolveInput, rejectInput) => {
    let input = '';
    const cleanup = () => {
      process.stdin.off('data', receive);
      process.stdin.off('error', reject);
      process.stdin.off('end', reject);
      process.stdin.setRawMode(false);
      process.stdin.pause();
    };
    const reject = () => { cleanup(); rejectInput(new Error('Migration export failed.')); };
    const receive = chunk => {
      for (const character of chunk) {
        if (character === '\u0003' || character === '\u0004') { reject(); return; }
        if (character === '\r' || character === '\n') {
          cleanup();
          try { resolveInput(JSON.parse(input)); } catch { rejectInput(new Error('Migration export failed.')); }
          return;
        }
        if (character === '\u007f' || character === '\b') input = [...input].slice(0, -1).join('');
        else input += character;
        if (Buffer.byteLength(input, 'utf8') > 65536) { reject(); return; }
      }
    };
    process.stdin.setEncoding('utf8');
    process.stdin.setRawMode(true);
    process.stdin.on('data', receive);
    process.stdin.on('error', reject);
    process.stdin.on('end', reject);
    process.stdout.write('READY\n');
    process.stdin.resume();
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (process.argv.length !== 2) failure();
    const result = await runMigrationExport(await readPrivateInput());
    process.stdout.write(JSON.stringify(result) + '\n');
  } catch {
    process.stderr.write('Migration export failed.\n');
    process.exitCode = 1;
  }
}
