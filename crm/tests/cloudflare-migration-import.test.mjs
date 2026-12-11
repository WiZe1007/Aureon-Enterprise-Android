import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createCloudflareMigrationBackup } from '../../scripts/cloudflare-migration-import.mjs';

const schemaSql = `CREATE TABLE parents(id INTEGER PRIMARY KEY, name TEXT NOT NULL) STRICT;
CREATE TABLE children(id INTEGER PRIMARY KEY, parent INTEGER REFERENCES parents(id),
  amount INTEGER, label TEXT, bytes BLOB, optional TEXT, ratio REAL) STRICT;`;

function digest(manifest) {
  const snapshot = { version: manifest.version, pageSize: manifest.pageSize, revision: manifest.revision,
    schema: manifest.schema, tables: manifest.tables };
  return createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
}
function fixture(seed = db => {
  db.prepare('INSERT INTO parents VALUES(?,?)').run(9007199254740995n, 'Ауреон');
  db.prepare('INSERT INTO children(rowid,id,parent,amount,label,bytes,optional,ratio) VALUES(?,?,?,?,?,?,?,?)')
    .run(-10n, -10n, 9007199254740995n, 0n, "Привіт\0'quoted'; DROP TABLE parents;--", Buffer.from([0, 255, 128]), null, 0.125);
}, trustedSchema = schemaSql) {
  const db = new DatabaseSync(':memory:');
  db.exec(`PRAGMA foreign_keys=ON; ${trustedSchema}`);
  seed(db);
  const tables = db.prepare("SELECT name,sql FROM sqlite_master WHERE type='table' ORDER BY name").all()
    .map(table => ({ ...table, columns: db.prepare(`PRAGMA table_info("${table.name}")`).all(),
      count: db.prepare(`SELECT CAST(COUNT(*) AS TEXT) AS n FROM "${table.name}"`).get().n }));
  const manifest = { version: 1, pageSize: 50, revision: '0',
    schema: db.prepare('SELECT type,name,tbl_name,rootpage,sql FROM sqlite_master ORDER BY type,name').all(), tables };
  manifest.manifestId = digest(manifest);
  const pages = new Map(tables.map(table => {
    const statement = db.prepare(`SELECT CAST(rowid AS TEXT) AS migration_rowid,* FROM "${table.name}" ORDER BY rowid`);
    statement.setReadBigInts(true);
    const rows = statement.all().map(row => ({ rowid: row.migration_rowid, values: table.columns.map(column => {
      const value = row[column.name];
      return value === null ? { type: 'null', value: null }
        : typeof value === 'bigint' ? { type: 'integer', value: String(value) }
        : typeof value === 'number' ? { type: 'real', value }
        : typeof value === 'string' ? { type: 'text', value }
        : { type: 'blob', encoding: 'hex', value: Buffer.from(value).toString('hex').toUpperCase() };
    }) }));
    const pages = [];
    for (let offset = 0; offset < rows.length || offset === 0; offset += 50) {
      const visible = rows.slice(offset, offset + 50);
      const end = offset + visible.length >= rows.length;
      pages.push({ version: 1, manifestId: manifest.manifestId, table: table.name,
        columns: table.columns.map(column => column.name), rows: visible,
        continuation: end ? null : visible.at(-1).rowid, end });
    }
    return [table.name, pages];
  }));
  db.close();
  return { manifest, pages, foreignKeyCheck: { version: 1, manifestId: manifest.manifestId, ok: true, violations: [] } };
}
async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'aureon-migration-import-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}
function options(root, data, directory = 'backup') {
  return { manifest: data.manifest, foreignKeyCheck: data.foreignKeyCheck,
    pagesForTable: async name => data.pages.get(name), schemaSql, outputDirectory: join(root, directory) };
}
async function assertNoPartial(root) { assert.deepEqual(await readdir(root), []); }

