// The application's single MySQL connection pool, using the restricted medicore_app user.
// - multipleStatements stays off (the default): one query per call limits SQL injection damage.
// - Every connection is set to UTC when it opens, as the design requires.
// - timezone 'Z' makes mysql2 read and write JavaScript Dates as UTC.

import mysql from 'mysql2';
import { config } from '../config.js';

const corePool = mysql.createPool({
  host: config.db.host,
  port: config.db.port,
  database: config.db.database,
  user: config.db.user,
  password: config.db.password,
  timezone: 'Z',
  connectionLimit: 10,
  charset: 'utf8mb4',
});

corePool.on('connection', (connection) => {
  connection.query("SET time_zone = '+00:00'");
});

export const pool = corePool.promise();

// Runs fn(conn) inside a transaction. Commits if fn succeeds, rolls back if it throws.
export async function withTransaction(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}
