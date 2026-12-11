import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { chmod, lstat, mkdir, mkdtemp, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';

const minimumInteger = -(1n << 63n);
const maximumInteger = (1n << 63n) - 1n;
const identifier = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const defaultSchema = new URL('../drizzle/0000_aureon.sql', import.meta.url);
const telegramSchema = new URL('../cloudflare/migrations/telegram-notifications.sql', import.meta.url);
const maximumD1StatementBytes = 100000;
const fail = message => { throw new Error(`Migration backup validation failed: ${message}`); };

export function quoteMigrationIdentifier(value) {
  if (typeof value !== 'string' || !identifier.test(value)) fail('unsupported SQL identifier');
  return `"${value}"`;
}

function integer(value, { nonnegative = false } = {}) {
  if (typeof value !== 'string' || !/^-?(?:0|[1-9]\d*)$/.test(value)) fail('invalid integer encoding');
  const result = BigInt(value);
  if (String(result) !== value || result < minimumInteger || result > maximumInteger || (nonnegative && result < 0n)) {
    fail('integer outside the supported range');
  }
  return result;
}

function cell(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('missing typed value');
  if (value.type === 'null' && value.value === null) {
    return { binding: null, sql: 'NULL', wire: ['null', null] };
  }
  if (value.type === 'integer') {
    const parsed = integer(value.value);
    return { binding: parsed, sql: String(parsed), wire: ['integer', String(parsed)] };
  }
  if (value.type === 'text' && typeof value.value === 'string') {
    const bytes = Buffer.from(value.value, 'utf8');
    if (bytes.toString('utf8') !== value.value) fail('text cannot round-trip through UTF-8');
    // Hex avoids SQL string escaping mistakes and preserves embedded NULs.
    return { binding: value.value, sql: `CAST(X'${bytes.toString('hex')}' AS TEXT)`, wire: ['text', value.value] };
  }
  if (value.type === 'blob' && value.encoding === 'hex' && typeof value.value === 'string'
    && /^(?:[A-F0-9]{2})*$/.test(value.value)) {
    const bytes = Buffer.from(value.value, 'hex');
    return { binding: bytes, sql: `X'${value.value}'`, wire: ['blob', value.value] };
  }
  if (value.type === 'real' && typeof value.value === 'number' && Number.isFinite(value.value)) {
    const real = Object.is(value.value, -0) ? 0 : value.value;
    return { binding: real, sql: `CAST(${String(real)} AS REAL)`, wire: ['real', real] };
  }
  fail('unsupported typed value');
}

function sourceDigest(manifest) {
  const snapshot = { version: manifest.version, pageSize: manifest.pageSize, revision: manifest.revision,
    schema: manifest.schema, tables: manifest.tables };
  return createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
}

function tableColumns(db, name) {
  return db.prepare(`PRAGMA table_info(${quoteMigrationIdentifier(name)})`).all().map(column => ({
    cid: column.cid, name: column.name, type: column.type,
    notnull: column.notnull, dflt_value: column.dflt_value, pk: column.pk
  }));
}

function validateManifest(db, manifest, foreignKeyCheck) {
  if (!manifest || manifest.version !== 1 || manifest.pageSize !== 50
    || !/^[a-f0-9]{64}$/.test(manifest.manifestId || '') || !Array.isArray(manifest.schema)
    || !Array.isArray(manifest.tables) || !manifest.tables.length || manifest.tables.length > 64) fail('invalid manifest');
  integer(manifest.revision, { nonnegative: true });
  if (sourceDigest(manifest) !== manifest.manifestId) fail('manifest digest mismatch');
  if (!foreignKeyCheck || foreignKeyCheck.version !== 1 || foreignKeyCheck.manifestId !== manifest.manifestId
    || foreignKeyCheck.ok !== true || !Array.isArray(foreignKeyCheck.violations) || foreignKeyCheck.violations.length) {
    fail('source foreign key check is missing or failed');
  }
  const trustedTables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' ORDER BY name")
    .all().map(table => table.name);
  const names = manifest.tables.map(table => quoteMigrationIdentifier(table.name) && table.name);
  if (new Set(names).size !== names.length || JSON.stringify([...names].sort()) !== JSON.stringify(trustedTables)) {
    fail('source tables differ from the trusted repository schema');
  }
  for (const table of manifest.tables) {
    integer(table.count, { nonnegative: true });
    if (!Array.isArray(table.columns) || JSON.stringify(table.columns) !== JSON.stringify(tableColumns(db, table.name))) {
      fail('source columns differ from the trusted repository schema');
    }
    for (const column of table.columns) {
      quoteMigrationIdentifier(column.name);
      if (/^(?:rowid|_rowid_|oid)$/i.test(column.name)) fail('rowid alias collision');
    }
  }
}

function hashRow(hash, rowid, cells) {
  hash.update(JSON.stringify([rowid, cells]) + '\n');
}

function parentFirstTables(db, tables) {
  const byName = new Map(tables.map(table => [table.name.toLowerCase(), table]));
  const visiting = new Set(), complete = new Set(), ordered = [];
  function visit(table) {
    const name = table.name.toLowerCase();
    if (complete.has(name)) return;
    if (visiting.has(name)) fail('cyclic foreign key dependencies require a separate restore strategy');
    visiting.add(name);
    const parents = new Set(db.prepare(`PRAGMA foreign_key_list(${quoteMigrationIdentifier(table.name)})`).all()
      .map(reference => String(reference.table).toLowerCase()));
    for (const parent of [...parents].sort()) {
      if (!byName.has(parent)) fail('foreign key references a table outside the trusted schema');
      visit(byName.get(parent));
    }
    visiting.delete(name); complete.add(name); ordered.push(table);
  }
  for (const table of tables) visit(table);
  return ordered;
}

function verifyStoredTable(db, table, expectedDigest) {
  const columns = table.columns.map(column => quoteMigrationIdentifier(column.name));
  const projection = columns.flatMap((name, index) => [
    `typeof(${name}) AS "migration_kind_${index}"`, `${name} AS "migration_value_${index}"`
  ]);
  const statement = db.prepare(`SELECT CAST(rowid AS TEXT) AS migration_rowid,${projection.join(',')} FROM ${quoteMigrationIdentifier(table.name)} ORDER BY rowid`);
  statement.setReadBigInts(true);
  const hash = createHash('sha256');
  let count = 0n;
  for (const row of statement.iterate()) {
    const values = table.columns.map((_, index) => {
      const type = row[`migration_kind_${index}`];
      const value = row[`migration_value_${index}`];
      return cell(type === 'blob' ? { type, encoding: 'hex', value: Buffer.from(value).toString('hex').toUpperCase() }
        : { type, value: type === 'integer' ? String(value) : value }).wire;
    });
    hashRow(hash, row.migration_rowid, values);
    count++;
  }
  if (count !== BigInt(table.count) || hash.digest('hex') !== expectedDigest) fail('stored data differs from exported values');
}

async function absent(pathname) {
  try { await lstat(pathname); } catch (error) { if (error.code === 'ENOENT') return; throw error; }
  fail('output directory already exists');
}

async function repositorySchema(manifest) {
  const schema = await readFile(defaultSchema, 'utf8');
  // A manifest can select only these fixed, trusted repository variants.
  // Never execute source schema SQL or interpolate remote names into SQL.
  // Known additive console fields are at the end, matching production ALTER
  // order; dropping fields absent from an older snapshot restores its exact
  // column order and definitions for the strict checks in validateManifest.
  const tables = Array.isArray(manifest?.tables) ? manifest.tables : [];
  const consoleColumns = tables.find(table => table?.name === 'consoles')?.columns;
  const sourceColumns = Array.isArray(consoleColumns) ? new Set(consoleColumns.map(column => column?.name)) : null;
  const knownConsoleColumns = ['account_type_provided', 'contact_method', 'contact_value'];
  const legacyConsoleSchema = sourceColumns ? knownConsoleColumns
    .filter(column => !sourceColumns.has(column))
    .map(column => `ALTER TABLE consoles DROP COLUMN ${quoteMigrationIdentifier(column)};`).join('\n') : '';
  // Preserve older snapshots using only fixed local schema statements.
  const userColumns = tables.find(table => table?.name === 'users')?.columns;
  const legacyAvatarSchema = [
    !tables.some(table => table?.name === 'profile_avatars') ? 'DROP TABLE profile_avatars;' : '',
    Array.isArray(userColumns) && !userColumns.some(column => column?.name === 'avatar_version') ? 'ALTER TABLE users DROP COLUMN avatar_version;' : ''
  ].filter(Boolean).join('\n');
  // Pre-Telegram snapshots omit only this trusted local journal migration.
  const hasTelegramJournal = tables.some(table => table?.name === 'telegram_notification_deliveries');
  return `${schema}\n${legacyConsoleSchema}\n${legacyAvatarSchema}${hasTelegramJournal ? `\n${await readFile(telegramSchema, 'utf8')}` : ''}`;
}

/**
 * Build a private, complete LOCAL backup from the export bridge's version-1
 * manifest and table pages. No network requests or Cloudflare writes occur.
 *
 * pagesForTable(tableName) must return an AsyncIterable or Iterable of complete
 * bridge JSON pages, including one end:true page for an empty table. Request
 * each network page with the initial manifest's If-Match ETag before passing it
 * here. `foreignKeyCheck` is the bridge response for that same manifest.
 *
 * schemaSql, when supplied, MUST come from trusted local source code. Remote
 * manifest.schema[].sql is retained as evidence but is NEVER executed. The
 * generated data.sql contains inserts and foreign-key PRAGMAs; apply schema.sql separately to a
 * new, empty target database. Do not append data.sql to an existing CRM.
 */
export async function createCloudflareMigrationBackup({ manifest, foreignKeyCheck, pagesForTable,
  outputDirectory, schemaSql } = {}) {
  if (typeof outputDirectory !== 'string' || !isAbsolute(outputDirectory) || typeof pagesForTable !== 'function') {
    fail('an absolute output directory and table-page iterator are required');
  }
  // Retain one snapshot even when the caller fetches pages asynchronously.
  try { manifest = structuredClone(manifest); foreignKeyCheck = structuredClone(foreignKeyCheck); }
  catch { fail('manifest must be structured data'); }
  const target = resolve(outputDirectory);
  await absent(target);
  const trustedSchema = schemaSql === undefined ? await repositorySchema(manifest) : schemaSql;
  if (typeof trustedSchema !== 'string' || !trustedSchema.trim()) fail('trusted repository schema is required');
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  const staging = await mkdtemp(join(dirname(target), '.aureon-migration-'));
  await chmod(staging, 0o700);
  const databasePath = join(staging, 'database.sqlite');
  let db, sql, committed = false;
  try {
    db = new DatabaseSync(databasePath);
    await chmod(databasePath, 0o600);
    db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;');
    db.exec(trustedSchema);
    validateManifest(db, manifest, foreignKeyCheck);
    // Remote D1 file imports can split work into implicit transactions. Parent
    // rows must exist before each child INSERT even when deferral is reset at
    // a chunk boundary; never rely on one whole-file deferred transaction.
    const orderedTables = parentFirstTables(db, manifest.tables);
    db.exec('BEGIN IMMEDIATE; PRAGMA defer_foreign_keys=ON;');
    sql = await open(join(staging, 'data.sql'), 'wx', 0o600);
    await sql.writeFile('-- Verified Aureon migration data. Import only into a new empty database with schema.sql applied.\nPRAGMA defer_foreign_keys=ON;\n');
    const summaries = [];
    for (const table of orderedTables) {
      const columns = table.columns.map(column => quoteMigrationIdentifier(column.name));
      const insert = `INSERT INTO ${quoteMigrationIdentifier(table.name)} (rowid,${columns.join(',')}) VALUES `;
      const statement = db.prepare(`${insert}(${Array(columns.length + 1).fill('?').join(',')})`);
      const sourceHash = createHash('sha256');
      let count = 0n, previous = null, finished = false, continuation = null;
      const pages = await pagesForTable(table.name);
      if (!pages || (!pages[Symbol.asyncIterator] && !pages[Symbol.iterator])) fail('table pages are not iterable');
      for await (const page of pages) {
        if (finished || !page || page.version !== 1 || page.manifestId !== manifest.manifestId || page.table !== table.name
          || JSON.stringify(page.columns) !== JSON.stringify(table.columns.map(column => column.name))
          || !Array.isArray(page.rows) || page.rows.length > manifest.pageSize || typeof page.end !== 'boolean') {
          fail('unexpected or inconsistent table page');
        }
        for (const row of page.rows) {
          const rowid = integer(row?.rowid);
          if ((previous !== null && rowid <= previous) || !Array.isArray(row.values) || row.values.length !== columns.length) {
            fail('duplicate, unordered or incomplete exported row');
          }
          const values = row.values.map(cell);
          statement.run(rowid, ...values.map(value => value.binding));
          hashRow(sourceHash, String(rowid), values.map(value => value.wire));
          const insertSql = `${insert}(${String(rowid)},${values.map(value => value.sql).join(',')});\n`;
          if (Buffer.byteLength(insertSql, 'utf8') > maximumD1StatementBytes) {
            fail('an SQL statement exceeds the D1 100000-byte limit; restore this value with bindings instead');
          }
          await sql.writeFile(insertSql);
          previous = rowid;
          count++;
          if (count > BigInt(table.count)) fail('too many exported rows');
        }
        if (page.end) {
          if (page.continuation !== null) fail('terminal page has a continuation');
          finished = true;
        } else {
          if (page.rows.length !== manifest.pageSize || previous === null || page.continuation !== String(previous)
            || page.continuation === continuation) fail('invalid or nonadvancing continuation');
          continuation = page.continuation;
        }
      }
      if (!finished || count !== BigInt(table.count)) fail('export ended before all rows were received');
      const digest = sourceHash.digest('hex');
      verifyStoredTable(db, table, digest);
      summaries.push({ table: table.name, rows: String(count), sha256: digest });
    }
    if (db.prepare('PRAGMA foreign_key_check').all().length) fail('imported database has foreign key violations');
    const revisionTable = manifest.tables.find(table => table.name === 'crm_revision');
    if (revisionTable) {
      const revision = db.prepare('SELECT CAST(version AS TEXT) AS version FROM crm_revision WHERE id=1').get()?.version || '0';
      if (revision !== manifest.revision) fail('imported revision differs from source');
    }
    db.exec('COMMIT;');
    const integrity = db.prepare('PRAGMA integrity_check').all();
    if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok') fail('SQLite integrity check failed');
    db.close(); db = null;
    // Keep deferral enabled until D1's implicit transaction commits. Switching
    // it OFF discards outstanding violations instead of validating them.
    await sql.writeFile('PRAGMA foreign_key_check;\n');
    await sql.sync(); await sql.close(); sql = null;
    const summary = { version: 1, manifestId: manifest.manifestId, revision: manifest.revision,
      complete: true, tables: summaries };
    await writeFile(join(staging, 'schema.sql'), trustedSchema, { flag: 'wx', mode: 0o600 });
    await writeFile(join(staging, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    await writeFile(join(staging, 'complete.json'), JSON.stringify(summary, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    await absent(target);
    await rename(staging, target);
    committed = true;
    return { directory: target, databasePath: join(target, 'database.sqlite'),
      schemaPath: join(target, 'schema.sql'), dataPath: join(target, 'data.sql'), summary };
  } finally {
    if (sql) await sql.close().catch(() => {});
    if (db) { try { db.close(); } catch { /* Preserve the original validation error. */ } }
    if (!committed) await rm(staging, { recursive: true, force: true });
  }
}
