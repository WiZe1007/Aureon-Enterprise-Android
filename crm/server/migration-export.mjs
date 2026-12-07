import { Buffer } from 'node:buffer';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const prefix = '/_aureon_migration/v1/';
const pageSize = 50;
const maximumLifetime = 24 * 60 * 60 * 1000;
const maximumClockSkew = 60 * 1000;
const identifier = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const supportedTypes = new Set(['INTEGER', 'TEXT', 'REAL', 'BLOB', 'NUMERIC']);
// Confirmed Sites-owned deployment ledger, not CRM business data. Its
// AUTOINCREMENT/TIMESTAMP schema is managed by the previous hosting provider.
const internalTable = name => name === '__appgarden_migrations' || /^(?:sqlite_|_cf_)/i.test(name);
const minimumInteger = -(1n << 63n);
const maximumInteger = (1n << 63n) - 1n;

class ExportError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function unavailable() { throw new ExportError(503, 'migration_export_unavailable'); }
function unsupported() { throw new ExportError(503, 'migration_schema_unsupported'); }
function invalid() { throw new ExportError(400, 'migration_request_invalid'); }

function privateHeaders() {
  return new Headers({
    'Cache-Control': 'private, no-store, max-age=0',
    'CDN-Cache-Control': 'no-store',
    Pragma: 'no-cache',
    Expires: '0',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    Vary: 'Authorization'
  });
}

function json(status, value, extraHeaders = {}) {
  const headers = privateHeaders();
  headers.set('Content-Type', 'application/json; charset=utf-8');
  for (const [name, content] of Object.entries(extraHeaders)) headers.set(name, content);
  return new Response(JSON.stringify(value), { status, headers });
}

function notFound() {
  return json(404, { error: { code: 'not_found', message: 'Not found.' } });
}

function enabledKey(env, now) {
  const key = env.AUREON_MIGRATION_EXPORT_KEY;
  const expires = env.AUREON_MIGRATION_EXPORT_EXPIRES;
  if (!Number.isSafeInteger(now) || now < 0 || env.AUREON_MIGRATION_FREEZE !== '1' || typeof key !== 'string'
    || !/^[a-f0-9]{64,1024}$/i.test(key) || key.length % 2
    || (typeof env.AUREON_PROXY_SECRET === 'string' && key.toLowerCase() === env.AUREON_PROXY_SECRET.toLowerCase())
    || typeof expires !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(expires)) return null;
  const expiry = Date.parse(expires);
  const canonical = expires.includes('.') ? expires : expires.replace('Z', '.000Z');
  if (!Number.isFinite(expiry) || new Date(expiry).toISOString() !== canonical
    || expiry <= now || expiry - now > maximumLifetime) return null;
  return Buffer.from(key, 'hex');
}

function authorized(request, key, now) {
  const authorization = request.headers.get('authorization');
  const match = /^AureonMigration (\d{13}):([a-f0-9]{64})$/i.exec(authorization || '');
  if (!match || Math.abs(now - Number(match[1])) > maximumClockSkew) return false;
  const url = new URL(request.url);
  const payload = `${match[1]}\nGET\n${url.pathname}${url.search}`;
  const expected = createHmac('sha256', key).update(payload).digest();
  const supplied = Buffer.from(match[2], 'hex');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function parameters(url, allowed) {
  for (const name of url.searchParams.keys()) {
    if (!allowed.includes(name) || url.searchParams.getAll(name).length !== 1) invalid();
  }
}

function quoted(name) {
  if (typeof name !== 'string' || !identifier.test(name)) unsupported();
  return `"${name}"`;
}

function integer(value, { nonnegative = false } = {}) {
  if (typeof value !== 'string' || !/^-?(?:0|[1-9]\d*)$/.test(value)) unavailable();
  let parsed;
  try { parsed = BigInt(value); } catch { unavailable(); }
  if (String(parsed) !== value || parsed < minimumInteger || parsed > maximumInteger || (nonnegative && parsed < 0n)) unavailable();
  return value;
}

function cursor(value) {
  try { return integer(value); } catch { invalid(); }
}

function resultRows(result) {
  if (!result || result.success === false || !Array.isArray(result.results)) unavailable();
  return result.results;
}

async function all(db, sql, values = []) {
  const statement = db.prepare(sql);
  return resultRows(await (values.length ? statement.bind(...values) : statement).all());
}

async function batch(db, statements) {
  if (typeof db.batch !== 'function') unavailable();
  const results = await db.batch(statements);
  if (!Array.isArray(results) || results.length !== statements.length) unavailable();
  return results.map(resultRows);
}

function columnsFor(rows, listRow) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 49 || listRow.ncol !== rows.length) unsupported();
  const names = new Set();
  return rows.map((column, index) => {
    if (column.cid !== index || !identifier.test(column.name || '')
      || /^(?:rowid|_rowid_|oid)$/i.test(column.name) || names.has(column.name.toLowerCase())
      || typeof column.type !== 'string' || !supportedTypes.has(column.type.trim().toUpperCase())
      || ![0, 1].includes(column.notnull) || !Number.isSafeInteger(column.pk) || column.pk < 0
      || !(column.dflt_value === null || typeof column.dflt_value === 'string')) unsupported();
    names.add(column.name.toLowerCase());
    return { cid: column.cid, name: column.name, type: column.type,
      notnull: column.notnull, dflt_value: column.dflt_value, pk: column.pk };
  });
}

