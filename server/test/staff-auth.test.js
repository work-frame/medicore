// Integration tests for staff authentication and authorization.
// Runs the real app against your development database:   npm test
//
// Each run creates its own TEST- staff accounts with random numbers, so it never
// touches DEV- or admin accounts. The app user cannot delete rows, so TEST- accounts
// stay until the next npm run db:reset. That is expected.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { pool } from '../src/db/pool.js';
import { sessionStore } from '../src/session.js';
import { staffOnly } from '../src/middleware/auth.js';
import { hashPassword } from '../src/lib/passwords.js';

const ORIGIN = config.appOrigins[0];
const TEMP_PASSWORD = 'Temp-Pass-123';
const NEW_PASSWORD = 'New-Secure-Pass-456';
let server;
let baseUrl;

// A tiny browser stand-in: remembers the session cookie and sends our Origin.
function client() {
  let cookie = null;
  const call = async (method, path, body, { origin = ORIGIN } = {}) => {
    const headers = { 'content-type': 'application/json' };
    if (origin) headers.origin = origin;
    if (cookie) headers.cookie = cookie;
    const res = await fetch(baseUrl + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    const json = await res.json().catch(() => null);
    return { status: res.status, body: json, setCookie };
  };
  return {
    get: (path) => call('GET', path),
    post: (path, body, opts) => call('POST', path, body, opts),
    login: (staffNumber, password) => call('POST', '/api/auth/staff/login', { staffNumber, password }),
  };
}

async function createTestStaff(role, { expiresInHours = 72, active = true } = {}) {
  const staffNumber = `TEST-${randomBytes(4).toString('hex').toUpperCase()}`;
  await pool.query(
    `INSERT INTO staff_users (staff_number, surname, first_name, role, password_hash,
                              must_change_password, temporary_password_expires_at, is_active)
     VALUES (?, 'Test', 'User', ?, ?, TRUE, UTC_TIMESTAMP() + INTERVAL ? HOUR, ?)`,
    [staffNumber, role, await hashPassword(TEMP_PASSWORD), expiresInHours, active]
  );
  return staffNumber;
}

before(async () => {
  const app = createApp({
    extraRoutes: (a) => {
      a.get('/api/_test/receptionist-only', ...staffOnly('receptionist'), (req, res) => res.json({ data: 'ok' }));
      a.get('/api/_test/any-staff', ...staffOnly(), (req, res) => res.json({ data: req.staff.role }));
    },
  });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await sessionStore.close().catch(() => {});
  await pool.end();
});

describe('basics', () => {
  test('health check reports ok', async () => {
    const res = await client().get('/api/health');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { data: { status: 'ok' } });
  });

  test('unknown API route returns JSON 404', async () => {
    const res = await client().get('/api/nope');
    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
  });

  test('POST without our Origin is rejected (CSRF)', async () => {
    const c = client();
    for (const origin of [null, 'https://evil.example']) {
      const res = await c.post('/api/auth/staff/login', { staffNumber: 'X', password: 'y' }, { origin });
      assert.equal(res.status, 403);
      assert.equal(res.body.error.code, 'ORIGIN_REJECTED');
    }
  });

  test('missing fields return VALIDATION_ERROR with details', async () => {
    const res = await client().post('/api/auth/staff/login', { staffNumber: '' });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.ok(res.body.error.details.length >= 1);
  });

  test('protected route without a session returns 401', async () => {
    const res = await client().get('/api/_test/any-staff');
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'NOT_AUTHENTICATED');
  });
});