test('complete backup and replayed SQL preserve 64-bit integers, rowid, NULL, zero, Unicode and binary values', async t => {
  const root = await setup(t);
  const data = fixture();
  const backup = await createCloudflareMigrationBackup(options(root, data));
  assert.equal(backup.summary.complete, true);
  const dataSql = await readFile(backup.dataPath, 'utf8');
  assert.match(dataSql, /PRAGMA defer_foreign_keys=ON;/);
  assert.match(dataSql, /PRAGMA foreign_key_check;/);
  assert.doesNotMatch(dataSql, /defer_foreign_keys\s*=\s*OFF|\bBEGIN\b|\bCOMMIT\b/i);
  assert.equal((await stat(backup.directory)).mode & 0o777, 0o700);
  for (const file of await readdir(backup.directory)) assert.equal((await stat(join(backup.directory, file))).mode & 0o777, 0o600);
  for (const db of [new DatabaseSync(backup.databasePath), new DatabaseSync(':memory:')]) {
    try {
      if (db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table'").get().n === 0) {
        db.exec(`PRAGMA foreign_keys=ON; ${await readFile(backup.schemaPath, 'utf8')}`);
        db.exec(`BEGIN IMMEDIATE; ${await readFile(backup.dataPath, 'utf8')} COMMIT;`);
      }
      const statement = db.prepare('SELECT rowid AS rid,* FROM children'); statement.setReadBigInts(true);
      const row = statement.get();
      assert.equal(row.rid, -10n); assert.equal(row.id, -10n); assert.equal(row.parent, 9007199254740995n);
      assert.equal(row.amount, 0n); assert.equal(row.optional, null); assert.equal(row.ratio, 0.125);
      assert.equal(row.label, "Привіт\0'quoted'; DROP TABLE parents;--");
      assert.deepEqual(Buffer.from(row.bytes), Buffer.from([0, 255, 128]));
      assert.equal(db.prepare('SELECT name FROM parents').get().name, 'Ауреон');
      assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    } finally { db.close(); }
  }
});

test('all pages are required and only a complete advancing continuation can finish a backup', async t => {
  const root = await setup(t);
  const data = fixture(db => {
    const parent = db.prepare('INSERT INTO parents VALUES(?,?)');
    for (let n = 1; n <= 51; n++) parent.run(BigInt(n), `Name ${n}`);
  });
  const original = structuredClone(data.pages.get('parents'));
  const invalidPages = [
    [original[0]],
    [{ ...original[0], continuation: '49' }, original[1]],
    [original[0], { ...original[1], rows: original[0].rows.slice(0, 1) }],
    [original[0], { ...original[1], end: false, continuation: '51' }],
    [original[0], original[1], original[1]]
  ];
  for (const pages of invalidPages) {
    data.pages.set('parents', pages);
    await assert.rejects(createCloudflareMigrationBackup(options(root, data)), /Migration backup validation failed/);
    await assertNoPartial(root);
  }
  data.pages.set('parents', original);
  const backup = await createCloudflareMigrationBackup(options(root, data));
  assert.equal(backup.summary.tables.find(table => table.table === 'parents').rows, '51');
  assert.equal(backup.summary.tables.find(table => table.table === 'children').rows, '0');
});

test('page or manifest digest mismatch prevents final files from appearing', async t => {
  const root = await setup(t);
  const changedManifest = fixture();
  changedManifest.manifest.revision = '1';
  await assert.rejects(createCloudflareMigrationBackup(options(root, changedManifest)), /manifest digest mismatch/);
  await assertNoPartial(root);
  const changedPage = fixture(); changedPage.pages.get('parents')[0].manifestId = '0'.repeat(64);
  await assert.rejects(createCloudflareMigrationBackup(options(root, changedPage)), /inconsistent table page/);
  await assertNoPartial(root);
});

test('remote schema SQL is retained as evidence and never executed', async t => {
  const root = await setup(t);
  const data = fixture();
  data.manifest.schema[0].sql = `ATTACH DATABASE '${join(root, 'should-not-exist.sqlite')}' AS stolen;`;
  data.manifest.manifestId = digest(data.manifest);
  data.foreignKeyCheck.manifestId = data.manifest.manifestId;
  for (const pages of data.pages.values()) for (const page of pages) page.manifestId = data.manifest.manifestId;
  await createCloudflareMigrationBackup(options(root, data));
  assert.deepEqual(await readdir(root), ['backup']);
});

