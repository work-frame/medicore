// Integration tests: patient login and the read-only portal.   npm test
// Two fictional students, A and B. A has a full clinical history; B must never see it.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { clinicToday } from '../src/lib/clinicTime.js';
import { activeStaffClient, client, pool, randomTag, startTestServer, stopTestServer } from './helpers.js';

const PATIENT_NEW_PASSWORD = 'Student-Pass-2026';
const DIAGNOSIS_MARKER = 'secret-diagnosis-marker';
const FINDINGS_MARKER = 'secret-findings-marker';
const REASON_MARKER = 'secret-discontinue-reason';

let receptionist;
let doctor;
let pharmacist;
let studentA; // { patient, portalAccount }
let studentB;

async function registerStudent() {
  const res = await receptionist.post('/api/patients', {
    registrationPath: 'new',
    patientType: 'student',
    matricNumber: randomTag('MCU/PT/'),
    surname: randomTag('Zw').replace(/[0-9]/g, 'r'),
    firstName: 'Tolu',
    sex: 'female',
    dateOfBirth: '2006-03-09',
  });
  assert.equal(res.status, 201);
  return res.body.data;
}

// A logged-in patient client that has already replaced the temporary password.
// Logs in with whichever password is current, so it never sends a failed attempt:
// the rate limiter counts every failed login, and so should never be fed one by accident.
async function patientClient(student) {
  const c = client();
  if (!student.passwordChanged) {
    const res = await c.post('/api/auth/patient/login', {
      identifier: student.patient.clinicNumber,
      password: student.portalAccount.temporaryPassword,
    });
    assert.equal(res.status, 200);
    await c.post('/api/auth/patient/change-password', {
      currentPassword: student.portalAccount.temporaryPassword,
      newPassword: PATIENT_NEW_PASSWORD,
    });
    student.passwordChanged = true;
  } else {
    const res = await c.post('/api/auth/patient/login', { identifier: student.patient.clinicNumber, password: PATIENT_NEW_PASSWORD });
    assert.equal(res.status, 200);
  }
  return c;
}

before(async () => {
  await startTestServer();
  [receptionist, doctor, pharmacist] = await Promise.all(
    ['receptionist', 'doctor', 'pharmacist'].map((r) => activeStaffClient(r))
  );
  studentA = await registerStudent();
  studentB = await registerStudent();

  // Student A: a visit with a consultation, one active and one discontinued drug, and slips.
  const visit = (await receptionist.post('/api/visits', { patientId: studentA.patient.id })).body.data.visit;
  await doctor.put(`/api/visits/${visit.id}/consultation`, {
    presentingComplaint: 'Fever',
    findings: FINDINGS_MARKER,
    diagnosis: DIAGNOSIS_MARKER,
    treatmentPlan: 'Antimalarial course',
  });
  const active = (await doctor.post(`/api/visits/${visit.id}/prescriptions`, {
    drugName: 'Artemether-Lumefantrine', dose: '80/480 mg', frequencyType: 'scheduled', timesPerDay: 2, durationDays: 1,
    instructions: 'After meals',
  })).body.data.prescription;
  const base = Date.now() + 2 * 3600 * 1000;
  const lagos = (ms) => new Date(ms + 3600 * 1000).toISOString().slice(0, 16);
  const { doses } = (await pharmacist.post(`/api/prescriptions/${active.id}/doses`, {
    times: [lagos(base), lagos(base + 12 * 3600 * 1000)],
  })).body.data;
  await pharmacist.post(`/api/doses/${doses[0].id}/given`);

  const stopped = (await doctor.post(`/api/visits/${visit.id}/prescriptions`, {
    drugName: 'Ibuprofen', dose: '400 mg', frequencyType: 'scheduled', timesPerDay: 1, durationDays: 2,
  })).body.data.prescription;
  await doctor.post(`/api/prescriptions/${stopped.id}/discontinue`, { reason: REASON_MARKER });

  const today = clinicToday();
  await doctor.post(`/api/visits/${visit.id}/excuse-slips`, { startsOn: today, endsOn: today });
  const revoked = (await doctor.post(`/api/visits/${visit.id}/excuse-slips`, { startsOn: today, endsOn: today })).body.data.slip;
  await doctor.post(`/api/excuse-slips/${revoked.id}/revoke`, { reason: 'Duplicate slip' });
  studentA.revokedCode = revoked.referenceCode;
});
after(stopTestServer);

