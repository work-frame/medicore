// One-time setup, run as MySQL root: creates the medicore database and its two users.
// Safe to run again: it never drops anything, and it resets the two users' passwords
// to whatever is currently in .env.
//
// Usage: npm run db:setup

import mysql from 'mysql2/promise';
import { connectionSettings, requireEnv, requireIdentifier } from '../lib/env.js';

const { host, port, database } = connectionSettings();
const rootPassword = requireEnv('MYSQL_ROOT_PASSWORD');
const migratorUser = requireIdentifier('DB_MIGRATOR_USER');
const migratorPassword = requireEnv('DB_MIGRATOR_PASSWORD');
const appUser = requireIdentifier('DB_APP_USER');
const appPassword = requireEnv('DB_APP_PASSWORD');

// The app connects from the host into the Docker container, so MySQL sees it as a
// remote client, not 'localhost'. '%' allows that; the port itself is only bound
// to 127.0.0.1 in docker-compose.yml, so nothing outside this laptop can reach it.
const USER_HOST = '%';

async function main() {
  const conn = await mysql.createConnection({ host, port, user: 'root', password: rootPassword });
  try {
    await conn.query(
      `CREATE DATABASE IF NOT EXISTS \`${database}\`
         CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`
    );
    console.log(`Database ready: ${database}`);

    for (const [user, password] of [[migratorUser, migratorPassword], [appUser, appPassword]]) {
      // conn.query escapes the ? value as a string literal, so the password never
      // becomes part of the SQL text and is never printed.
      await conn.query(`CREATE USER IF NOT EXISTS '${user}'@'${USER_HOST}' IDENTIFIED BY ?`, [password]);
      await conn.query(`ALTER USER '${user}'@'${USER_HOST}' IDENTIFIED BY ?`, [password]);
      console.log(`User ready: ${user}`);
    }

    // The migrator owns the schema. The app user gets no privileges here;
    // it receives narrow per-table grants after migrations (npm run db:grant).
    await conn.query(`GRANT ALL PRIVILEGES ON \`${database}\`.* TO '${migratorUser}'@'${USER_HOST}'`);
    console.log(`Granted schema privileges on ${database} to ${migratorUser}`);
    console.log(`${appUser} has no privileges yet. Run npm run db:grant after migrating.`);
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error(`Setup failed: ${err.message}`);
  process.exit(1);
});