test('extra tables, columns and SQL identifier payloads fail against trusted local schema', async t => {
  const root = await setup(t);
  for (const mutate of [
    data => data.manifest.tables.push({ ...data.manifest.tables[0], name: 'unexpected' }),
    data => data.manifest.tables[0].columns.push({ cid: 99, name: 'unexpected', type: 'TEXT', notnull: 0, dflt_value: null, pk: 0 }),
    data => { data.manifest.tables[0].name = 'children";DROP TABLE parents;--'; }
  ]) {
    const data = fixture(); mutate(data); data.manifest.manifestId = digest(data.manifest);
    data.foreignKeyCheck.manifestId = data.manifest.manifestId;
    await assert.rejects(createCloudflareMigrationBackup(options(root, data)), /Migration backup validation failed/);
    await assertNoPartial(root);
  }
});

test('SQLite coercion and invalid blob or integer encodings cannot silently change source values', async t => {
  const root = await setup(t);
  for (const [index, value] of [[2, { type: 'text', value: '0' }], [4, { type: 'blob', encoding: 'hex', value: 'ff' }],
    [0, { type: 'integer', value: '-10.0' }], [0, { type: 'integer', value: '9223372036854775808' }]]) {
    const data = fixture(); data.pages.get('children')[0].rows[0].values[index] = value;
    await assert.rejects(createCloudflareMigrationBackup(options(root, data)), /Migration backup validation failed/);
    await assertNoPartial(root);
  }
});

test('both source and locally restored foreign key checks must pass', async t => {
  const root = await setup(t);
  const sourceFailure = fixture(); sourceFailure.foreignKeyCheck.ok = false;
  await assert.rejects(createCloudflareMigrationBackup(options(root, sourceFailure)), /source foreign key check/);
  await assertNoPartial(root);
  const missingParent = fixture(); missingParent.pages.get('children')[0].rows[0].values[1] = { type: 'integer', value: '999' };
  await assert.rejects(createCloudflareMigrationBackup(options(root, missingParent)), /foreign key violations/);
  await assertNoPartial(root);
});

test('existing backups are preserved and never overwritten', async t => {
  const root = await setup(t);
  const target = join(root, 'backup'); await writeFile(target, 'keep this existing file', { mode: 0o600 });
  await assert.rejects(createCloudflareMigrationBackup(options(root, fixture())), /output directory already exists/);
  assert.equal(await readFile(target, 'utf8'), 'keep this existing file');
});

test('oversized SQL literal statements fail explicitly instead of producing an unrestorable D1 import', async t => {
  const root = await setup(t);
  const data = fixture(db => db.prepare('INSERT INTO parents VALUES(?,?)').run(1n, 'x'.repeat(51000)));
  await assert.rejects(createCloudflareMigrationBackup(options(root, data)), /D1 100000-byte limit/);
  await assertNoPartial(root);
});

test('cyclic foreign keys fail clearly rather than depending on cross-chunk deferral', async t => {
  const root = await setup(t);
  const cyclicSchema = 'CREATE TABLE a(id INTEGER PRIMARY KEY,b_id INTEGER REFERENCES b(id)) STRICT;CREATE TABLE b(id INTEGER PRIMARY KEY,a_id INTEGER REFERENCES a(id)) STRICT;';
  const data = fixture(() => {}, cyclicSchema);
  await assert.rejects(createCloudflareMigrationBackup({ ...options(root, data), schemaSql: cyclicSchema }), /cyclic foreign key dependencies/);
  await assertNoPartial(root);
});

