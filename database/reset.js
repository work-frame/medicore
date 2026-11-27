// Deletes the MediCore database and rebuilds it from the migrations.
// DEVELOPMENT ONLY (docs/database-design.md 9.5).
//
//   npm run db:reset
//
// Before dropping anything it checks ALL of the following and refuses if any fails:
//   1. NODE_ENV is exactly "development"
//   2. DB_HOST is 127.0.0.1 or localhost
//   3. DB_NAME is exactly "medicore"
//   4. You type the database name at the prompt
//
// Then it runs, in order: drop database, db:setup, db:migrate, db:grant,
// and db:seed once the seed script exists.

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import mysql from 'mysql2/promise';
import { ROOT_DIR, connectionSettings, requireEnv } from './lib/env.js';

function refuse(reason) {
  console.error(`db:reset refused: ${reason}`);
  process.exit(1);
}

function run(script) {
  console.log(`\n> ${script}`);
  execFileSync(process.execPath, [path.join(ROOT_DIR, script)], { stdio: 'inherit', cwd: ROOT_DIR });
}

async function main() {
  const { host, port, database } = connectionSettings();

  if (process.env.NODE_ENV !== 'development') refuse('NODE_ENV must be exactly "development".');
  if (!['127.0.0.1', 'localhost'].includes(host)) refuse(`DB_HOST is "${host}". Reset only runs against this machine.`);
  if (database !== 'medicore') refuse(`DB_NAME is "${database}". Reset only runs against "medicore".`);

  console.log(`This permanently deletes every row in "${database}" on ${host}:${port}.`);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const typed = (await rl.question(`Type the database name to confirm: `)).trim();
  rl.close();
  if (typed !== database) refuse('Confirmation did not match. Nothing was changed.');

  const conn = await mysql.createConnection({ host, port, user: 'root', password: requireEnv('MYSQL_ROOT_PASSWORD') });
  try {
    await conn.query(`DROP DATABASE IF EXISTS \`${database}\``);
    console.log(`Dropped ${database}.`);
  } finally {
    await conn.end();
  }

  run('database/setup/create-database-and-users.js');
  run('database/migrate.js');
  run('database/setup/grant-app-privileges.js');

  const seedScript = 'database/seeds/demo-data.js';
  if (existsSync(path.join(ROOT_DIR, seedScript))) {
    run(seedScript);
  } else {
    console.log('\nNo seed script yet (database/seeds/demo-data.js). Skipping demo data.');
  }

  console.log('\nReset complete. Run npm run create-admin to create the first administrator.');
}

main().catch((err) => {
  console.error(`\ndb:reset failed: ${err.message}`);
  process.exit(1);
});