async function manifestFor(db) {
  const [schema, tableList] = await batch(db, [
    db.prepare("SELECT type,name,tbl_name,rootpage,sql FROM sqlite_master WHERE tbl_name NOT GLOB 'sqlite_*' AND tbl_name NOT GLOB '_cf_*' AND tbl_name<>'__appgarden_migrations' ORDER BY type,name"),
    db.prepare('PRAGMA table_list')
  ]);
  if (!schema.length || schema.length > 1000) unsupported();
  const declaredTables = tableList.filter(row => !internalTable(row.name || ''));
  if (!declaredTables.length || declaredTables.length > 64) unsupported();
  const tables = schema.filter(row => row.type === 'table');
  if (tables.length !== declaredTables.length) unsupported();
  const tableNames = new Set();
  for (const table of tables) {
    quoted(table.name);
    if (tableNames.has(table.name) || internalTable(table.name) || table.tbl_name !== table.name
      || typeof table.sql !== 'string' || !/^\s*CREATE\s+TABLE\b/i.test(table.sql)
      || /\b(?:AUTOINCREMENT|WITHOUT\s+ROWID)\b/i.test(table.sql)) unsupported();
    const listed = declaredTables.find(row => row.name === table.name);
    if (!listed || listed.schema !== 'main' || listed.type !== 'table' || listed.wr !== 0
      || !Number.isSafeInteger(listed.ncol) || ![0, 1].includes(listed.strict)) unsupported();
    tableNames.add(table.name);
  }
  for (const row of schema) {
    quoted(row.name);
    if (!['table', 'index'].includes(row.type) || !tableNames.has(row.tbl_name)
      || !Number.isSafeInteger(row.rootpage) || row.rootpage < 0
      || !(typeof row.sql === 'string' || (row.type === 'index' && row.sql === null && row.name.startsWith('sqlite_autoindex_')))) unsupported();
  }
  const statements = tables.flatMap(table => [
    db.prepare(`PRAGMA table_info(${quoted(table.name)})`),
    db.prepare(`SELECT CAST(COUNT(*) AS TEXT) AS count FROM ${quoted(table.name)}`)
  ]);
  const hasRevision = tableNames.has('crm_revision');
  if (hasRevision) statements.push(db.prepare('SELECT CAST(version AS TEXT) AS version FROM crm_revision WHERE id=1'));
  const metadata = await batch(db, statements);
  const detailed = tables.map((table, index) => {
    const counts = metadata[index * 2 + 1];
    if (counts.length !== 1) unavailable();
    return { name: table.name, sql: table.sql,
      columns: columnsFor(metadata[index * 2], declaredTables.find(row => row.name === table.name)),
      count: integer(counts[0].count, { nonnegative: true }) };
  });
  let revision = '0';
  if (hasRevision) {
    const rows = metadata.at(-1);
    if (rows.length > 1) unavailable();
    if (rows.length) revision = integer(rows[0].version, { nonnegative: true });
  }
  const snapshot = { version: 1, pageSize, revision, schema, tables: detailed };
  const manifestId = createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
  return { ...snapshot, manifestId };
}

async function checkRevision(db, manifest) {
  if (!manifest.tables.some(table => table.name === 'crm_revision')) return;
  const rows = await all(db, 'SELECT CAST(version AS TEXT) AS version FROM crm_revision WHERE id=1');
  const revision = rows.length === 0 ? '0' : rows.length === 1 ? integer(rows[0].version, { nonnegative: true }) : null;
  if (revision !== manifest.revision) throw new ExportError(409, 'migration_source_changed');
}

function checkManifest(request, manifest) {
  const expected = request.headers.get('if-match');
  if (expected !== null && expected !== `"${manifest.manifestId}"`) throw new ExportError(412, 'migration_manifest_changed');
}