describe('login', () => {
  test('wrong password and unknown user get the identical answer', async () => {
    const staffNumber = await createTestStaff('nurse');
    const wrong = await client().login(staffNumber, 'not-the-password');
    const unknown = await client().login('NO-SUCH-STAFF', 'whatever');
    for (const res of [wrong, unknown]) {
      assert.equal(res.status, 401);
      assert.deepEqual(res.body, { error: { code: 'INVALID_CREDENTIALS', message: 'Invalid login details.' } });
    }
  });

  test('deactivated account gets the same generic answer', async () => {
    const staffNumber = await createTestStaff('nurse', { active: false });
    const res = await client().login(staffNumber, TEMP_PASSWORD);
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'INVALID_CREDENTIALS');
  });

  test('expired temporary password is refused', async () => {
    const staffNumber = await createTestStaff('nurse', { expiresInHours: -1 });
    const res = await client().login(staffNumber, TEMP_PASSWORD);
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'TEMP_PASSWORD_EXPIRED');
  });

  test('successful login sets an httpOnly, SameSite=Strict cookie and never returns the hash', async () => {
    const staffNumber = await createTestStaff('nurse');
    const res = await client().login(staffNumber, TEMP_PASSWORD);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.mustChangePassword, true);
    assert.equal(res.body.data.staff.role, 'nurse');
    assert.match(res.setCookie, /HttpOnly/i);
    assert.match(res.setCookie, /SameSite=Strict/i);
    assert.ok(!JSON.stringify(res.body).includes('argon2'));
  });
});

describe('temporary password and password change', () => {
  test('full first-login flow', async () => {
    const staffNumber = await createTestStaff('receptionist');
    const c = client();
    await c.login(staffNumber, TEMP_PASSWORD);

    // Blocked everywhere except change-password, me and logout.
    let res = await c.get('/api/_test/receptionist-only');
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'PASSWORD_CHANGE_REQUIRED');
    res = await c.get('/api/auth/staff/me');
    assert.equal(res.status, 200);

    res = await c.post('/api/auth/staff/change-password', { currentPassword: TEMP_PASSWORD, newPassword: 'short' });
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    res = await c.post('/api/auth/staff/change-password', { currentPassword: 'wrong', newPassword: NEW_PASSWORD });
    assert.equal(res.body.error.code, 'WRONG_PASSWORD');
    res = await c.post('/api/auth/staff/change-password', { currentPassword: TEMP_PASSWORD, newPassword: TEMP_PASSWORD });
    assert.equal(res.body.error.code, 'SAME_PASSWORD');
    res = await c.post('/api/auth/staff/change-password', {
      currentPassword: TEMP_PASSWORD,
      newPassword: `x${staffNumber}x`,
    });
    assert.equal(res.body.error.code, 'WEAK_PASSWORD');

    res = await c.post('/api/auth/staff/change-password', { currentPassword: TEMP_PASSWORD, newPassword: NEW_PASSWORD });
    assert.equal(res.status, 200);

    // Same session keeps working, now unblocked.
    res = await c.get('/api/_test/receptionist-only');
    assert.equal(res.status, 200);

    // Old password no longer works; new one does.
    assert.equal((await client().login(staffNumber, TEMP_PASSWORD)).status, 401);
    assert.equal((await client().login(staffNumber, NEW_PASSWORD)).status, 200);

    const [[row]] = await pool.query(
      'SELECT must_change_password, temporary_password_expires_at FROM staff_users WHERE staff_number = ?',
      [staffNumber]
    );
    assert.equal(row.must_change_password, 0);
    assert.equal(row.temporary_password_expires_at, null);
  });

  test('changing the password ends every other session', async () => {
    const staffNumber = await createTestStaff('nurse');
    const laptop = client();
    const otherPc = client();
    await laptop.login(staffNumber, TEMP_PASSWORD);
    await otherPc.login(staffNumber, TEMP_PASSWORD);
    assert.equal((await otherPc.get('/api/auth/staff/me')).status, 200);

    await laptop.post('/api/auth/staff/change-password', { currentPassword: TEMP_PASSWORD, newPassword: NEW_PASSWORD });

    const res = await otherPc.get('/api/auth/staff/me');
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'SESSION_ENDED');
    assert.equal((await laptop.get('/api/auth/staff/me')).status, 200);
  });

  test('deactivating an account ends its session immediately', async () => {
    const staffNumber = await createTestStaff('nurse');
    const c = client();
    await c.login(staffNumber, TEMP_PASSWORD);
    await pool.query('UPDATE staff_users SET is_active = FALSE WHERE staff_number = ?', [staffNumber]);
    const res = await c.get('/api/auth/staff/me');
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'SESSION_ENDED');
  });
});

