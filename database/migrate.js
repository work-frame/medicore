// MediCore migration runner.
//
//   npm run db:migrate   apply pending migrations, in filename order
//   npm run db:status    list applied and pending migrations, change nothing
//
// Rules it enforces (docs/database-design.md, section 9):
// - Filenames must look like 001_create_staff_users.sql. Versions must be unique.
// - An applied migration must never change: its SHA-256 checksum is stored and compared.
// - Only one run at a time, using a MySQL advisory lock.
// - Stops at the first failure and records nothing for the failed file.
// - Runs only when called. The app never migrates on startup.

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { ROOT_DIR, connectionSettings, requireEnv, requireIdentifier } from './lib/env.js';

const MIGRATIONS_DIR = path.join(ROOT_DIR, 'database', 'migrations');
const FILENAME_PATTERN = /^(\d{3})_[a-z0-9_]+\.sql$/;
const LOCK_NAME = 'medicore_migrations';
const statusOnly = process.argv.includes('--status');

// Windows editors may save CRLF line endings. Normalising before hashing means the
// same migration has the same checksum on every teammate's machine.
function checksum(sql) {
  return createHash('sha256').update(sql.replace(/\r\n/g, '\n'), 'utf8').digest('hex');
}

function loadMigrationFiles() {
  const entries = readdirSync(MIGRATIONS_DIR).filter((name) => name.endsWith('.sql')).sort();
  const seenVersions = new Map();
  return entries.map((filename) => {
    const match = FILENAME_PATTERN.exec(filename);
    if (!match) {
      throw new Error(`Bad migration filename "${filename}". Use 001_lowercase_words.sql.`);
    }
    const version = match[1];
    if (seenVersions.has(version)) {
      throw new Error(`Duplicate version ${version}: ${seenVersions.get(version)} and ${filename}.`);
    }
    seenVersions.set(version, filename);
    const sql = readFileSync(path.join(MIGRATIONS_DIR, filename), 'utf8');
    if (sql.trim() === '') throw new Error(`${filename} is empty.`);
    return { version, filename, sql, checksum: checksum(sql) };
  });
}

async function ensureTrackingTable(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version    CHAR(3)      NOT NULL,
      filename   VARCHAR(255) NOT NULL,
      checksum   CHAR(64)     NOT NULL,
      applied_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (version)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}

// Compares what the database says was applied with what is on disk.
// Any mismatch stops the run: someone edited, renamed or deleted an applied migration.
function verifyApplied(files, appliedRows) {
  const byVersion = new Map(files.map((f) => [f.version, f]));
  for (const row of appliedRows) {
    const file = byVersion.get(row.version);
    if (!file) {
      throw new Error(`Migration ${row.version} (${row.filename}) is applied but its file is missing.`);
    }
    if (file.filename !== row.filename) {
      throw new Error(`Migration ${row.version} was applied as ${row.filename} but is now named ${file.filename}.`);
    }
    if (file.checksum !== row.checksum) {
      throw new Error(
        `${file.filename} has changed since it was applied. Never edit an applied migration; ` +
          'put the fix in a new numbered file.'
      );
    }
  }
}

async function main() {
  const { host, port, database } = connectionSettings();
  const conn = await mysql.createConnection({
    host,
    port,
    database,
    user: requireIdentifier('DB_MIGRATOR_USER'),
    password: requireEnv('DB_MIGRATOR_PASSWORD'),
    // Only this script enables multiple statements per query, so a migration file can
    // hold several statements. The app's own connection must never enable this.
    multipleStatements: true,
  });

  let lockHeld = false;
  try {
    await conn.query("SET time_zone = '+00:00'");

    const [[{ got }]] = await conn.query('SELECT GET_LOCK(?, 0) AS got', [LOCK_NAME]);
    if (got !== 1) {
      throw new Error('Another migration run is in progress. Wait for it to finish and try again.');
    }
    lockHeld = true;

    const files = loadMigrationFiles();
    await ensureTrackingTable(conn);
    const [appliedRows] = await conn.query(
      'SELECT version, filename, checksum, applied_at FROM schema_migrations ORDER BY version'
    );
    verifyApplied(files, appliedRows);

    const appliedVersions = new Set(appliedRows.map((r) => r.version));
    const pending = files.filter((f) => !appliedVersions.has(f.version));

    if (statusOnly) {
      for (const row of appliedRows) console.log(`  applied  ${row.filename}`);
      for (const f of pending) console.log(`  pending  ${f.filename}`);
      console.log(`${appliedRows.length} applied, ${pending.length} pending.`);
      return;
    }

    if (pending.length === 0) {
      console.log('Database is up to date. Nothing to apply.');
      return;
    }

    for (const migration of pending) {
      process.stdout.write(`Applying ${migration.filename} ... `);
      try {
        // DDL (CREATE TABLE) commits immediately in MySQL and cannot be rolled back;
        // that is why each file creates only one table. Data-only files (INSERT seeds)
        // are fully protected by this transaction.
        await conn.query('START TRANSACTION');
        await conn.query(migration.sql);
        await conn.query(
          'INSERT INTO schema_migrations (version, filename, checksum) VALUES (?, ?, ?)',
          [migration.version, migration.filename, migration.checksum]
        );
        await conn.query('COMMIT');
        console.log('done');
      } catch (err) {
        await conn.query('ROLLBACK').catch(() => {});
        console.log('FAILED');
        throw new Error(`${migration.filename}: ${err.message}. Nothing was recorded for this file.`);
      }
    }
    console.log(`Applied ${pending.length} migration(s).`);
  } finally {
    if (lockHeld) await conn.query('SELECT RELEASE_LOCK(?)', [LOCK_NAME]).catch(() => {});
    await conn.end();
  }
}

main().catch((err) => {
  console.error(`\nMigration stopped: ${err.message}`);
  process.exit(1);
});