function cell(kind, value) {
  if (kind === 'null' && value === null) return { type: 'null', value: null };
  if (kind === 'text' && typeof value === 'string') return { type: 'text', value };
  if (kind === 'integer') return { type: 'integer', value: integer(value) };
  if (kind === 'real' && typeof value === 'number' && Number.isFinite(value)) return { type: 'real', value };
  if (kind === 'blob' && typeof value === 'string' && /^(?:[A-F0-9]{2})*$/.test(value)) return { type: 'blob', encoding: 'hex', value };
  unavailable();
}

async function tablePage(db, manifest, name, after) {
  const table = manifest.tables.find(candidate => candidate.name === name);
  if (!table) throw new ExportError(404, 'not_found');
  const projection = table.columns.flatMap((column, index) => {
    const name = quoted(column.name);
    return [`typeof(${name}) AS "kind_${index}"`,
      `CASE typeof(${name}) WHEN 'blob' THEN hex(${name}) WHEN 'integer' THEN CAST(${name} AS TEXT) ELSE ${name} END AS "value_${index}"`];
  });
  const rows = await all(db, `SELECT CAST(rowid AS TEXT) AS migration_rowid,${projection.join(',')} FROM ${quoted(table.name)}${after === null ? '' : ' WHERE rowid>CAST(? AS INTEGER)'} ORDER BY rowid LIMIT ${pageSize + 1}`, after === null ? [] : [after]);
  if (rows.length > pageSize + 1) unavailable();
  let previous = after === null ? null : BigInt(after);
  const result = rows.map(row => {
    const rowid = integer(row.migration_rowid);
    if (previous !== null && BigInt(rowid) <= previous) unavailable();
    previous = BigInt(rowid);
    return { rowid, values: table.columns.map((_, index) => cell(row[`kind_${index}`], row[`value_${index}`])) };
  });
  await checkRevision(db, manifest);
  const end = result.length <= pageSize;
  const visible = result.slice(0, pageSize);
  return { version: 1, manifestId: manifest.manifestId, table: table.name,
    columns: table.columns.map(column => column.name), rows: visible,
    continuation: end ? null : visible.at(-1).rowid, end };
}

function objectKey(value) {
  if (typeof value !== 'string' || !value || value.includes('\0') || new TextEncoder().encode(value).byteLength > 1024) invalid();
  return value;
}

function listCursor(value) {
  if (value === null) return null;
  if (!value || value.length > 8192 || /[\x00-\x1f\x7f]/.test(value)) invalid();
  return value;
}

function metadataValue(value, depth = 0) {
  if (depth > 12) unavailable();
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString();
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
    const bytes = value instanceof ArrayBuffer ? new Uint8Array(value) : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    return { encoding: 'hex', value: Buffer.from(bytes).toString('hex') };
  }
  if (Array.isArray(value)) return value.map(item => metadataValue(item, depth + 1));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)
      .map(([name, item]) => [name, metadataValue(item, depth + 1)]));
  }
  unavailable();
}

async function objectsPage(bucket, manifest, cursor) {
  const listed = await bucket.list({ limit: pageSize, ...(cursor === null ? {} : { cursor }), include: ['httpMetadata', 'customMetadata'] });
  if (!listed || !Array.isArray(listed.objects) || listed.objects.length > pageSize || typeof listed.truncated !== 'boolean') unavailable();
  const keys = new Set();
  const objects = listed.objects.map(object => {
    try { objectKey(object?.key); } catch { unavailable(); }
    if (keys.has(object.key) || !Number.isSafeInteger(object.size) || object.size < 0 || typeof object.etag !== 'string' || !object.etag) unavailable();
    keys.add(object.key);
    // Runtime binding objects may expose documented properties as accessors.
    // Read those explicitly instead of silently losing them to Object.entries.
    const metadata = { ...object, key: object.key, size: object.size, etag: object.etag };
    for (const name of ['version', 'httpEtag', 'uploaded', 'httpMetadata', 'customMetadata', 'checksums', 'storageClass', 'range']) {
      if (object[name] !== undefined) metadata[name] = object[name];
    }
    return metadataValue(metadata);
  });
  let continuation = null;
  try { continuation = listed.truncated ? listCursor(listed.cursor ?? null) : null; } catch { unavailable(); }
  if (listed.truncated && (continuation === null || continuation === cursor)) unavailable();
  return { version: 1, manifestId: manifest.manifestId, objects, continuation, end: !listed.truncated };
}