test('default repository schema retains imported CRM credentials, revision and setup completion', async t => {
  const root = await setup(t);
  const trustedSchema = await readFile(new URL('../../drizzle/0000_aureon.sql', import.meta.url), 'utf8');
  const hash = 'scrypt:16384:8:1:retained-test-salt:retained-test-hash';
  const data = fixture(db => {
    db.prepare('INSERT INTO users(id,role,name,email,password_hash,created_at) VALUES(?,?,?,?,?,?)')
      .run('team-retained', 'team', 'Команда', 'migration-test@example.com', hash, '2026-12-07T00:00:00.000Z');
    db.prepare('INSERT INTO team_setup(id,user_id,completed_at) VALUES(1,?,?)').run('team-retained', '2026-12-07T00:00:00.000Z');
    db.prepare('INSERT INTO crm_revision(id,version) VALUES(1,19)').run();
    db.prepare('INSERT INTO crm_transaction_guard VALUES(1,1)').run();
    for (let n = 0; n < 5; n++) db.prepare('INSERT INTO sessions VALUES(?,?,?,?,?)')
      .run(`test-cookie-hash-${n}`, `test-csrf-${n}`, 'team-retained', 1796634000000, 1796630400000);
    for (let n = 0; n < 4; n++) db.prepare('INSERT INTO rate_limits VALUES(?,?,?)').run(`test-rate-${n}`, n + 1, 1796634000000);
  }, trustedSchema);
  data.manifest.revision = '19'; data.manifest.manifestId = digest(data.manifest);
  data.foreignKeyCheck.manifestId = data.manifest.manifestId;
  for (const pages of data.pages.values()) for (const page of pages) page.manifestId = data.manifest.manifestId;
  const configuration = options(root, data); delete configuration.schemaSql;
  const backup = await createCloudflareMigrationBackup(configuration);
  // Simulate remote D1 splitting the import into individual transactions:
  // foreign-key deferral cannot carry over from one statement to the next.
  const chunked = new DatabaseSync(':memory:');
  try {
    chunked.exec(`PRAGMA foreign_keys=ON; ${trustedSchema}`);
    const statements = (await readFile(backup.dataPath, 'utf8')).replace(/^--.*$/gm, '').split(';').map(sql => sql.trim()).filter(Boolean);
    for (const statement of statements) {
      chunked.exec('BEGIN IMMEDIATE;'); chunked.exec(statement); chunked.exec('COMMIT;');
    }
    assert.equal(chunked.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1);
    assert.equal(chunked.prepare('SELECT COUNT(*) AS n FROM team_setup').get().n, 1);
    assert.equal(chunked.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 5);
    assert.equal(chunked.prepare('SELECT COUNT(*) AS n FROM rate_limits').get().n, 4);
    assert.deepEqual(chunked.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { chunked.close(); }
  const db = new DatabaseSync(backup.databasePath);
  try {
    assert.equal(db.prepare('SELECT password_hash FROM users').get().password_hash, hash);
    assert.equal(db.prepare('SELECT role FROM users').get().role, 'team');
    assert.equal(db.prepare('SELECT user_id FROM team_setup').get().user_id, 'team-retained');
    assert.equal(backup.summary.revision, '19');
    assert.equal(backup.summary.tables.length, data.manifest.tables.length);
  } finally { db.close(); }
});

test('default schema restores Telegram delivery receipts without replaying sent events and preserves foreign keys across D1 chunks', async t => {
  const root = await setup(t);
  const coreSchema = await readFile(new URL('../../drizzle/0000_aureon.sql', import.meta.url), 'utf8');
  const telegramSchema = await readFile(new URL('../../cloudflare/migrations/telegram-notifications.sql', import.meta.url), 'utf8');
  const stamp = '2026-12-10T10:00:00.000Z';
  const data = fixture(db => {
    db.prepare('INSERT INTO users(id,role,name,email,password_hash,created_at) VALUES(?,?,?,?,?,?)')
      .run('client-retained', 'client', 'Partner', 'local-test@example.test', 'retained-test-hash', stamp);
    db.prepare(`INSERT INTO consoles(id,client_id,name,account_email,country,account_type,deal_type,status,price_period,submitted_at,updated_at)
      VALUES(?,?,?,?,?,'organization','rent','account_review','weekly',?,?)`)
      .run('console-retained', 'client-retained', 'Studio', 'console@example.test', 'Ukraine', stamp, stamp);
    db.prepare('INSERT INTO activity(id,client_id,console_id,actor_id,kind,message,created_at) VALUES(?,?,?,?,?,?,?)')
      .run('event-retained', 'client-retained', 'console-retained', 'client-retained', 'console_created', 'Submitted for review.', stamp);
    db.prepare(`INSERT INTO telegram_notification_deliveries(activity_id,state,attempt_count,sent_at,telegram_message_id,created_at,updated_at)
      VALUES(?,'sent',1,?,?,?,?)`).run('event-retained', stamp, 31, stamp, stamp);
  }, `${coreSchema}\n${telegramSchema}`);
  const configuration = options(root, data); delete configuration.schemaSql;
  const backup = await createCloudflareMigrationBackup(configuration);
  const savedSchema = await readFile(backup.schemaPath, 'utf8');
  assert.match(savedSchema, /CREATE TABLE IF NOT EXISTS telegram_notification_deliveries/);
  const restored = new DatabaseSync(':memory:');
  try {
    restored.exec(`PRAGMA foreign_keys=ON; ${savedSchema}`);
    const statements = (await readFile(backup.dataPath, 'utf8')).replace(/^--.*$/gm, '').split(';').map(sql => sql.trim()).filter(Boolean);
    for (const statement of statements) {
      restored.exec('BEGIN IMMEDIATE;'); restored.exec(statement); restored.exec('COMMIT;');
    }
    assert.deepEqual({ ...restored.prepare('SELECT activity_id,state,attempt_count,telegram_message_id FROM telegram_notification_deliveries').get() },
      { activity_id: 'event-retained', state: 'sent', attempt_count: 1, telegram_message_id: 31 });
    assert.deepEqual(restored.prepare('PRAGMA foreign_key_check').all(), []);
    assert.ok(restored.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='activity_telegram_review_events'").get());
  } finally { restored.close(); }
});

test('default repository restores both pre-contact snapshots and production ALTER upgrades with exact column order', async t => {
  const root = await setup(t);
  const coreSchema = await readFile(new URL('../../drizzle/0000_aureon.sql', import.meta.url), 'utf8');
  const submissionMigration = await readFile(new URL('../../cloudflare/migrations/console-submission-evidence.sql', import.meta.url), 'utf8');
  const newColumns = ['account_type_provided', 'contact_method', 'contact_value'];
  const legacySchema = `${coreSchema}\n${newColumns.map(name => `ALTER TABLE consoles DROP COLUMN ${name};`).join('\n')}`;
  const stamp = '2026-12-10T10:00:00.000Z';
  for (const upgraded of [false, true]) {
    // The upgraded fixture follows the real deployment order: legacy CREATE,
    // then the repository's fixed additive ALTERs, never the rewritten CREATE.
    const sourceSchema = upgraded ? `${legacySchema}\n${submissionMigration}` : legacySchema;
    const data = fixture(db => {
      db.prepare('INSERT INTO users(id,role,name,email,password_hash,created_at) VALUES(?,?,?,?,?,?)')
        .run('client-restored', 'client', 'Partner', 'restore@example.test', 'retained-hash', stamp);
      db.prepare(`INSERT INTO consoles(id,client_id,name,account_email,country,account_type,deal_type,status,price_period,submitted_at,updated_at)
        VALUES(?,?,?,?,?,'organization','rent','account_review','weekly',?,?)`)
        .run('console-restored', 'client-restored', 'Real preserved console', '', '', stamp, stamp);
      if (upgraded) db.prepare('UPDATE consoles SET account_type_provided=0,contact_method=?,contact_value=? WHERE id=?')
        .run('telegram', '@RestorePartner', 'console-restored');
    }, sourceSchema);
    const configuration = options(root, data, upgraded ? 'upgraded-backup' : 'legacy-backup'); delete configuration.schemaSql;
    const backup = await createCloudflareMigrationBackup(configuration);
    const db = new DatabaseSync(backup.databasePath);
    const replayed = new DatabaseSync(':memory:');
    try {
      const expectedColumns = data.manifest.tables.find(table => table.name === 'consoles').columns;
      assert.equal(JSON.stringify(db.prepare('PRAGMA table_info(consoles)').all()), JSON.stringify(expectedColumns));
      assert.equal(db.prepare('SELECT name FROM consoles').get().name, 'Real preserved console');
      const savedSchema = await readFile(backup.schemaPath, 'utf8');
      replayed.exec(`PRAGMA foreign_keys=ON; ${savedSchema}`);
      replayed.exec(await readFile(backup.dataPath, 'utf8'));
      assert.equal(JSON.stringify(replayed.prepare('PRAGMA table_info(consoles)').all()), JSON.stringify(expectedColumns));
      assert.deepEqual(replayed.prepare('PRAGMA foreign_key_check').all(), []);
      if (upgraded) {
        assert.deepEqual(expectedColumns.slice(-3).map(column => column.name), newColumns);
        for (const restored of [db, replayed]) assert.deepEqual({ ...restored.prepare('SELECT account_type_provided,contact_method,contact_value FROM consoles').get() },
          { account_type_provided: 0, contact_method: 'telegram', contact_value: '@RestorePartner' });
        const fresh = new DatabaseSync(':memory:');
        try {
          fresh.exec(coreSchema);
          assert.equal(JSON.stringify(fresh.prepare('PRAGMA table_info(consoles)').all()), JSON.stringify(expectedColumns), 'A fresh database matches production ALTER column order.');
        } finally { fresh.close(); }
      } else {
        assert.ok(!expectedColumns.some(column => newColumns.includes(column.name)));
        assert.equal(db.prepare('SELECT account_type FROM consoles').get().account_type, 'organization');
      }
    } finally { db.close(); replayed.close(); }
  }
});

test('default repository schema variants still reject unexpected console columns and altered trusted definitions', async t => {
  const root = await setup(t);
  const coreSchema = await readFile(new URL('../../drizzle/0000_aureon.sql', import.meta.url), 'utf8');
  for (const trustedSchema of [
    `${coreSchema}\nALTER TABLE consoles ADD COLUMN unexpected_private_sql TEXT;`,
    `${coreSchema}\nALTER TABLE consoles DROP COLUMN contact_value; ALTER TABLE consoles ADD COLUMN contact_value INTEGER NOT NULL DEFAULT 0;`
  ]) {
    const data = fixture(() => {}, trustedSchema);
    const configuration = options(root, data); delete configuration.schemaSql;
    await assert.rejects(createCloudflareMigrationBackup(configuration), /source columns differ from the trusted repository schema/);
    await assertNoPartial(root);
  }
});

test('profile avatars round-trip in typed backups and pre-avatar snapshots remain restorable', async t => {
  const root = await setup(t);
  const core = await readFile(new URL('../../drizzle/0000_aureon.sql', import.meta.url), 'utf8');
  for (const legacy of [false, true]) {
    const bytes = Buffer.from([137,80,78,71,13,10,26,10,0,255,128]);
    const data = fixture(db => {
      db.prepare('INSERT INTO users(id,role,name,email,password_hash,created_at,avatar_version) VALUES(?,?,?,?,?,?,?)').run('photo-user', 'client', 'Photo Partner', 'photo@example.com', 'retained-hash', '2026-12-11T09:00:00.000Z', 'photo-version');
      if (legacy) db.exec('DROP TABLE profile_avatars; ALTER TABLE users DROP COLUMN avatar_version;');
      else db.prepare('INSERT INTO profile_avatars(user_id,mime,size,contents,updated_at) VALUES(?,?,?,?,?)').run('photo-user', 'image/png', bytes.length, bytes, '2026-12-11T09:00:00.000Z');
    }, core);
    const backup = await createCloudflareMigrationBackup({manifest:data.manifest, foreignKeyCheck:data.foreignKeyCheck, pagesForTable:async name=>data.pages.get(name), outputDirectory:join(root,legacy?'legacy-profile':'current-profile')});
    const restored = new DatabaseSync(backup.databasePath);
    try {
      assert.equal(restored.prepare('SELECT email FROM users').get().email, 'photo@example.com');
      assert.deepEqual(restored.prepare('PRAGMA foreign_key_check').all(), []);
      if (legacy) assert.equal(restored.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='profile_avatars'").get().n,0);
      else {
        assert.equal(restored.prepare('SELECT avatar_version FROM users').get().avatar_version,'photo-version');
        assert.deepEqual(Buffer.from(restored.prepare('SELECT contents FROM profile_avatars').get().contents),bytes);
      }
    } finally { restored.close(); }
  }
});
