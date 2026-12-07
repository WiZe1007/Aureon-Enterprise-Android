import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { quoteMigrationIdentifier } from './cloudflare-migration-import.mjs';

// Read-only verification against a private, validated export. SQL contains only
// trusted, validated identifiers, never personal values or credentials.
try {
  if (![3, 4].includes(process.argv.length) || (process.argv.length === 4 && process.argv[3] !== '--business-only')) throw Error();
  const directory = resolve(process.argv[2]);
  const manifest = JSON.parse(await readFile(join(directory, 'database/manifest.json'), 'utf8'));
  const complete = JSON.parse(await readFile(join(directory, 'database/complete.json'), 'utf8'));
  if (!complete.complete || complete.manifestId !== manifest.manifestId) throw Error();
  // After launch the API legitimately expires sessions, updates quotas and
  // advances transaction revisions. Keep full comparison as the default for
  // pre-cutover checks; this mode verifies unchanged business/credential rows.
  const businessOnly = process.argv[3] === '--business-only';
  if (businessOnly) manifest.tables = manifest.tables.filter(table =>
    !['sessions', 'rate_limits', 'crm_revision', 'crm_transaction_guard'].includes(table.name));
  const queries = manifest.tables.map(table => {
    const columns = table.columns.flatMap((column, index) => {
      const name = quoteMigrationIdentifier(column.name);
      return [`typeof(${name}) AS t${index}`,
        `CASE typeof(${name}) WHEN 'blob' THEN hex(${name}) WHEN 'integer' THEN CAST(${name} AS TEXT) ELSE ${name} END AS v${index}`];
    });
    return `SELECT CAST(rowid AS TEXT) AS r,${columns.join(',')} FROM ${quoteMigrationIdentifier(table.name)} ORDER BY rowid`;
  });
  queries.push('PRAGMA foreign_key_check', 'PRAGMA quick_check');
  const command = spawnSync('/Users/bogdanmelnyk/.cache/codex-runtimes/codex-primary-runtime/dependencies/bin/fallback/pnpm',
    ['dlx', 'wrangler@4', 'd1', 'execute', 'DB', '--config', 'cloudflare/wrangler-api.toml',
      '--remote', '--command', queries.join(';') + ';', '--json'],
    { encoding: 'utf8', env: process.env, maxBuffer: 100 * 1024 * 1024, timeout: 180000 });
  if (command.status !== 0) throw Error();
  const results = JSON.parse(command.stdout);
  if (!Array.isArray(results) || results.length !== queries.length || results.some(result => !result.success || !Array.isArray(result.results))) throw Error();
  let total = 0;
  for (let index = 0; index < manifest.tables.length; index++) {
    const table = manifest.tables[index];
    const expected = complete.tables.find(item => item.table === table.name);
    const rows = results[index].results;
    if (!expected || String(rows.length) !== expected.rows) throw Error();
    const hash = createHash('sha256');
    for (const row of rows) {
      const cells = table.columns.map((_, position) => {
        const kind = row[`t${position}`], value = row[`v${position}`];
        if (!['integer', 'text', 'blob', 'real', 'null'].includes(kind)) throw Error();
        if ((kind === 'integer' && (typeof value !== 'string' || String(BigInt(value)) !== value))
          || (kind === 'text' && typeof value !== 'string')
          || (kind === 'blob' && (typeof value !== 'string' || !/^(?:[A-F0-9]{2})*$/.test(value)))
          || (kind === 'real' && (typeof value !== 'number' || !Number.isFinite(value)))
          || (kind === 'null' && value !== null)) throw Error();
        return [kind, value];
      });
      hash.update(JSON.stringify([row.r, cells]) + '\n');
    }
    if (hash.digest('hex') !== expected.sha256) throw Error();
    total += rows.length;
  }
  if (results.at(-2).results.length || results.at(-1).results.length !== 1
    || results.at(-1).results[0].quick_check !== 'ok') throw Error();
  console.log(JSON.stringify({ targetDatabaseVerified: true, tableCount: manifest.tables.length,
    rowCount: total, scope: businessOnly ? 'business-and-credentials' : 'complete-source-snapshot',
    exactTypedValueChecksums: true, foreignKeys: 'ok', integrity: 'ok' }));
} catch {
  console.error('Target database verification failed. No personal values were printed.');
  process.exitCode = 1;
}
