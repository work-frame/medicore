// Shared helpers for integration tests. Each test file runs in its own process,
// starts its own copy of the app on a random port, and talks to it over HTTP.

import { randomBytes } from 'node:crypto';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { pool } from '../src/db/pool.js';
import { sessionStore } from '../src/session.js';
import { hashPassword } from '../src/lib/passwords.js';

// Hard stop: tests create, change and deactivate accounts. They must only ever run
// against a database whose name ends in "_test". Running `node --test` directly
// (without `npm test`, which loads setup-env.js) would otherwise hit the dev database.
if (!config.db.database.endsWith('_test') || config.nodeEnv !== 'test') {
  console.error(
    `Refusing to run tests against "${config.db.database}" (NODE_ENV=${config.nodeEnv}). Use: npm test`
  );
  process.exit(1);
}

export const ORIGIN = config.appOrigins[0];
export const TEMP_PASSWORD = 'Temp-Pass-123';
export const NEW_PASSWORD = 'New-Secure-Pass-456';
export { pool };

let baseUrl;
let server;

export async function startTestServer(extraRoutes) {
  const app = createApp({ extraRoutes });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
}

export async function stopTestServer() {
  await new Promise((resolve) => server.close(resolve));
  await sessionStore.close().catch(() => {});
  await pool.end();
}

export function randomTag(prefix) {
  return `${prefix}${randomBytes(4).toString('hex').toUpperCase()}`;
}

// A tiny browser stand-in: remembers the session cookie and sends our Origin.
export function client() {
  let cookie = null;
  const call = async (method, path, body, { origin = ORIGIN } = {}) => {
    const headers = { 'content-type': 'application/json' };
    if (origin) headers.origin = origin;
    if (cookie) headers.cookie = cookie;
    const res = await fetch(baseUrl + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    const json = await res.json().catch(() => null);
    return { status: res.status, body: json, setCookie, headers: res.headers };
  };
  return {
    get: (path) => call('GET', path),
    post: (path, body, opts) => call('POST', path, body, opts),
    put: (path, body, opts) => call('PUT', path, body, opts),
    login: (staffNumber, password) => call('POST', '/api/auth/staff/login', { staffNumber, password }),
  };
}

// A fresh TEST- staff account on a temporary password. Never touches DEV- or admin accounts.
export async function createTestStaff(role, { expiresInHours = 72, active = true } = {}) {
  const staffNumber = randomTag('TEST-');
  await pool.query(
    `INSERT INTO staff_users (staff_number, surname, first_name, role, password_hash,
                              must_change_password, temporary_password_expires_at, is_active)
     VALUES (?, 'Test', 'User', ?, ?, TRUE, UTC_TIMESTAMP() + INTERVAL ? HOUR, ?)`,
    [staffNumber, role, await hashPassword(TEMP_PASSWORD), expiresInHours, active]
  );
  return staffNumber;
}

// A logged-in client for a new staff member who has already changed their password.
export async function activeStaffClient(role) {
  const staffNumber = await createTestStaff(role);
  const c = client();
  await c.login(staffNumber, TEMP_PASSWORD);
  await c.post('/api/auth/staff/change-password', { currentPassword: TEMP_PASSWORD, newPassword: NEW_PASSWORD });
  c.staffNumber = staffNumber;
  return c;
}
