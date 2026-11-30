// Fresher clinic registration steps, ticked by staff:   npm test
// Staff tick steps on the patient record; the student sees them in the portal.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { activeStaffClient, client, pool, randomTag, startTestServer, stopTestServer } from './helpers.js';

let receptionist;
let nurse;

before(async () => {
  await startTestServer();
  receptionist = await activeStaffClient('receptionist');
  nurse = await activeStaffClient('nurse');
});
after(stopTestServer);

async function newStudent() {
  const res = await receptionist.post('/api/patients', {
    registrationPath: 'new',
    patientType: 'student',
    surname: randomTag('Zr').replace(/[0-9]/g, 'x'),
    firstName: 'Ngozi',
    sex: 'female',
    dateOfBirth: '2007-02-03',
  });
  assert.equal(res.status, 201);
  return res.body.data;
}

async function firstStepId() {
  const [[row]] = await pool.query('SELECT id FROM registration_steps WHERE is_active = TRUE ORDER BY sort_order, id LIMIT 1');
  return row.id;
}

describe('registration steps', () => {
  test('a new student starts with every step pending', async () => {
    const { patient } = await newStudent();
    const res = await nurse.get(`/api/patients/${patient.id}/registration-progress`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.completed, 0);
    assert.ok(res.body.data.total >= 1);
    assert.ok(res.body.data.steps.every((s) => !s.done && s.completedBy === null));
  });

  test('ticking records who and when; ticking again changes nothing; the student sees it', async () => {
    const { patient, portalAccount } = await newStudent();
    const stepId = await firstStepId();

    let res = await receptionist.post(`/api/patients/${patient.id}/registration-progress/${stepId}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.completed, 1);
    const step = res.body.data.steps.find((s) => s.id === stepId);
    assert.equal(step.done, true);
    assert.ok(step.completedAt);
    assert.ok(step.completedBy);

    res = await nurse.post(`/api/patients/${patient.id}/registration-progress/${stepId}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.completed, 1, 'a second tick does not count twice');
    assert.equal(res.body.data.steps.find((s) => s.id === stepId).completedBy, step.completedBy, 'the first ticker is kept');

    const [[{ n }]] = await pool.query(
      "SELECT COUNT(*) AS n FROM audit_logs WHERE event_type = 'registration_step_completed' AND entity_id = ?",
      [patient.id]
    );
    assert.equal(n, 1, 'only the real tick is audited');

    // The student sees it in the portal.
    const phone = client();
    await phone.post('/api/auth/patient/login', { identifier: patient.clinicNumber, password: portalAccount.temporaryPassword });
    await phone.post('/api/auth/patient/change-password', { currentPassword: portalAccount.temporaryPassword, newPassword: 'Ngozi-Portal-1' });
    res = await phone.get('/api/patient/me/registration-progress');
    assert.equal(res.status, 200);
    assert.equal(res.body.data.completed, 1);
    assert.equal(JSON.stringify(res.body.data).includes('completedBy'), false, 'the portal does not name staff');
  });

  test('undo needs a reason, removes the tick and is audited with the reason', async () => {
    const { patient } = await newStudent();
    const stepId = await firstStepId();
    await receptionist.post(`/api/patients/${patient.id}/registration-progress/${stepId}`);

    let res = await receptionist.post(`/api/patients/${patient.id}/registration-progress/${stepId}/undo`, { reason: '' });
    assert.equal(res.status, 400);

    res = await receptionist.post(`/api/patients/${patient.id}/registration-progress/${stepId}/undo`, { reason: 'Ticked the wrong student' });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.completed, 0);

    const [[audit]] = await pool.query(
      "SELECT reason, old_values FROM audit_logs WHERE event_type = 'registration_step_undone' AND entity_id = ? ORDER BY id DESC LIMIT 1",
      [patient.id]
    );
    assert.equal(audit.reason, 'Ticked the wrong student');
    assert.ok(JSON.stringify(audit.old_values).includes('completed_by'));

    res = await receptionist.post(`/api/patients/${patient.id}/registration-progress/${stepId}/undo`, { reason: 'Again' });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'STEP_NOT_DONE');
  });

  test('pharmacists can view but not tick; no session gets 401', async () => {
    const { patient } = await newStudent();
    const stepId = await firstStepId();
    const pharmacist = await activeStaffClient('pharmacist');
    assert.equal((await pharmacist.get(`/api/patients/${patient.id}/registration-progress`)).status, 200);
    const res = await pharmacist.post(`/api/patients/${patient.id}/registration-progress/${stepId}`);
    assert.equal(res.status, 403);
    assert.equal((await client().get(`/api/patients/${patient.id}/registration-progress`)).status, 401);
  });

  test('staff patients have no steps; unknown patient or step gives 404', async () => {
    const res = await receptionist.post('/api/patients', {
      registrationPath: 'new',
      patientType: 'staff',
      staffNumber: randomTag('STF'),
      surname: 'Okon',
      firstName: 'Efe',
      sex: 'male',
      dateOfBirth: '1980-06-01',
    });
    const staffPatient = res.body.data.patient;
    const stepId = await firstStepId();
    let r = await receptionist.post(`/api/patients/${staffPatient.id}/registration-progress/${stepId}`);
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, 'NOT_A_STUDENT');

    const { patient } = await newStudent();
    r = await receptionist.post(`/api/patients/${patient.id}/registration-progress/999999`);
    assert.equal(r.status, 404);
    assert.equal(r.body.error.code, 'STEP_NOT_FOUND');
    r = await receptionist.get('/api/patients/999999/registration-progress');
    assert.equal(r.status, 404);
  });

  test('search results show each student\'s registration progress; staff patients show none', async () => {
    const { patient } = await newStudent();
    const stepId = await firstStepId();
    await receptionist.post(`/api/patients/${patient.id}/registration-progress/${stepId}`);
    const [[{ steps }]] = await pool.query('SELECT COUNT(*) AS steps FROM registration_steps WHERE is_active = TRUE');

    const res = await nurse.get(`/api/patients/search?q=${encodeURIComponent(patient.clinicNumber)}`);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.results[0].registration, { completed: 1, total: Number(steps) });

    const staffRes = await receptionist.post('/api/patients', {
      registrationPath: 'new',
      patientType: 'staff',
      staffNumber: randomTag('STF'),
      surname: 'Okon',
      firstName: 'Efe',
      sex: 'male',
      dateOfBirth: '1980-06-01',
    });
    const found = await nurse.get(`/api/patients/search?q=${encodeURIComponent(staffRes.body.data.patient.clinicNumber)}`);
    assert.equal(found.body.data.results[0].registration, null);
  });
});