/**
 * Temporary, server-to-server, read-only export. It is disabled unless all
 * migration settings are valid and the source entry has frozen every API path.
 *
 * Authorization: AureonMigration <13-digit UNIX milliseconds>:<HMAC hex>
 * HMAC-SHA256(Buffer.from(EXPORT_KEY, 'hex'), `${timestamp}\nGET\n${pathname}${search}`)
 *
 * No database values, object keys, credentials or exceptions are logged here.
 * The caller should send the manifest's quoted ETag in If-Match on subsequent
 * requests and compare manifestId throughout the export.
 */
export function createMigrationExport({ now = Date.now } = {}) {
  return async function migrationExport(request, env = {}) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith(prefix)) return notFound();
    const currentTime = now();
    const key = enabledKey(env, currentTime);
    if (!key) return notFound();
    if (!authorized(request, key, currentTime)) return notFound();
    if (request.method !== 'GET') return json(405, { error: { code: 'method_not_allowed', message: 'Only GET is supported.' } }, { Allow: 'GET' });
    if (!env.DB || !env.BUCKET || typeof env.DB.withSession !== 'function') return json(503, { error: { code: 'migration_storage_unavailable', message: 'Migration storage is unavailable.' } });
    try {
      const route = url.pathname.slice(prefix.length);
      // Temporary authenticated schema metadata inspection. This exposes no
      // row values and uses the same short-lived export authorization/freeze.
      if (route === 'schema-diagnostics') {
        parameters(url, []);
        const db = env.DB.withSession('first-primary');
        const [schema, tableList] = await batch(db, [
          db.prepare("SELECT type,name,tbl_name,rootpage,sql FROM sqlite_master WHERE tbl_name NOT GLOB 'sqlite_*' AND tbl_name NOT GLOB '_cf_*' ORDER BY type,name"),
          db.prepare('PRAGMA table_list')
        ]);
        const tables = schema.filter(row => row.type === 'table');
        const columns = await batch(db, tables.map(table => db.prepare(`PRAGMA table_info(${quoted(table.name)})`)));
        return json(200, { version: 1, schema, tableList,
          columns: tables.map((table, index) => ({ table: table.name, columns: columns[index] })) });
      }
      const match = /^tables\/([A-Za-z_][A-Za-z0-9_]{0,127})$/.exec(route);
      if (route === 'manifest' || route === 'foreign-key-check') parameters(url, []);
      else if (match) parameters(url, ['after']);
      else if (route === 'objects') parameters(url, ['cursor']);
      else if (route === 'object') parameters(url, ['key']);
      else return notFound();
      const db = env.DB.withSession('first-primary');
      const manifest = await manifestFor(db);
      checkManifest(request, manifest);
      const headers = { 'X-Aureon-Migration-Manifest': manifest.manifestId };
      if (route === 'manifest') return json(200, manifest, { ...headers, ETag: `"${manifest.manifestId}"` });
      if (match) return json(200, await tablePage(db, manifest, match[1], url.searchParams.has('after') ? cursor(url.searchParams.get('after')) : null), headers);
      if (route === 'objects') return json(200, await objectsPage(env.BUCKET, manifest, listCursor(url.searchParams.get('cursor'))), headers);
      if (route === 'foreign-key-check') {
        const rows = await all(db, 'PRAGMA foreign_key_check');
        const violations = rows.map(row => {
          if (!manifest.tables.some(table => table.name === row.table) || !manifest.tables.some(table => table.name === row.parent)
            || !(row.rowid === null || Number.isSafeInteger(row.rowid)) || !Number.isSafeInteger(row.fkid)) unavailable();
          return { table: row.table, rowid: row.rowid === null ? null : String(row.rowid), parent: row.parent, fkid: row.fkid };
        });
        await checkRevision(db, manifest);
        return json(200, { version: 1, manifestId: manifest.manifestId, ok: !violations.length, violations }, headers);
      }
      const object = await env.BUCKET.get(objectKey(url.searchParams.get('key')));
      if (!object) return notFound();
      if (!Number.isSafeInteger(object.size) || object.size < 0 || (object.size && !object.body)) unavailable();
      await checkRevision(db, manifest);
      const responseHeaders = privateHeaders();
      responseHeaders.set('Content-Type', 'application/octet-stream');
      responseHeaders.set('Content-Disposition', 'attachment');
      responseHeaders.set('Content-Length', String(object.size));
      responseHeaders.set('X-Aureon-Migration-Manifest', manifest.manifestId);
      if (typeof object.etag === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(object.etag)) responseHeaders.set('ETag', `"${object.etag}"`);
      return new Response(object.body, { status: 200, headers: responseHeaders });
    } catch (error) {
      return json(error instanceof ExportError ? error.status : 503, {
        error: { code: error instanceof ExportError ? error.code : 'migration_export_unavailable', message: 'Migration export is unavailable.' }
      });
    }
  };
}
