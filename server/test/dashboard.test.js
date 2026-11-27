// Integration tests: staff dashboard counts.   npm test
// The dev database holds other data, so each test measures the CHANGE in a count.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { clinicDayRangeUtc, clinicToday } from '../src/lib/clinicTime.js';
import { activeStaffClient, client, pool, randomTag, startTestServer, stopTestServer } from './helpers.js';

let receptionist;
let doctor;
let pharmacist;

before(async () => {
  await startTestServer();
  [receptionist, doctor, pharmacist] = await Promise.all(
    ['receptionist', 'doctor', 'pharmacist'].map((r) => activeStaffClient(r))
  );
});
after(stopTestServer);

const counts = async (c = receptionist) => (await c.get('/api/dashboard')).body.data;

async function newPatient() {
  return (await receptionist.post('/api/patients', {
    registrationPath: 'new',
    patientType: 'student',
    matricNumber: randomTag('MCU/DB/'),
    surname: randomTag('Zd').replace(/[0-9]/g, 'h'),
    firstName: 'Emeka',
    sex: 'male',
    dateOfBirth: '2006-07-07',
  })).body.data.patient;
}

describe('dashboard', () => {
  test('every staff role can read it; patients and strangers cannot', async () => {
    for (const c of [receptionist, doctor, pharmacist]) {
      const res = await c.get('/api/dashboard');
      assert.equal(res.status, 200);
      assert.equal(res.body.data.date, clinicToday());
    }
    assert.equal((await client().get('/api/dashboard')).status, 401);
  });

  test('counts follow the clinical workflow', async () => {
    const before = await counts();
    const patient = await newPatient();
    const visit = (await receptionist.post('/api/visits', { patientId: patient.id })).body.data.visit;

    let now = await counts();
    assert.equal(now.todaysVisits - before.todaysVisits, 1);
    assert.equal(now.openVisits - before.openVisits, 1);
    assert.equal(now.pendingConsultations - before.pendingConsultations, 1);

    await doctor.put(`/api/visits/${visit.id}/consultation`, { presentingComplaint: 'Cough', diagnosis: 'dash-diagnosis-marker' });
    const rx = (await doctor.post(`/api/visits/${visit.id}/prescriptions`, {
      drugName: 'Amoxicillin', dose: '500 mg', frequencyType: 'scheduled', timesPerDay: 3, durationDays: 5,
    })).body.data.prescription;
    // A dose a few minutes from now, typed in Lagos time.
    const soon = new Date(Date.now() + 5 * 60 * 1000 + 3600 * 1000).toISOString().slice(0, 16);
    await pharmacist.post(`/api/prescriptions/${rx.id}/doses`, { times: [soon] });

    now = await counts();
    assert.equal(now.pendingConsultations - before.pendingConsultations, 0, 'consultation recorded');
    assert.equal(now.activeTreatments - before.activeTreatments, 1);
    if (clinicToday(new Date(Date.now() + 5 * 60 * 1000)) === now.date) {
      assert.equal(now.dosesDueToday - before.dosesDueToday, 1);
    }

    await doctor.post(`/api/visits/${visit.id}/complete`);
    now = await counts();
    assert.equal(now.openVisits - before.openVisits, 0);
    assert.equal(now.todaysVisits - before.todaysVisits, 1, 'a completed visit still counts for today');
  });

  test('a visit at 00:30 Lagos counts today; one at 23:30 Lagos the night before does not', async () => {
    const [startUtc] = clinicDayRangeUtc(clinicToday());
    const justAfterMidnight = new Date(startUtc.getTime() + 30 * 60 * 1000); // 00:30 Lagos today
    const justBeforeMidnight = new Date(startUtc.getTime() - 30 * 60 * 1000); // 23:30 Lagos yesterday
    const [[staff]] = await pool.query('SELECT id FROM staff_users LIMIT 1');

    const before = await counts();
    for (const when of [justAfterMidnight, justBeforeMidnight]) {
      const patient = await newPatient();
      await pool.query(
        `INSERT INTO visits (patient_id, checked_in_by, checked_in_at, status, closed_at, closed_by)
         VALUES (?, ?, ?, 'completed', ?, ?)`,
        [patient.id, staff.id, when, when, staff.id]
      );
    }
    const after = await counts();
    assert.equal(after.todaysVisits - before.todaysVisits, 1);
  });

  test('contains only numbers and the date', async () => {
    const data = await counts(doctor);
    const { date, ...numbers } = data;
    assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(Object.values(numbers).every((n) => Number.isInteger(n) && n >= 0));
    assert.ok(!JSON.stringify(data).includes('dash-diagnosis-marker'));
  });
});
