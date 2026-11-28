// Integration tests for patient registration and search:   npm test
// Every patient created here has a random surname starting "Zt", so tests never
// collide with seeded data or with each other's runs.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { withTransaction } from '../src/db/pool.js';
import { activeStaffClient, client, pool, randomTag, startTestServer, stopTestServer } from './helpers.js';

let receptionist;

before(async () => {
  await startTestServer();
  receptionist = await activeStaffClient('receptionist');
});
after(stopTestServer);

function student(overrides = {}) {
  return {
    registrationPath: 'new',
    patientType: 'student',
    matricNumber: randomTag('MCU/TST/'),
    surname: randomTag('Zt').replace(/[0-9]/g, 'x'),
    firstName: 'Amaka',
    sex: 'female',
    dateOfBirth: '2007-05-14',
    ...overrides,
  };
}

const countPatients = async () => (await pool.query('SELECT COUNT(*) AS n FROM patients'))[0][0].n;

describe('who may register', () => {
  test('no session gets 401', async () => {
    const res = await client().post('/api/patients', student());
    assert.equal(res.status, 401);
  });

  for (const role of ['doctor', 'nurse', 'pharmacist']) {
    test(`${role} gets 403 and nothing is created`, async () => {
      const before = await countPatients();
      const res = await (await activeStaffClient(role)).post('/api/patients', student());
      assert.equal(res.status, 403);
      assert.equal(res.body.error.code, 'FORBIDDEN');
      assert.equal(await countPatients(), before);
    });
  }

  test('admin may register', async () => {
    const res = await (await activeStaffClient('admin')).post('/api/patients', student());
    assert.equal(res.status, 201);
  });
});

describe('new patient path', () => {
  test('student gets a generated clinic number and a one-time temporary password', async () => {
    const input = student({ matricNumber: ` ${randomTag('mcu/tst/').toLowerCase()} ` });
    const res = await receptionist.post('/api/patients', input);
    assert.equal(res.status, 201);
    const { patient, portalAccount } = res.body.data;

    assert.match(patient.clinicNumber, /^MCU\/2026\/2027\/\d{4,}$/);
    assert.equal(patient.matricNumber, input.matricNumber.trim().toUpperCase());
    assert.equal(patient.digitizationStatus, 'not_digitized');
    assert.equal(res.headers.get('cache-control'), 'no-store');

    assert.match(portalAccount.temporaryPassword, /^[A-HJ-NP-Za-hj-np-z2-9]{10}$/);
    assert.deepEqual(portalAccount.loginWith, [patient.clinicNumber, patient.matricNumber]);
    const hours = (new Date(portalAccount.expiresAt) - Date.now()) / 3.6e6;
    assert.ok(hours > 71.9 && hours <= 72, `expiry ${hours}h`);

    const [[account]] = await pool.query(
      'SELECT password_hash, must_change_password FROM patient_accounts WHERE patient_id = ?',
      [patient.id]
    );
    assert.match(account.password_hash, /^\$argon2id\$/);
    assert.equal(account.must_change_password, 1);

    const [audit] = await pool.query(
      `SELECT event_type, new_values FROM audit_logs
       WHERE (entity_type = 'patient' AND entity_id = ? AND event_type = 'patient_created')
          OR (entity_type = 'patient_account' AND JSON_EXTRACT(new_values, '$.patient_id') = ?)
       ORDER BY id`,
      [patient.id, patient.id]
    );
    assert.deepEqual(audit.map((a) => a.event_type), ['patient_created', 'patient_account_created']);
    assert.ok(!JSON.stringify(audit).includes(portalAccount.temporaryPassword));
  });

  test('fresher with no matric number can register', async () => {
    const res = await receptionist.post('/api/patients', student({ matricNumber: '' }));
    assert.equal(res.status, 201);
    assert.equal(res.body.data.patient.matricNumber, null);
    assert.deepEqual(res.body.data.portalAccount.loginWith, [res.body.data.patient.clinicNumber]);
  });

  test('staff patient gets no portal account', async () => {
    const res = await receptionist.post(
      '/api/patients',
      student({ patientType: 'staff', matricNumber: '', staffNumber: randomTag('STF-') })
    );
    assert.equal(res.status, 201);
    assert.equal(res.body.data.portalAccount, null);
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM patient_accounts WHERE patient_id = ?', [
      res.body.data.patient.id,
    ]);
    assert.equal(n, 0);
  });

  test('a clinic number typed on the "new" path is refused, not silently ignored', async () => {
    const res = await receptionist.post('/api/patients', student({ clinicNumber: 'MCU/2026/2027/9999' }));
    assert.equal(res.status, 400);
    assert.equal(res.body.error.details[0].field, 'clinicNumber');
  });
});

