// Creates MediCore's first administrator (docs/database-design.md 4.1).
//
//   npm run create-admin
//
// - Runs on the server only. There is no web page that can do this.
// - Refuses if an active admin already exists. Further staff are created by an admin.
// - Prints a temporary password once. It is stored only as an Argon2id hash,
//   expires after 72 hours, and must be changed at first login.
// - Writes the account and an audit entry in one transaction.
//
// Values can also be passed as flags (used by tests):
//   npm run create-admin -- --staff-number=ADM001 --surname=Okoro --first-name=Ada

import { createInterface } from 'node:readline/promises';
import mysql from 'mysql2/promise';
import { connectionSettings, requireEnv, requireIdentifier } from '../../database/lib/env.js';
import { generateTemporaryPassword, hashPassword, TEMP_PASSWORD_TTL_HOURS } from '../src/lib/passwords.js';
import { ActorType, AuditEvent } from '../src/audit/events.js';

const STAFF_NUMBER_PATTERN = /^[A-Za-z0-9/-]{2,30}$/;

function flag(name) {
  const prefix = `--${name}=`;
  const arg = process.argv.find((a) => a.startsWith(prefix));
  return arg ? arg.slice(prefix.length) : undefined;
}

async function ask(rl, question, flagName, validate) {
  const fromFlag = flag(flagName);
  const value = (fromFlag ?? (await rl.question(question))).trim();
  const problem = validate(value);
  if (problem) throw new Error(problem);
  return value;
}

const nameRule = (label) => (v) =>
  v.length === 0 ? `${label} is required.` : v.length > 100 ? `${label} must be 100 characters or fewer.` : null;

async function main() {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  let details;
  try {
    details = {
      staffNumber: await ask(rl, 'Staff number: ', 'staff-number', (v) =>
        STAFF_NUMBER_PATTERN.test(v) ? null : 'Staff number: 2 to 30 letters, digits, / or -.'
      ),
      surname: await ask(rl, 'Surname: ', 'surname', nameRule('Surname')),
      firstName: await ask(rl, 'First name: ', 'first-name', nameRule('First name')),
    };
  } finally {
    rl.close();
  }

  const { host, port, database } = connectionSettings();
  // The app's own limited account is enough: this only inserts rows.
  const conn = await mysql.createConnection({
    host,
    port,
    database,
    user: requireIdentifier('DB_APP_USER'),
    password: requireEnv('DB_APP_PASSWORD'),
    timezone: 'Z',
  });

  try {
    await conn.query("SET time_zone = '+00:00'");
    await conn.beginTransaction();

    // FOR UPDATE locks the matching rows so two simultaneous runs cannot both pass.
    const [[{ admins }]] = await conn.query(
      "SELECT COUNT(*) AS admins FROM staff_users WHERE role = 'admin' AND is_active = TRUE FOR UPDATE"
    );
    if (admins > 0) {
      throw new Error('An active administrator already exists. New staff accounts are created by an admin.');
    }

    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(temporaryPassword);

    const [result] = await conn.query(
      `INSERT INTO staff_users
         (staff_number, surname, first_name, role, password_hash,
          must_change_password, temporary_password_expires_at)
       VALUES (?, ?, ?, 'admin', ?, TRUE, NOW() + INTERVAL ? HOUR)`,
      [details.staffNumber, details.surname, details.firstName, passwordHash, TEMP_PASSWORD_TTL_HOURS]
    );

    // The audit entry records who was created, never the password or its hash.
    await conn.query(
      `INSERT INTO audit_logs (actor_type, actor_id, event_type, entity_type, entity_id, new_values, reason)
       VALUES (?, NULL, ?, 'staff_user', ?, ?, ?)`,
      [
        ActorType.SYSTEM,
        AuditEvent.STAFF_ACCOUNT_CREATED,
        result.insertId,
        JSON.stringify({
          staff_number: details.staffNumber,
          surname: details.surname,
          first_name: details.firstName,
          role: 'admin',
        }),
        'Initial administrator created with the create-admin script',
      ]
    );

    const [[{ expiresAt }]] = await conn.query(
      'SELECT temporary_password_expires_at AS expiresAt FROM staff_users WHERE id = ?',
      [result.insertId]
    );
    await conn.commit();

    console.log('\nAdministrator created.');
    console.log(`  Staff number:        ${details.staffNumber}`);
    console.log(`  Temporary password:  ${temporaryPassword}`);
    console.log(`  Expires (UTC):       ${expiresAt.toISOString().replace('T', ' ').slice(0, 16)}`);
    console.log('\nThis password is shown once and cannot be recovered. Give it to the');
    console.log('administrator in person. They must change it at first login.');
  } catch (err) {
    await conn.rollback().catch(() => {});
    if (err.code === 'ER_DUP_ENTRY') {
      throw new Error(`Staff number ${details.staffNumber} is already in use.`);
    }
    throw err;
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error(`create-admin failed: ${err.message}`);
  process.exit(1);
});
