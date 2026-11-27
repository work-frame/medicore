// Rebuilds the TEST database (medicore_test) from scratch: drop, create, migrate, grant.
// Runs automatically before `npm test`. Never touches the development database.
//
//   npm run db:test-prepare
//
// Refuses unless the target is local and its name ends in "_test".

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { ROOT_DIR, requireEnv } from '../lib/env.js';

const TEST_DB = 'medicore_test';
const host = requireEnv('DB_HOST');
const port = Number(requireEnv('DB_PORT'));

if (!['127.0.0.1', 'localhost'].includes(host)) {
  console.error(`db:test-prepare refused: DB_HOST is "${host}". Tests only run against this machine.`);
  process.exit(1);
}
if (process.env.NODE_ENV === 'production') {
  console.error('db:test-prepare refused: NODE_ENV is production.');
  process.exit(1);
}

const env = { ...process.env, DB_NAME: TEST_DB };

function run(script) {
  execFileSync(process.execPath, [path.join(ROOT_DIR, script)], { cwd: ROOT_DIR, env, stdio: ['ignore', 'ignore', 'inherit'] });
}

const conn = await mysql.createConnection({ host, port, user: 'root', password: requireEnv('MYSQL_ROOT_PASSWORD') });
try {
  await conn.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
} finally {
  await conn.end();
}
run('database/setup/create-database-and-users.js');
run('database/migrate.js');
run('database/setup/grant-app-privileges.js');
console.log(`Test database ${TEST_DB} rebuilt from migrations.`);