describe('existing card path', () => {
  test('keeps the number from the card, normalised', async () => {
    const card = `mcu/2019/2020/${String(Math.floor(Math.random() * 9000) + 1000)}`;
    const res = await receptionist.post(
      '/api/patients',
      student({ registrationPath: 'existing_card', clinicNumber: ` ${card} ` })
    );
    assert.equal(res.status, 201);
    assert.equal(res.body.data.patient.clinicNumber, card.toUpperCase());
  });

  test('card path without a number is refused', async () => {
    const res = await receptionist.post('/api/patients', student({ registrationPath: 'existing_card' }));
    assert.equal(res.status, 400);
    assert.equal(res.body.error.details[0].field, 'clinicNumber');
  });

  test('a number already registered returns that patient and creates nothing', async () => {
    const first = await receptionist.post('/api/patients', student());
    const existingNumber = first.body.data.patient.clinicNumber;
    const before = await countPatients();
    const [[{ audits }]] = await pool.query('SELECT COUNT(*) AS audits FROM audit_logs');

    const res = await receptionist.post(
      '/api/patients',
      student({ registrationPath: 'existing_card', clinicNumber: existingNumber.toLowerCase() })
    );
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'CLINIC_NUMBER_EXISTS');
    assert.equal(res.body.error.details.existingPatient.id, first.body.data.patient.id);
    assert.equal(await countPatients(), before);
    const [[{ audits: after }]] = await pool.query('SELECT COUNT(*) AS audits FROM audit_logs');
    assert.equal(after, audits, 'no audit row for a refused duplicate');
  });

  test('a duplicate matric number returns the existing patient', async () => {
    const first = await receptionist.post('/api/patients', student());
    const res = await receptionist.post('/api/patients', student({ matricNumber: first.body.data.patient.matricNumber }));
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'MATRIC_NUMBER_EXISTS');
    assert.equal(res.body.error.details.existingPatient.id, first.body.data.patient.id);
  });
});

describe('validation', () => {
  const cases = [
    ['staff patient with a matric number', { patientType: 'staff', staffNumber: 'STF-1' }, 'matricNumber'],
    ['student with a staff number', { staffNumber: 'STF-2' }, 'staffNumber'],
    ['impossible date', { dateOfBirth: '2007-02-30' }, 'dateOfBirth'],
    ['future date', { dateOfBirth: '2099-01-01' }, 'dateOfBirth'],
    ['digits in a name', { firstName: 'Am4ka' }, 'firstName'],
    ['bad phone', { phone: '12ab' }, 'phone'],
    ['unknown sex value', { sex: 'x' }, 'sex'],
  ];
  for (const [label, override, field] of cases) {
    test(`rejects ${label}`, async () => {
      const res = await receptionist.post('/api/patients', student(override));
      assert.equal(res.status, 400, JSON.stringify(res.body));
      assert.ok(res.body.error.details.some((d) => d.field === field), JSON.stringify(res.body.error.details));
    });
  }
});

