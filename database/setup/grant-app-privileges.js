// Gives the application's MySQL user exactly the privileges the design allows
// (docs/database-design.md 9.6), table by table. Run as MySQL root after migrating.
//
// Usage: npm run db:grant
//
// Safe to run again: it first removes the app user's privileges on THIS database's
// tables only (never on other databases, such as the test database), then grants
// the list below. If a migration adds a table that is not in the list, this script
// stops, so every new table gets a deliberate privilege decision.

import mysql from 'mysql2/promise';
import { connectionSettings, requireEnv, requireIdentifier } from '../lib/env.js';

const READ_WRITE = ['SELECT', 'INSERT', 'UPDATE'];

// Lookup tables the design calls admin-editable (docs/database-design.md 7.2, 8.2).
// No admin screen edits them yet, so the app may only read them; until one exists,
// they change through migrations. The PR that adds the admin screen, with its
// authorization checks, audit logging and tests, is where INSERT and UPDATE come back.
const READ_ONLY = ['SELECT'];

// DELETE appears only where the design deletes rows. The database itself therefore
// refuses to delete a patient, consultation, prescription or audit row.
const TABLE_PRIVILEGES = {
  staff_users: READ_WRITE,
  patients: READ_WRITE,
  patient_accounts: READ_WRITE,
  visits: READ_WRITE,
  vital_signs: READ_WRITE,
  consultations: READ_WRITE,
  prescriptions: READ_WRITE,
  medication_doses: READ_WRITE,
  excuse_slips: READ_WRITE,
  appointments: READ_WRITE,
  registration_steps: READ_ONLY,
  patient_registration_progress: [...READ_WRITE, 'DELETE'],
  audit_logs: ['SELECT', 'INSERT'],
  system_settings: READ_ONLY,
  clinic_number_sequences: READ_WRITE,
  sessions: [...READ_WRITE, 'DELETE'],
  schema_migrations: [], // the app has no business reading or changing this
};

const { host, port, database } = connectionSettings();
const appUser = requireIdentifier('DB_APP_USER');
const account = `'${appUser}'@'%'`;

async function main() {
  const conn = await mysql.createConnection({
    host,
    port,
    user: 'root',
    password: requireEnv('MYSQL_ROOT_PASSWORD'),
  });
  try {
    const [rows] = await conn.query(
      "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME",
      [database]
    );
    const tables = rows.map((r) => r.name);

    const unknown = tables.filter((t) => !(t in TABLE_PRIVILEGES));
    if (unknown.length > 0) {
      throw new Error(
        `No privilege decision for: ${unknown.join(', ')}. ` +
          'Add them to TABLE_PRIVILEGES in database/setup/grant-app-privileges.js.'
      );
    }

    // Only this database's existing table grants. A global REVOKE ALL would also strip
    // the app user's privileges on the other database (dev vs test).
    const [granted] = await conn.query(
      `SELECT DISTINCT TABLE_NAME AS name FROM information_schema.TABLE_PRIVILEGES
       WHERE GRANTEE = ? AND TABLE_SCHEMA = ?`,
      [`'${appUser}'@'%'`, database]
    );
    for (const { name } of granted) {
      await conn.query(`REVOKE ALL PRIVILEGES ON \`${database}\`.\`${name}\` FROM ${account}`);
    }

    for (const table of tables) {
      const privileges = TABLE_PRIVILEGES[table];
      if (privileges.length === 0) {
        console.log(`  ${table.padEnd(30)} (none)`);
        continue;
      }
      await conn.query(`GRANT ${privileges.join(', ')} ON \`${database}\`.\`${table}\` TO ${account}`);
      console.log(`  ${table.padEnd(30)} ${privileges.join(', ')}`);
    }

    const missing = Object.keys(TABLE_PRIVILEGES).filter((t) => !tables.includes(t));
    if (missing.length > 0) {
      console.log(`Not yet created (skipped): ${missing.join(', ')}`);
    }
    console.log(`Privileges applied to ${appUser}.`);
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error(`Grant failed: ${err.message}`);
  process.exit(1);
});