describe('roles', () => {
  async function activeClient(role) {
    const staffNumber = await createTestStaff(role);
    const c = client();
    await c.login(staffNumber, TEMP_PASSWORD);
    await c.post('/api/auth/staff/change-password', { currentPassword: TEMP_PASSWORD, newPassword: NEW_PASSWORD });
    return c;
  }

  test('receptionist passes a receptionist-only route', async () => {
    const res = await (await activeClient('receptionist')).get('/api/_test/receptionist-only');
    assert.equal(res.status, 200);
  });

  for (const role of ['doctor', 'nurse', 'pharmacist']) {
    test(`${role} is refused on a receptionist-only route`, async () => {
      const res = await (await activeClient(role)).get('/api/_test/receptionist-only');
      assert.equal(res.status, 403);
      assert.equal(res.body.error.code, 'FORBIDDEN');
    });
  }

  test('role is re-read on every request', async () => {
    const staffNumber = await createTestStaff('doctor');
    const c = client();
    await c.login(staffNumber, TEMP_PASSWORD);
    await c.post('/api/auth/staff/change-password', { currentPassword: TEMP_PASSWORD, newPassword: NEW_PASSWORD });
    assert.equal((await c.get('/api/_test/receptionist-only')).status, 403);
    await pool.query("UPDATE staff_users SET role = 'receptionist' WHERE staff_number = ?", [staffNumber]);
    assert.equal((await c.get('/api/_test/receptionist-only')).status, 200);
  });
});

describe('logout and audit', () => {
  test('logout ends the session', async () => {
    const staffNumber = await createTestStaff('nurse');
    const c = client();
    await c.login(staffNumber, TEMP_PASSWORD);
    assert.equal((await c.post('/api/auth/staff/logout')).status, 200);
    assert.equal((await c.get('/api/auth/staff/me')).status, 401);
  });

  test('audit trail records logins and never stores passwords', async () => {
    const staffNumber = await createTestStaff('nurse');
    await client().login(staffNumber, 'wrong-password');
    const c = client();
    await c.login(staffNumber, TEMP_PASSWORD);
    await c.post('/api/auth/staff/change-password', { currentPassword: TEMP_PASSWORD, newPassword: NEW_PASSWORD });

    const [rows] = await pool.query(
      `SELECT a.actor_type, a.event_type, a.new_values, a.ip_address
       FROM audit_logs a JOIN staff_users s ON s.id = a.entity_id AND a.entity_type = 'staff_user'
       WHERE s.staff_number = ? ORDER BY a.id`,
      [staffNumber]
    );
    assert.deepEqual(
      rows.map((r) => `${r.actor_type}:${r.event_type}`),
      ['anonymous:login_failed', 'staff:login_succeeded', 'staff:password_changed']
    );
    const everything = JSON.stringify(rows);
    for (const secret of [TEMP_PASSWORD, NEW_PASSWORD, 'wrong-password', 'argon2']) {
      assert.ok(!everything.includes(secret), `audit must not contain ${secret}`);
    }
    assert.ok(rows.every((r) => r.ip_address));
  });
});

// Runs last: it uses up this test run's failed-attempt allowance for 127.0.0.1.
describe('rate limiting', () => {
  test('the 11th failed login from one IP within 15 minutes gets 429', async () => {
    const c = client();
    let last;
    for (let i = 0; i < 11; i += 1) {
      last = await c.login(`RATE-${i}`, 'wrong');
    }
    assert.equal(last.status, 429);
    assert.equal(last.body.error.code, 'TOO_MANY_ATTEMPTS');
  });
});