describe('atomicity', () => {
  test('a failure inside the transaction leaves no patient behind', async () => {
    const surname = randomTag('Zrb').replace(/[0-9]/g, 'x');
    await assert.rejects(
      withTransaction(async (conn) => {
        await conn.query(
          `INSERT INTO patients (patient_type, clinic_number, surname, first_name, sex, date_of_birth, registered_by)
           VALUES ('student', ?, ?, 'Roll', 'male', '2006-01-01', (SELECT id FROM staff_users LIMIT 1))`,
          [randomTag('RB/'), surname]
        );
        throw new Error('simulated failure after the patient insert');
      })
    );
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM patients WHERE surname = ?', [surname]);
    assert.equal(n, 0);
  });
});

describe('search', () => {
  let a;
  let b;
  const surname = randomTag('Zs').replace(/[0-9]/g, 'q');

  before(async () => {
    a = (await receptionist.post('/api/patients', student({ surname, firstName: 'Chioma' }))).body.data.patient;
    b = (await receptionist.post('/api/patients', student({ surname, firstName: 'Bayo', sex: 'male' }))).body.data.patient;
  });

  const search = (c, q, extra = '') => c.get(`/api/patients/search?q=${encodeURIComponent(q)}${extra}`);

  test('exact clinic number, any case, missing leading zeros', async () => {
    const [prefix, serial] = [a.clinicNumber.slice(0, a.clinicNumber.lastIndexOf('/') + 1), a.clinicNumber.split('/').pop()];
    for (const q of [a.clinicNumber, a.clinicNumber.toLowerCase(), prefix + String(Number(serial))]) {
      const res = await search(receptionist, q);
      assert.equal(res.status, 200);
      assert.equal(res.body.data.matchType, 'identifier');
      assert.deepEqual(res.body.data.results.map((r) => r.id), [a.id], `query ${q}`);
    }
  });

  test('exact matric number', async () => {
    const res = await search(receptionist, b.matricNumber.toLowerCase());
    assert.deepEqual(res.body.data.results.map((r) => r.id), [b.id]);
  });

  test('surname returns both, sorted by first name, without phone numbers', async () => {
    const res = await search(receptionist, surname.toLowerCase());
    assert.equal(res.body.data.matchType, 'name');
    assert.deepEqual(res.body.data.results.map((r) => r.firstName), ['Bayo', 'Chioma']);
    assert.ok(!('phone' in res.body.data.results[0]));
  });

  test('two words match in either order', async () => {
    for (const q of [`${surname} Chi`, `Chioma ${surname}`]) {
      const res = await search(receptionist, q);
      assert.deepEqual(res.body.data.results.map((r) => r.id), [a.id], `query ${q}`);
    }
  });

  test('pagination', async () => {
    const page1 = await search(receptionist, surname, '&pageSize=1&page=1');
    const page2 = await search(receptionist, surname, '&pageSize=1&page=2');
    assert.equal(page1.body.data.total, 2);
    assert.equal(page1.body.data.totalPages, 2);
    assert.notEqual(page1.body.data.results[0].id, page2.body.data.results[0].id);
  });

  test('% and _ are matched literally, not as wildcards', async () => {
    const res = await search(receptionist, 'Z%');
    assert.equal(res.body.data.total, 0);
  });

  test('a one-character query is refused', async () => {
    const res = await search(receptionist, 'Z');
    assert.equal(res.status, 400);
  });

  test('every staff role can search; nobody without a session can', async () => {
    for (const role of ['doctor', 'nurse', 'pharmacist']) {
      const res = await search(await activeStaffClient(role), surname);
      assert.equal(res.status, 200, role);
    }
    assert.equal((await search(client(), surname)).status, 401);
  });

  test('searches are audited', async () => {
    await search(receptionist, surname);
    const [[row]] = await pool.query(
      "SELECT new_values FROM audit_logs WHERE event_type = 'patient_searched' ORDER BY id DESC LIMIT 1"
    );
    const values = typeof row.new_values === 'string' ? JSON.parse(row.new_values) : row.new_values;
    assert.equal(values.query, surname);
  });
});

