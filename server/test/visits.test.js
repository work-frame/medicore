// Integration tests for the clinical workflow:   npm test
//   check in -> vitals -> consultation -> complete, and cancel.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { clinicDayRangeUtc, clinicToday } from '../src/lib/clinicTime.js';
import { activeStaffClient, client, pool, randomTag, startTestServer, stopTestServer } from './helpers.js';

let receptionist;
let nurse;
let doctor;
let pharmacist;

before(async () => {
  await startTestServer();
  [receptionist, nurse, doctor, pharmacist] = await Promise.all(
    ['receptionist', 'nurse', 'doctor', 'pharmacist'].map((r) => activeStaffClient(r))
  );
});
after(stopTestServer);

async function newPatient() {
  const res = await receptionist.post('/api/patients', {
    registrationPath: 'new',
    patientType: 'student',
    matricNumber: randomTag('MCU/VIS/'),
    surname: randomTag('Zv').replace(/[0-9]/g, 'k'),
    firstName: 'Ngozi',
    sex: 'female',
    dateOfBirth: '2006-08-20',
  });
  return res.body.data.patient;
}

async function checkIn() {
  const patient = await newPatient();
  const res = await receptionist.post('/api/visits', { patientId: patient.id });
  assert.equal(res.status, 201);
  return { patient, visit: res.body.data.visit };
}

const consultation = {
  presentingComplaint: 'Fever and headache for 2 days',
  findings: 'Temp 38.4, no neck stiffness',
  diagnosis: 'Malaria (suspected)',
  treatmentPlan: 'Rapid test; antimalarial if positive',
};

describe('clinic time', () => {
  test('a Lagos day starts at 23:00 UTC the day before', () => {
    const [start, end] = clinicDayRangeUtc('2026-12-01');
    assert.equal(start.toISOString(), '2026-11-30T23:00:00.000Z');
    assert.equal(end.toISOString(), '2026-12-01T23:00:00.000Z');
  });

  test('00:30 in Lagos is already the next day', () => {
    assert.equal(clinicToday(new Date('2026-11-30T23:30:00Z')), '2026-12-01');
  });
});

