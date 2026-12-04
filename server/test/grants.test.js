// What the database itself lets medicore_app do (docs/database-design.md 9.6):   npm test
// The other tests prove the app behaves; these prove the MySQL account can't do more
// than the app needs, even if the app has a bug or an injection.

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mysql from 'mysql2/promise';
import { ROOT_DIR, requireEnv } from '../../database/lib/env.js';
import { config } from '../src/config.js';
import { pool } from '../src/db/pool.js';

// Same hard stop as helpers.js (which this file doesn't load: it needs no app server).
if (!config.db.database.endsWith('_test') || config.nodeEnv !== 'test') {
  console.error(`Refusing to run tests against "${config.db.database}" (NODE_ENV=${config.nodeEnv}). Use: npm test`);
  process.exit(1);
}

after(() => pool.end());

const TABLE_ACCESS_DENIED = 1142; // ER_TABLEACCESS_DENIED_ERROR

async function refused(sql, what) {
  await assert.rejects(pool.query(sql), (err) => {
    assert.equal(err.errno, TABLE_ACCESS_DENIED, `${what}: expected MySQL error 1142, got ${err.errno} ${err.code}`);
    return true;
  }, `${what} was allowed: medicore_app must not have that privilege`);
}

// The app user's grants on one table of the test database, as MySQL reports them.
async function grantsOn(table) {
  const [rows] = await pool.query('SHOW GRANTS FOR CURRENT_USER()');
  return rows
    .map((r) => Object.values(r)[0])
    .filter((line) => line.includes(`\`${config.db.database}\`.\`${table}\``))
    .map((line) => line.replace(/^GRANT (.*) ON .*$/, '$1'));
}

function runGrantScript() {
  execFileSync(process.execPath, [path.join(ROOT_DIR, 'database/setup/grant-app-privileges.js')], {
    cwd: ROOT_DIR,
    env: { ...process.env, DB_NAME: config.db.database },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}

describe('medicore_app on the admin-editable lookup tables', () => {
  test('the tests run as medicore_app, not root or the migrator', async () => {
    const [[{ user }]] = await pool.query('SELECT CURRENT_USER() AS user');
    assert.equal(user, `${config.db.user}@%`);
    assert.notEqual(config.db.user, 'root');
  });

  test('can read both tables', async () => {
    const [[{ settings }]] = await pool.query('SELECT COUNT(*) AS settings FROM system_settings');
    const [[{ steps }]] = await pool.query('SELECT COUNT(*) AS steps FROM registration_steps');
    assert.ok(settings >= 2, 'the seeded settings are readable');
    assert.ok(steps >= 1, 'the seeded steps are readable');
  });

  // WHERE 1 = 0: if the privilege were there, these would succeed and change nothing.
  test('cannot change system_settings: UPDATE, INSERT and DELETE get 1142', async () => {
    await refused("UPDATE system_settings SET setting_value = 'X' WHERE 1 = 0", 'UPDATE system_settings');
    await refused("INSERT INTO system_settings (setting_key, setting_value) SELECT 'x', 'x' FROM DUAL WHERE 1 = 0", 'INSERT INTO system_settings');
    await refused('DELETE FROM system_settings WHERE 1 = 0', 'DELETE FROM system_settings');
  });

  test('cannot change registration_steps: INSERT, UPDATE and DELETE get 1142', async () => {
    await refused("INSERT INTO registration_steps (name, sort_order) SELECT 'x', 1 FROM DUAL WHERE 1 = 0", 'INSERT INTO registration_steps');
    await refused('UPDATE registration_steps SET is_active = FALSE WHERE 1 = 0', 'UPDATE registration_steps');
    await refused('DELETE FROM registration_steps WHERE 1 = 0', 'DELETE FROM registration_steps');
  });

  test('rerunning the grant script takes back a privilege granted by hand', async () => {
    const root = await mysql.createConnection({
      host: config.db.host,
      port: config.db.port,
      user: 'root',
      password: requireEnv('MYSQL_ROOT_PASSWORD'),
    });
    try {
      await root.query(`GRANT UPDATE ON \`${config.db.database}\`.\`system_settings\` TO '${config.db.user}'@'%'`);
    } finally {
      await root.end();
    }
    assert.deepEqual(await grantsOn('system_settings'), ['SELECT, UPDATE'], 'the extra grant took effect');

    runGrantScript();
    assert.deepEqual(await grantsOn('system_settings'), ['SELECT']);
    assert.deepEqual(await grantsOn('registration_steps'), ['SELECT']);

    runGrantScript();
    assert.deepEqual(await grantsOn('system_settings'), ['SELECT'], 'a second run changes nothing');
    await refused("UPDATE system_settings SET setting_value = 'X' WHERE 1 = 0", 'UPDATE system_settings after the rerun');
  });
});