describe('portal password issue and reissue', () => {
  const login = (identifier, password) => client().post('/api/auth/patient/login', { identifier, password });

  test('only receptionists and admins may issue portal passwords', async () => {
    const created = (await receptionist.post('/api/patients', student())).body.data.patient;
    for (const role of ['doctor', 'nurse', 'pharmacist']) {
      const res = await (await activeStaffClient(role)).post(`/api/patients/${created.id}/reissue-password`);
      assert.equal(res.status, 403, role);
    }
    assert.equal((await (await activeStaffClient('admin')).post(`/api/patients/${created.id}/reissue-password`)).status, 200);
  });

  test('staff patients and unknown patients are refused', async () => {
    const staffPatient = (await receptionist.post('/api/patients', student({ patientType: 'staff', matricNumber: '', staffNumber: randomTag('STF-') }))).body.data.patient;
    const res = await receptionist.post(`/api/patients/${staffPatient.id}/reissue-password`);
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'NO_PORTAL_ACCOUNT');
    assert.equal((await receptionist.post('/api/patients/999999999/reissue-password')).status, 404);
  });

  test('a student without an account (e.g. seeded) gets one created', async () => {
    const [[staffRow]] = await pool.query('SELECT id FROM staff_users LIMIT 1');
    const clinicNumber = randomTag('SEED/');
    const [r] = await pool.query(
      `INSERT INTO patients (patient_type, clinic_number, surname, first_name, sex, date_of_birth, registered_by)
       VALUES ('student', ?, 'Zseeded', 'Ada', 'female', '2005-05-05', ?)`,
      [clinicNumber, staffRow.id]
    );
    const res = await receptionist.post(`/api/patients/${r.insertId}/reissue-password`);
    assert.equal(res.status, 201);
    assert.equal(res.body.data.created, true);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const ok = await login(clinicNumber, res.body.data.portalAccount.temporaryPassword);
    assert.equal(ok.body.data.mustChangePassword, true);
  });

  test('student password minimum is 8 characters: 7 refused, exactly 8 accepted', async () => {
    const { patient, portalAccount } = (await receptionist.post('/api/patients', student())).body.data;
    const phone = client();
    await phone.post('/api/auth/patient/login', { identifier: patient.clinicNumber, password: portalAccount.temporaryPassword });
    let res = await phone.post('/api/auth/patient/change-password', { currentPassword: portalAccount.temporaryPassword, newPassword: 'Abcd123' });
    assert.equal(res.status, 400);
    assert.match(res.body.error.details[0].message, /at least 8 characters/);
    res = await phone.post('/api/auth/patient/change-password', { currentPassword: portalAccount.temporaryPassword, newPassword: 'Abcd1234' });
    assert.equal(res.status, 200);
    assert.equal((await phone.get('/api/patient/me')).status, 200);
  });

  test('reissue: old password and old sessions stop working; new password forces a change; nothing secret is audited', async () => {
    const { patient, portalAccount } = (await receptionist.post('/api/patients', student())).body.data;
    const phone = client();
    await phone.post('/api/auth/patient/login', { identifier: patient.clinicNumber, password: portalAccount.temporaryPassword });
    await phone.post('/api/auth/patient/change-password', { currentPassword: portalAccount.temporaryPassword, newPassword: 'Student-Pass-2026' });
    assert.equal((await phone.get('/api/patient/me')).status, 200);

    const res = await receptionist.post(`/api/patients/${patient.id}/reissue-password`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.created, false);
    const fresh = res.body.data.portalAccount.temporaryPassword;

    assert.equal((await phone.get('/api/patient/me')).body.error.code, 'SESSION_ENDED');
    assert.equal((await login(patient.clinicNumber, 'Student-Pass-2026')).status, 401);
    const again = await login(patient.matricNumber, fresh);
    assert.equal(again.body.data.mustChangePassword, true);

    const [rows] = await pool.query(
      "SELECT new_values FROM audit_logs WHERE event_type = 'password_issued' AND entity_type = 'patient_account' ORDER BY id DESC LIMIT 1"
    );
    assert.ok(!JSON.stringify(rows).includes(fresh));
  });
});