describe('check in', () => {
  test('receptionist checks a patient in; a second check-in returns the open visit', async () => {
    const { patient, visit } = await checkIn();
    assert.equal(visit.status, 'open');
    const again = await receptionist.post('/api/visits', { patientId: patient.id });
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'OPEN_VISIT_EXISTS');
    assert.equal(again.body.error.details.openVisit.id, visit.id);
  });

  test('unknown patient gets 404', async () => {
    const res = await receptionist.post('/api/visits', { patientId: 999999999 });
    assert.equal(res.status, 404);
  });

  for (const [role, who] of [['nurse', () => nurse], ['doctor', () => doctor]]) {
    test(`${role} cannot check patients in`, async () => {
      const patient = await newPatient();
      const res = await who().post('/api/visits', { patientId: patient.id });
      assert.equal(res.status, 403);
    });
  }

  test('the open queue lists the visit with its patient', async () => {
    const { visit, patient } = await checkIn();
    const res = await nurse.get(`/api/visits?patientId=${patient.id}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.total, 1);
    assert.equal(res.body.data.truncated, false);
    const row = res.body.data.visits.find((v) => v.id === visit.id);
    assert.ok(row, 'visit is in the queue');
    assert.equal(row.vitalsCount, 0);
    assert.equal(row.hasConsultation, false);
    assert.ok(row.patient.clinicNumber);
  });

  test("today's list includes a visit checked in just now", async () => {
    const { visit, patient } = await checkIn();
    const res = await receptionist.get(`/api/visits?date=today&patientId=${patient.id}`);
    assert.ok(res.body.data.visits.some((v) => v.id === visit.id));
  });
});

describe('vitals', () => {
  test('nurse records a set; a re-measurement adds a second set', async () => {
    const { visit } = await checkIn();
    let res = await nurse.post(`/api/visits/${visit.id}/vitals`, { temperatureC: 38.44, systolicBp: 120, diastolicBp: 80 });
    assert.equal(res.status, 201);
    assert.equal(res.body.data.vitals.temperatureC, 38.4);
    res = await nurse.post(`/api/visits/${visit.id}/vitals`, { temperatureC: 37.9 });
    assert.equal(res.status, 201);
    const view = await doctor.get(`/api/visits/${visit.id}`);
    assert.deepEqual(view.body.data.vitals.map((v) => v.temperatureC), [38.4, 37.9]);
  });

  const bad = [
    ['an empty set', {}],
    ['375 for 37.5', { temperatureC: 375 }],
    ['systolic without diastolic', { systolicBp: 120 }],
    ['BP the wrong way round', { systolicBp: 80, diastolicBp: 120 }],
    ['a fractional pulse', { pulseBpm: 72.5 }],
    ['text instead of a number', { weightKg: 'seventy' }],
  ];
  for (const [label, body] of bad) {
    test(`rejects ${label}`, async () => {
      const { visit } = await checkIn();
      const res = await nurse.post(`/api/visits/${visit.id}/vitals`, body);
      assert.equal(res.status, 400, JSON.stringify(res.body));
    });
  }

  test('receptionist and pharmacist cannot record vitals', async () => {
    const { visit } = await checkIn();
    for (const c of [receptionist, pharmacist]) {
      assert.equal((await c.post(`/api/visits/${visit.id}/vitals`, { temperatureC: 37 })).status, 403);
    }
  });
});

describe('consultation and completion', () => {
  test('doctor writes, edits, then completes; the edit keeps the old values in the audit log', async () => {
    const { visit, patient } = await checkIn();

    let res = await doctor.post(`/api/visits/${visit.id}/complete`);
    assert.equal(res.body.error.code, 'CONSULTATION_REQUIRED');

    res = await doctor.put(`/api/visits/${visit.id}/consultation`, consultation);
    assert.equal(res.status, 201);
    res = await doctor.put(`/api/visits/${visit.id}/consultation`, { ...consultation, diagnosis: 'Malaria (confirmed)' });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.consultation.diagnosis, 'Malaria (confirmed)');

    const [[edit]] = await pool.query(
      "SELECT old_values FROM audit_logs WHERE event_type = 'consultation_updated' AND entity_id = ? ORDER BY id DESC LIMIT 1",
      [res.body.data.consultation.id]
    );
    const old = typeof edit.old_values === 'string' ? JSON.parse(edit.old_values) : edit.old_values;
    assert.equal(old.diagnosis, 'Malaria (suspected)');

    res = await doctor.post(`/api/visits/${visit.id}/complete`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.visit.status, 'completed');

    // Closed: no more ordinary changes.
    res = await doctor.put(`/api/visits/${visit.id}/consultation`, consultation);
    assert.equal(res.body.error.code, 'VISIT_CLOSED');
    res = await nurse.post(`/api/visits/${visit.id}/vitals`, { temperatureC: 37 });
    assert.equal(res.body.error.code, 'VISIT_CLOSED');

    // The patient can be checked in again for a new visit.
    res = await receptionist.post('/api/visits', { patientId: patient.id });
    assert.equal(res.status, 201);
  });

  test('only a doctor may write the consultation or complete the visit', async () => {
    const { visit } = await checkIn();
    for (const c of [nurse, receptionist, pharmacist]) {
      assert.equal((await c.put(`/api/visits/${visit.id}/consultation`, consultation)).status, 403);
      assert.equal((await c.post(`/api/visits/${visit.id}/complete`)).status, 403);
    }
  });

  test('presenting complaint is required', async () => {
    const { visit } = await checkIn();
    const res = await doctor.put(`/api/visits/${visit.id}/consultation`, { presentingComplaint: '   ' });
    assert.equal(res.status, 400);
  });
});

describe('who sees clinical details', () => {
  test('nurse and doctor see vitals and diagnosis; receptionist and pharmacist do not', async () => {
    const { visit } = await checkIn();
    await nurse.post(`/api/visits/${visit.id}/vitals`, { pulseBpm: 70 });
    await doctor.put(`/api/visits/${visit.id}/consultation`, consultation);

    for (const c of [nurse, doctor]) {
      const res = await c.get(`/api/visits/${visit.id}`);
      assert.equal(res.body.data.consultation.diagnosis, consultation.diagnosis);
      assert.equal(res.body.data.vitals.length, 1);
    }
    for (const c of [receptionist, pharmacist]) {
      const res = await c.get(`/api/visits/${visit.id}`);
      assert.equal(res.status, 200);
      assert.ok(!('consultation' in res.body.data));
      assert.ok(!('vitals' in res.body.data));
      assert.ok(!JSON.stringify(res.body).includes('Malaria'));
    }
  });
});

describe('cancel', () => {
  test('needs a reason, records it, and frees the patient for a new visit', async () => {
    const { visit, patient } = await checkIn();
    let res = await receptionist.post(`/api/visits/${visit.id}/cancel`, { reason: ' ' });
    assert.equal(res.status, 400);
    res = await receptionist.post(`/api/visits/${visit.id}/cancel`, { reason: 'Opened in error' });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.visit.status, 'cancelled');
    assert.equal(res.body.data.visit.closeReason, 'Opened in error');
    assert.equal((await receptionist.post('/api/visits', { patientId: patient.id })).status, 201);
  });

  test('a visit with a consultation cannot be cancelled', async () => {
    const { visit } = await checkIn();
    await doctor.put(`/api/visits/${visit.id}/consultation`, consultation);
    const res = await nurse.post(`/api/visits/${visit.id}/cancel`, { reason: 'Patient left' });
    assert.equal(res.body.error.code, 'CONSULTATION_EXISTS');
  });

  test('pharmacist cannot cancel', async () => {
    const { visit } = await checkIn();
    assert.equal((await pharmacist.post(`/api/visits/${visit.id}/cancel`, { reason: 'No reason' })).status, 403);
  });
});

describe('patient record and digitization', () => {
  test('record lists visits; diagnosis only for clinical roles; viewing is audited', async () => {
    const { visit, patient } = await checkIn();
    await doctor.put(`/api/visits/${visit.id}/consultation`, consultation);

    const asDoctor = await doctor.get(`/api/patients/${patient.id}`);
    assert.equal(asDoctor.status, 200);
    assert.equal(asDoctor.body.data.visits[0].diagnosis, consultation.diagnosis);
    assert.deepEqual(asDoctor.body.data.portalAccount, { active: true, mustChangePassword: true });

    const asReceptionist = await receptionist.get(`/api/patients/${patient.id}`);
    assert.ok(!('diagnosis' in asReceptionist.body.data.visits[0]));

    const [[{ views }]] = await pool.query(
      "SELECT COUNT(*) AS views FROM audit_logs WHERE event_type = 'patient_record_viewed' AND entity_id = ?",
      [patient.id]
    );
    assert.equal(views, 2);
  });

  test('nurse sets digitization status; the database records who and when', async () => {
    const patient = await newPatient();
    let res = await receptionist.put(`/api/patients/${patient.id}/digitization`, { status: 'complete' });
    assert.equal(res.status, 403);
    res = await nurse.put(`/api/patients/${patient.id}/digitization`, { status: 'partial' });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.patient.digitizationStatus, 'partial');
    const [[row]] = await pool.query(
      'SELECT digitization_updated_by, digitization_updated_at FROM patients WHERE id = ?',
      [patient.id]
    );
    assert.ok(row.digitization_updated_by && row.digitization_updated_at);
  });

  test('bad ids give 404, not errors', async () => {
    for (const path of ['/api/visits/abc', '/api/visits/0', '/api/patients/-1', '/api/visits/99999999999']) {
      assert.equal((await doctor.get(path)).status, 404, path);
    }
  });

  test('no session, no access', async () => {
    assert.equal((await client().get('/api/visits')).status, 401);
  });
});