describe('patient login', () => {
  test('wrong password and unknown identifier get the identical answer', async () => {
    const wrong = await client().post('/api/auth/patient/login', { identifier: studentB.patient.clinicNumber, password: 'nope-nope' });
    const unknown = await client().post('/api/auth/patient/login', { identifier: 'MCU/NOBODY/0000', password: 'nope-nope' });
    for (const res of [wrong, unknown]) {
      assert.equal(res.status, 401);
      assert.deepEqual(res.body, { error: { code: 'INVALID_CREDENTIALS', message: 'Invalid login details.' } });
    }
  });

  test('staff patients have no portal login', async () => {
    const staffPatient = (await receptionist.post('/api/patients', {
      registrationPath: 'new', patientType: 'staff', staffNumber: randomTag('STF-'),
      surname: 'Zstaff', firstName: 'Kemi', sex: 'female', dateOfBirth: '1985-01-01',
    })).body.data.patient;
    const res = await client().post('/api/auth/patient/login', { identifier: staffPatient.clinicNumber, password: 'anything' });
    assert.equal(res.status, 401);
  });

  test('temporary password: logs in, but every portal route is blocked until it is changed', async () => {
    const fresh = await registerStudent();
    const c = client();
    const res = await c.post('/api/auth/patient/login', {
      identifier: fresh.patient.matricNumber.toLowerCase(),
      password: fresh.portalAccount.temporaryPassword,
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.mustChangePassword, true);
    for (const path of ['', '/medications', '/excuse-slips', '/appointments', '/registration-progress']) {
      const r = await c.get(`/api/patient/me${path}`);
      assert.equal(r.status, 403, path);
      assert.equal(r.body.error.code, 'PASSWORD_CHANGE_REQUIRED');
    }
    assert.equal((await c.get('/api/auth/patient/me')).status, 200);
    const weak = await c.post('/api/auth/patient/change-password', {
      currentPassword: fresh.portalAccount.temporaryPassword,
      newPassword: `my-${fresh.patient.matricNumber}`,
    });
    assert.equal(weak.body.error.code, 'WEAK_PASSWORD');
  });

  test('login works with clinic number (even without leading zeros) and with matric number', async () => {
    const a = await patientClient(studentA); // first login + password change, by clinic number
    assert.equal((await a.get('/api/patient/me')).status, 200);

    const cn = studentA.patient.clinicNumber;
    const short = cn.slice(0, cn.lastIndexOf('/') + 1) + String(Number(cn.split('/').pop()));
    for (const identifier of [short.toLowerCase(), studentA.patient.matricNumber]) {
      const res = await client().post('/api/auth/patient/login', { identifier, password: PATIENT_NEW_PASSWORD });
      assert.equal(res.status, 200, identifier);
      assert.equal(res.body.data.mustChangePassword, false);
    }
  });

  test('changing the password ends the patient’s other sessions', async () => {
    const fresh = await registerStudent();
    const phone = client();
    const laptop = client();
    for (const c of [phone, laptop]) {
      await c.post('/api/auth/patient/login', { identifier: fresh.patient.clinicNumber, password: fresh.portalAccount.temporaryPassword });
    }
    await laptop.post('/api/auth/patient/change-password', {
      currentPassword: fresh.portalAccount.temporaryPassword, newPassword: PATIENT_NEW_PASSWORD,
    });
    assert.equal((await phone.get('/api/auth/patient/me')).body.error.code, 'SESSION_ENDED');
    assert.equal((await laptop.get('/api/patient/me')).status, 200);
  });

  test('logout destroys the session', async () => {
    const c = await patientClient(studentB);
    assert.equal((await c.post('/api/auth/patient/logout')).status, 200);
    assert.equal((await c.get('/api/patient/me')).status, 401);
  });
});

describe('what a patient can see', () => {
  test('own medications: drug, dose times and progress, cancelled doses not counted', async () => {
    const a = await patientClient(studentA);
    const { medications } = (await a.get('/api/patient/me/medications')).body.data;
    assert.equal(medications.length, 2);
    const [active, stopped] = medications;
    assert.equal(active.drugName, 'Artemether-Lumefantrine');
    assert.equal(active.instructions, 'After meals');
    assert.deepEqual(active.progress, { given: 1, missed: 0, remaining: 1, total: 2 });
    assert.equal(stopped.status, 'discontinued');
    assert.equal(stopped.progress.total, 0);
  });

  test('own excuse slips: approved fields only, revoked ones hidden', async () => {
    const a = await patientClient(studentA);
    const { slips } = (await a.get('/api/patient/me/excuse-slips')).body.data;
    assert.equal(slips.length, 1);
    assert.deepEqual(Object.keys(slips[0]).sort(), [
      'clinicNumber', 'endsOn', 'hasPhoto', 'issuedAt', 'issuedBy', 'matricNumber', 'patientName',
      'referenceCode', 'startsOn', 'status',
    ]);
    assert.equal(slips[0].status, 'current');
    assert.match(slips[0].issuedBy, /^Dr\. /);
    assert.notEqual(slips[0].referenceCode, studentA.revokedCode);
  });

  test('nothing in any portal response leaks clinical notes or the discontinue reason', async () => {
    const a = await patientClient(studentA);
    for (const path of ['', '/medications', '/excuse-slips', '/appointments', '/registration-progress']) {
      const text = JSON.stringify((await a.get(`/api/patient/me${path}`)).body);
      for (const secret of [DIAGNOSIS_MARKER, FINDINGS_MARKER, REASON_MARKER, 'Antimalarial course', 'Fever']) {
        assert.ok(!text.includes(secret), `${path} leaked "${secret}"`);
      }
    }
  });

  test('registration progress lists the active steps', async () => {
    const a = await patientClient(studentA);
    const res = await a.get('/api/patient/me/registration-progress');
    assert.equal(res.status, 200);
    assert.equal(res.body.data.completed, 0);
    assert.ok(res.body.data.total >= 1);
  });
});

describe('isolation between patients', () => {
  test("student B sees none of student A's records", async () => {
    const b = await patientClient(studentB);
    assert.deepEqual((await b.get('/api/patient/me/medications')).body.data.medications, []);
    assert.deepEqual((await b.get('/api/patient/me/excuse-slips')).body.data.slips, []);
    assert.equal((await b.get('/api/patient/me')).body.data.patient.clinicNumber, studentB.patient.clinicNumber);
  });

  test('ids in the URL or body are ignored: the portal has no route that takes one', async () => {
    const b = await patientClient(studentB);
    for (const path of [
      `/api/patient/me/medications?patientId=${studentA.patient.id}`,
      `/api/patient/me/medications/${studentA.patient.id}`,
      `/api/patient/${studentA.patient.id}/medications`,
    ]) {
      const res = await b.get(path);
      assert.ok(!JSON.stringify(res.body).includes('Artemether'), path);
    }
  });

  test('a patient session is refused on every staff route with 403', async () => {
    const b = await patientClient(studentB);
    for (const path of [`/api/patients/${studentA.patient.id}`, '/api/patients/search?q=Zw', '/api/visits', '/api/prescriptions']) {
      const res = await b.get(path);
      assert.equal(res.status, 403, path);
    }
  });

  test('a patient cannot change medication, doses or slips', async () => {
    const b = await patientClient(studentB);
    const [[dose]] = await pool.query(
      `SELECT d.id FROM medication_doses d JOIN prescriptions pr ON pr.id = d.prescription_id
       JOIN consultations c ON c.id = pr.consultation_id JOIN visits v ON v.id = c.visit_id
       WHERE v.patient_id = ? AND d.status = 'scheduled' LIMIT 1`,
      [studentA.patient.id]
    );
    assert.equal((await b.post(`/api/doses/${dose.id}/given`)).status, 403);
    assert.equal((await b.post('/api/patient/me/medications', { drugName: 'x' })).status, 404);
    assert.equal((await b.put('/api/patient/me/excuse-slips', {})).status, 404);
  });

  test('a staff session cannot use the patient portal', async () => {
    assert.equal((await doctor.get('/api/patient/me/medications')).status, 403);
  });
});
