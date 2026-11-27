// Integration tests: staff account management (FR-AUTH-04).   npm test

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { activeStaffClient, client, NEW_PASSWORD, pool, randomTag, startTestServer, stopTestServer } from './helpers.js';

let admin;

before(async () => {
  await startTestServer();
  admin = await activeStaffClient('admin');
});
after(stopTestServer);

const newStaff = (role = 'nurse') => ({ staffNumber: randomTag('ST-'), surname: 'Okon', firstName: 'Ebere', role });

async function myId(c) {
  return (await c.get('/api/auth/staff/me')).body.data.staff.id;
}

describe('access', () => {
  test('only admins may manage staff', async () => {
    for (const role of ['receptionist', 'nurse', 'doctor', 'pharmacist']) {
      const c = await activeStaffClient(role);
      assert.equal((await c.get('/api/staff')).status, 403, role);
      assert.equal((await c.post('/api/staff', newStaff())).status, 403, role);
    }
    assert.equal((await client().get('/api/staff')).status, 401);
  });
});

describe('create and list', () => {
  test('creates an account with a one-time temporary password the person can use', async () => {
    const input = newStaff('pharmacist');
    const res = await admin.post('/api/staff', { ...input, staffNumber: input.staffNumber.toLowerCase() });
    assert.equal(res.status, 201);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const { staff, temporaryPassword } = res.body.data;
    assert.equal(staff.staffNumber, input.staffNumber);
    assert.equal(staff.role, 'pharmacist');
    assert.equal(staff.mustChangePassword, true);
    assert.match(temporaryPassword, /^[A-Za-z2-9]{10}$/);

    const login = await client().login(input.staffNumber, temporaryPassword);
    assert.equal(login.status, 200);
    assert.equal(login.body.data.mustChangePassword, true);

    const list = (await admin.get('/api/staff')).body.data.staff;
    assert.ok(list.some((s) => s.id === staff.id));
    assert.ok(!JSON.stringify(list).includes('argon2'), 'never lists hashes');

    const [audit] = await pool.query(
      "SELECT new_values FROM audit_logs WHERE event_type = 'staff_account_created' AND entity_id = ?",
      [staff.id]
    );
    assert.equal(audit.length, 1);
    assert.ok(!JSON.stringify(audit).includes(temporaryPassword));
  });

  test('duplicate staff number gets 409; bad input gets 400', async () => {
    const input = newStaff();
    await admin.post('/api/staff', input);
    assert.equal((await admin.post('/api/staff', input)).body.error.code, 'STAFF_NUMBER_EXISTS');
    assert.equal((await admin.post('/api/staff', { ...newStaff(), role: 'janitor' })).status, 400);
    assert.equal((await admin.post('/api/staff', { ...newStaff(), firstName: 'B0b' })).status, 400);
  });
});

describe('change role', () => {
  test('takes effect on the person’s very next request', async () => {
    const input = newStaff('nurse');
    const { staff, temporaryPassword } = (await admin.post('/api/staff', input)).body.data;
    const c = client();
    await c.login(input.staffNumber, temporaryPassword);
    await c.post('/api/auth/staff/change-password', { currentPassword: temporaryPassword, newPassword: NEW_PASSWORD });
    assert.equal((await c.post('/api/patients', {})).status, 403, 'nurse cannot register');

    const res = await admin.put(`/api/staff/${staff.id}/role`, { role: 'receptionist' });
    assert.equal(res.body.data.staff.role, 'receptionist');
    assert.equal((await c.post('/api/patients', {})).status, 400, 'now a receptionist: reaches validation');
  });
});

describe('deactivate', () => {
  test('ends the person’s existing session immediately and blocks login', async () => {
    const input = newStaff('doctor');
    const { staff, temporaryPassword } = (await admin.post('/api/staff', input)).body.data;
    const c = client();
    await c.login(input.staffNumber, temporaryPassword);
    await c.post('/api/auth/staff/change-password', { currentPassword: temporaryPassword, newPassword: NEW_PASSWORD });
    assert.equal((await c.get('/api/visits')).status, 200);

    assert.equal((await admin.post(`/api/staff/${staff.id}/deactivate`, { reason: '' })).status, 400);
    const res = await admin.post(`/api/staff/${staff.id}/deactivate`, { reason: 'Left the clinic' });
    assert.equal(res.body.data.staff.isActive, false);

    const after = await c.get('/api/visits');
    assert.equal(after.status, 401);
    assert.equal(after.body.error.code, 'SESSION_ENDED');
    assert.equal((await client().login(input.staffNumber, NEW_PASSWORD)).status, 401);
    assert.equal((await admin.post(`/api/staff/${staff.id}/deactivate`, { reason: 'Again' })).body.error.code, 'ALREADY_INACTIVE');
  });
});

describe('reissue password', () => {
  test('old password and old sessions stop working; the new one must be changed at login', async () => {
    const input = newStaff('nurse');
    const { staff, temporaryPassword } = (await admin.post('/api/staff', input)).body.data;
    const c = client();
    await c.login(input.staffNumber, temporaryPassword);
    await c.post('/api/auth/staff/change-password', { currentPassword: temporaryPassword, newPassword: NEW_PASSWORD });

    const res = await admin.post(`/api/staff/${staff.id}/reissue-password`);
    assert.equal(res.status, 200);
    const fresh = res.body.data.temporaryPassword;
    assert.notEqual(fresh, temporaryPassword);

    assert.equal((await c.get('/api/visits')).body.error.code, 'SESSION_ENDED');
    assert.equal((await client().login(input.staffNumber, NEW_PASSWORD)).status, 401);
    const login = await client().login(input.staffNumber, fresh);
    assert.equal(login.body.data.mustChangePassword, true);
  });
});

describe('safety rules', () => {
  test('an admin cannot deactivate, demote or reissue for themselves', async () => {
    const id = await myId(admin);
    assert.equal((await admin.post(`/api/staff/${id}/deactivate`, { reason: 'Testing' })).body.error.code, 'SELF_CHANGE');
    assert.equal((await admin.put(`/api/staff/${id}/role`, { role: 'nurse' })).body.error.code, 'SELF_CHANGE');
    assert.equal((await admin.post(`/api/staff/${id}/reissue-password`)).body.error.code, 'SELF_CHANGE');
  });

  // Runs in medicore_test, so switching off every other admin is safe.
  async function onlyTheseAdminsActive(...clients) {
    const ids = await Promise.all(clients.map(myId));
    await pool.query("UPDATE staff_users SET is_active = FALSE WHERE role = 'admin' AND id NOT IN (?)", [ids]);
    return ids;
  }
  const activeAdmins = async () =>
    (await pool.query("SELECT COUNT(*) AS n FROM staff_users WHERE role = 'admin' AND is_active = TRUE"))[0][0].n;

  test('two admins deactivating each other at the same moment: exactly one admin remains, no deadlock', async () => {
    const a = await activeStaffClient('admin');
    const b = await activeStaffClient('admin');
    const [aId, bId] = await onlyTheseAdminsActive(a, b);
    const results = await Promise.all([
      a.post(`/api/staff/${bId}/deactivate`, { reason: 'Race test' }),
      b.post(`/api/staff/${aId}/deactivate`, { reason: 'Race test' }),
    ]);
    const statuses = results.map((r) => r.status).sort();
    assert.equal(statuses[0], 200, JSON.stringify(results.map((r) => r.body)));
    assert.ok([401, 409].includes(statuses[1]), `loser got ${statuses[1]}`);
    assert.ok(results.every((r) => r.status !== 500), 'no deadlock error');
    assert.equal(await activeAdmins(), 1);
  });

  test('two admins demoting each other at the same moment: exactly one admin remains', async () => {
    const a = await activeStaffClient('admin');
    const b = await activeStaffClient('admin');
    const [aId, bId] = await onlyTheseAdminsActive(a, b);
    const results = await Promise.all([
      a.put(`/api/staff/${bId}/role`, { role: 'nurse' }),
      b.put(`/api/staff/${aId}/role`, { role: 'nurse' }),
    ]);
    const statuses = results.map((r) => r.status).sort();
    assert.deepEqual(statuses, [200, 409], JSON.stringify(results.map((r) => r.body)));
    assert.equal(results.find((r) => r.status === 409).body.error.code, 'LAST_ADMIN');
    assert.equal(await activeAdmins(), 1);
  });
});
