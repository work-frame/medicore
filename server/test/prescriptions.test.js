// Integration tests: prescriptions, dose schedule and excuse slips.   npm test

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { clinicToday } from '../src/lib/clinicTime.js';
import { activeStaffClient, pool, randomTag, startTestServer, stopTestServer } from './helpers.js';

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

// A checked-in patient whose doctor has written a consultation.
async function seenPatient({ withConsultation = true } = {}) {
  const patient = (
    await receptionist.post('/api/patients', {
      registrationPath: 'new',
      patientType: 'student',
      matricNumber: randomTag('MCU/RX/'),
      surname: randomTag('Zp').replace(/[0-9]/g, 'm'),
      firstName: 'Ifeanyi',
      sex: 'male',
      dateOfBirth: '2005-10-02',
    })
  ).body.data.patient;
  const visit = (await receptionist.post('/api/visits', { patientId: patient.id })).body.data.visit;
  if (withConsultation) {
    await doctor.put(`/api/visits/${visit.id}/consultation`, {
      presentingComplaint: 'Fever',
      diagnosis: 'Malaria (secret-diagnosis-marker)',
    });
  }
  return { patient, visit };
}

const scheduledDrug = { drugName: 'Artemether-Lumefantrine', dose: '80/480 mg', frequencyType: 'scheduled', timesPerDay: 2, durationDays: 3 };

// Lagos-local "YYYY-MM-DDTHH:mm" for an instant: what a pharmacist would type.
function lagosLocal(date) {
  return new Date(date.getTime() + 3600 * 1000).toISOString().slice(0, 16);
}

function futureTimes(count, startHoursFromNow = 2) {
  const base = Date.now() + startHoursFromNow * 3600 * 1000;
  return Array.from({ length: count }, (_, i) => lagosLocal(new Date(base + i * 12 * 3600 * 1000)));
}

async function prescribed(drug = scheduledDrug) {
  const { visit, patient } = await seenPatient();
  const res = await doctor.post(`/api/visits/${visit.id}/prescriptions`, drug);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { visit, patient, prescription: res.body.data.prescription };
}

describe('prescribing', () => {
  test('doctor prescribes; nurse, pharmacist and receptionist cannot', async () => {
    const { visit } = await seenPatient();
    for (const c of [nurse, pharmacist, receptionist]) {
      assert.equal((await c.post(`/api/visits/${visit.id}/prescriptions`, scheduledDrug)).status, 403);
    }
    const res = await doctor.post(`/api/visits/${visit.id}/prescriptions`, scheduledDrug);
    assert.equal(res.status, 201);
    assert.equal(res.body.data.prescription.status, 'active');
  });

  test('refused on a completed visit', async () => {
    const { visit } = await seenPatient();
    await doctor.post(`/api/visits/${visit.id}/complete`);
    const res = await doctor.post(`/api/visits/${visit.id}/prescriptions`, scheduledDrug);
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'VISIT_CLOSED');
  });

  test('needs a consultation first', async () => {
    const { visit } = await seenPatient({ withConsultation: false });
    const res = await doctor.post(`/api/visits/${visit.id}/prescriptions`, scheduledDrug);
    assert.equal(res.body.error.code, 'CONSULTATION_REQUIRED');
  });

  test('frequency rules are enforced', async () => {
    const { visit } = await seenPatient();
    for (const body of [
      { ...scheduledDrug, timesPerDay: null },
      { ...scheduledDrug, frequencyType: 'as_needed' },
      { ...scheduledDrug, durationDays: 91 },
      { ...scheduledDrug, timesPerDay: 7 },
    ]) {
      assert.equal((await doctor.post(`/api/visits/${visit.id}/prescriptions`, body)).status, 400, JSON.stringify(body));
    }
    const asNeeded = { drugName: 'Paracetamol', dose: '500 mg', frequencyType: 'as_needed', durationDays: 3 };
    assert.equal((await doctor.post(`/api/visits/${visit.id}/prescriptions`, asNeeded)).status, 201);
  });
});

describe('dose schedule', () => {
  test('Lagos time typed by the pharmacist is stored as UTC', async () => {
    const { prescription } = await prescribed();
    const typed = futureTimes(1)[0];
    const res = await pharmacist.post(`/api/prescriptions/${prescription.id}/doses`, { times: [typed] });
    assert.equal(res.status, 201);
    const expectedUtc = new Date(`${typed}:00+01:00`).toISOString();
    assert.equal(res.body.data.doses[0].scheduledAt, expectedUtc);
  });

  test('cannot schedule more doses than the course allows (2 a day x 3 days = 6)', async () => {
    const { prescription } = await prescribed();
    const times = futureTimes(7);
    let res = await pharmacist.post(`/api/prescriptions/${prescription.id}/doses`, { times: times.slice(0, 6) });
    assert.equal(res.status, 201);
    res = await pharmacist.post(`/api/prescriptions/${prescription.id}/doses`, { times: [times[6]] });
    assert.equal(res.body.error.code, 'TOO_MANY_DOSES');
  });

  test('two simultaneous requests cannot together exceed the limit', async () => {
    const { prescription } = await prescribed(); // allows 6
    const times = futureTimes(8);
    // 4 + 4 = 8 > 6. Sent at the same moment: the prescription lock makes the second wait,
    // then it sees the first one's 4 doses and is refused.
    const [a, b] = await Promise.all([
      pharmacist.post(`/api/prescriptions/${prescription.id}/doses`, { times: times.slice(0, 4) }),
      pharmacist.post(`/api/prescriptions/${prescription.id}/doses`, { times: times.slice(4) }),
    ]);
    assert.deepEqual([a.status, b.status].sort(), [201, 409]);
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM medication_doses WHERE prescription_id = ?', [prescription.id]);
    assert.equal(n, 4);
  });

  test('the database holds 07:00 UTC for 08:00 typed in Lagos', async () => {
    const { prescription } = await prescribed();
    const typed = `${futureTimes(1, 48)[0].slice(0, 10)}T08:00`;
    await pharmacist.post(`/api/prescriptions/${prescription.id}/doses`, { times: [typed] });
    // Read the raw column as text, so no driver timezone conversion is involved.
    const [[row]] = await pool.query(
      "SELECT DATE_FORMAT(scheduled_at, '%Y-%m-%d %H:%i') AS raw FROM medication_doses WHERE prescription_id = ?",
      [prescription.id]
    );
    assert.equal(row.raw, `${typed.slice(0, 10)} 07:00`);
  });

  test('duplicate times are refused and nothing is half-saved', async () => {
    const { prescription } = await prescribed();
    const [t1, t2] = futureTimes(2);
    assert.equal((await pharmacist.post(`/api/prescriptions/${prescription.id}/doses`, { times: [t1, t1] })).status, 400);
    await pharmacist.post(`/api/prescriptions/${prescription.id}/doses`, { times: [t1] });
    const res = await pharmacist.post(`/api/prescriptions/${prescription.id}/doses`, { times: [t2, t1] });
    assert.equal(res.body.error.code, 'DOSE_TIME_TAKEN');
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM medication_doses WHERE prescription_id = ?', [prescription.id]);
    assert.equal(n, 1, 't2 must have been rolled back with the failed request');
  });

  test('as-needed drugs have no schedule; only pharmacists schedule', async () => {
    const { prescription } = await prescribed({ drugName: 'Paracetamol', dose: '500 mg', frequencyType: 'as_needed', durationDays: 3 });
    let res = await pharmacist.post(`/api/prescriptions/${prescription.id}/doses`, { times: futureTimes(1) });
    assert.equal(res.body.error.code, 'AS_NEEDED_NO_SCHEDULE');
    const other = await prescribed();
    res = await doctor.post(`/api/prescriptions/${other.prescription.id}/doses`, { times: futureTimes(1) });
    assert.equal(res.status, 403);
  });

  test('00:30 in Lagos is stored as 23:30 UTC on the previous day', async () => {
    const { prescription } = await prescribed();
    const day = futureTimes(1, 72)[0].slice(0, 10);
    await pharmacist.post(`/api/prescriptions/${prescription.id}/doses`, { times: [`${day}T00:30`] });
    const [[row]] = await pool.query(
      "SELECT DATE_FORMAT(scheduled_at, '%Y-%m-%d %H:%i') AS raw FROM medication_doses WHERE prescription_id = ?",
      [prescription.id]
    );
    const previousDay = new Date(Date.parse(`${day}T00:00:00Z`) - 864e5).toISOString().slice(0, 10);
    assert.equal(row.raw, `${previousDay} 23:30`);
  });

  test('bad, zoned or far-off times are refused', async () => {
    const { prescription } = await prescribed();
    const soon = futureTimes(1)[0];
    for (const t of [
      'tomorrow 8am', '2026-12-01T25:00', '2026-02-30T08:00', `${soon}Z`, `${soon}+01:00`, `${soon}:00`,
      lagosLocal(new Date(Date.now() + 200 * 864e5)),
    ]) {
      assert.equal((await pharmacist.post(`/api/prescriptions/${prescription.id}/doses`, { times: [t] })).status, 400, t);
    }
  });

  test('give, miss, reschedule; a recorded dose cannot change', async () => {
    const { prescription } = await prescribed();
    const { doses } = (await pharmacist.post(`/api/prescriptions/${prescription.id}/doses`, { times: futureTimes(3) })).body.data;

    assert.equal((await pharmacist.post(`/api/doses/${doses[0].id}/given`)).body.data.dose.status, 'given');
    assert.equal((await pharmacist.post(`/api/doses/${doses[1].id}/missed`)).body.data.dose.status, 'missed');
    assert.equal((await pharmacist.post(`/api/doses/${doses[0].id}/missed`)).body.error.code, 'DOSE_ALREADY_RECORDED');

    const moved = futureTimes(1, 100)[0];
    const res = await pharmacist.put(`/api/doses/${doses[2].id}`, { scheduledAt: moved });
    assert.equal(res.status, 200);
    assert.equal((await pharmacist.put(`/api/doses/${doses[0].id}`, { scheduledAt: moved })).body.error.code, 'DOSE_ALREADY_RECORDED');
    assert.equal((await nurse.post(`/api/doses/${doses[2].id}/given`)).status, 403);
  });

  test("today's dose list shows patient and drug", async () => {
    const { prescription } = await prescribed();
    const when = new Date(Date.now() + 5 * 60 * 1000);
    await pharmacist.post(`/api/prescriptions/${prescription.id}/doses`, { times: [lagosLocal(when)] });
    const day = clinicToday(when);
    const res = await pharmacist.get(`/api/doses?date=${day}`);
    const row = res.body.data.doses.find((d) => d.prescriptionId === prescription.id);
    assert.ok(row, 'dose is listed');
    assert.equal(row.drugName, scheduledDrug.drugName);
    assert.ok(row.patient.clinicNumber);
  });
});

describe('ending a course', () => {
  test('complete only after every dose is recorded', async () => {
    const { prescription } = await prescribed();
    const { doses } = (await pharmacist.post(`/api/prescriptions/${prescription.id}/doses`, { times: futureTimes(2) })).body.data;
    let res = await pharmacist.post(`/api/prescriptions/${prescription.id}/complete`);
    assert.equal(res.body.error.code, 'DOSES_OUTSTANDING');
    await pharmacist.post(`/api/doses/${doses[0].id}/given`);
    await pharmacist.post(`/api/doses/${doses[1].id}/given`);
    assert.equal((await doctor.post(`/api/prescriptions/${prescription.id}/complete`)).status, 403);
    res = await pharmacist.post(`/api/prescriptions/${prescription.id}/complete`);
    assert.equal(res.body.data.prescription.status, 'completed');
    assert.equal((await pharmacist.post(`/api/prescriptions/${prescription.id}/complete`)).body.error.code, 'PRESCRIPTION_ENDED');
  });

  test('discontinuing cancels remaining doses, which never count as missed', async () => {
    const { prescription } = await prescribed();
    const { doses } = (await pharmacist.post(`/api/prescriptions/${prescription.id}/doses`, { times: futureTimes(4) })).body.data;
    await pharmacist.post(`/api/doses/${doses[0].id}/given`);

    assert.equal((await doctor.post(`/api/prescriptions/${prescription.id}/discontinue`, { reason: '' })).status, 400);
    assert.equal((await pharmacist.post(`/api/prescriptions/${prescription.id}/discontinue`, { reason: 'Side effects' })).status, 403);
    const res = await doctor.post(`/api/prescriptions/${prescription.id}/discontinue`, { reason: 'Rash, switching drug' });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.dosesCancelled, 3);

    const view = (await pharmacist.get(`/api/prescriptions/${prescription.id}`)).body.data;
    assert.equal(view.prescription.status, 'discontinued');
    assert.deepEqual(view.progress, { given: 1, missed: 0, remaining: 0, total: 1 });
    assert.equal((await pharmacist.post(`/api/prescriptions/${prescription.id}/doses`, { times: futureTimes(1, 300) })).body.error.code, 'PRESCRIPTION_ENDED');
  });
});

describe('what the pharmacist sees', () => {
  test('queue and visit show drugs and progress, never the diagnosis', async () => {
    const { visit, prescription } = await prescribed();
    const queue = await pharmacist.get('/api/prescriptions?status=active');
    const row = queue.body.data.prescriptions.find((p) => p.id === prescription.id);
    assert.ok(row);
    assert.deepEqual(row.progress, { given: 0, missed: 0, remaining: 0, total: 0 });

    const visitView = await pharmacist.get(`/api/visits/${visit.id}`);
    assert.equal(visitView.body.data.prescriptions.length, 1);
    for (const body of [queue.body, visitView.body]) {
      assert.ok(!JSON.stringify(body).includes('secret-diagnosis-marker'));
    }
    assert.equal((await receptionist.get('/api/prescriptions')).status, 403);
  });
});

describe('excuse slips', () => {
  const today = () => clinicToday();
  const plusDays = (n) => new Date(Date.parse(`${today()}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

  test('doctor issues a slip with a readable reference code; nobody else can', async () => {
    const { visit } = await seenPatient();
    const body = { startsOn: today(), endsOn: plusDays(4) };
    for (const c of [nurse, receptionist, pharmacist]) {
      assert.equal((await c.post(`/api/visits/${visit.id}/excuse-slips`, body)).status, 403);
    }
    const res = await doctor.post(`/api/visits/${visit.id}/excuse-slips`, body);
    assert.equal(res.status, 201);
    assert.match(res.body.data.slip.referenceCode, /^EX-[A-HJKMNP-Z2-9]{6}$/);
    assert.equal(res.body.data.slip.endsOn, plusDays(4));
  });

  test('needs a consultation, valid dates, and a visit that was not cancelled', async () => {
    const noConsult = await seenPatient({ withConsultation: false });
    let res = await doctor.post(`/api/visits/${noConsult.visit.id}/excuse-slips`, { startsOn: today(), endsOn: today() });
    assert.equal(res.body.error.code, 'CONSULTATION_REQUIRED');

    const { visit } = await seenPatient();
    res = await doctor.post(`/api/visits/${visit.id}/excuse-slips`, { startsOn: plusDays(3), endsOn: today() });
    assert.equal(res.status, 400);
    res = await doctor.post(`/api/visits/${visit.id}/excuse-slips`, { startsOn: '2026-02-30', endsOn: '2026-03-02' });
    assert.equal(res.status, 400);

    const cancelled = await seenPatient({ withConsultation: false });
    await receptionist.post(`/api/visits/${cancelled.visit.id}/cancel`, { reason: 'Patient left' });
    res = await doctor.post(`/api/visits/${cancelled.visit.id}/excuse-slips`, { startsOn: today(), endsOn: today() });
    assert.equal(res.body.error.code, 'VISIT_CANCELLED');
  });

  test('can be issued after the visit is completed', async () => {
    const { visit } = await seenPatient();
    await doctor.post(`/api/visits/${visit.id}/complete`);
    const res = await doctor.post(`/api/visits/${visit.id}/excuse-slips`, { startsOn: today(), endsOn: plusDays(1) });
    assert.equal(res.status, 201);
  });

  test('end early only moves the date earlier; revoke needs a reason and is final', async () => {
    const { visit } = await seenPatient();
    const slip = (await doctor.post(`/api/visits/${visit.id}/excuse-slips`, { startsOn: today(), endsOn: plusDays(5) })).body.data.slip;

    let moved = await doctor.post(`/api/excuse-slips/${slip.id}/end-early`, { endsOn: plusDays(6) });
    assert.equal(moved.status, 409);
    assert.equal(moved.body.error.code, 'NOT_EARLIER');
    assert.equal((await doctor.post(`/api/excuse-slips/${slip.id}/end-early`, { endsOn: plusDays(-1) })).body.error.code, 'BEFORE_START');
    let res = await doctor.post(`/api/excuse-slips/${slip.id}/end-early`, { endsOn: plusDays(2) });
    assert.equal(res.body.data.slip.endsOn, plusDays(2));

    assert.equal((await doctor.post(`/api/excuse-slips/${slip.id}/revoke`, { reason: '  ' })).status, 400);
    res = await doctor.post(`/api/excuse-slips/${slip.id}/revoke`, { reason: 'Issued to the wrong patient' });
    assert.equal(res.body.data.slip.revoked, true);
    assert.equal((await doctor.post(`/api/excuse-slips/${slip.id}/end-early`, { endsOn: plusDays(1) })).body.error.code, 'SLIP_REVOKED');
  });

  test('receptionist sees the slip on the visit, but no diagnosis', async () => {
    const { visit } = await seenPatient();
    await doctor.post(`/api/visits/${visit.id}/excuse-slips`, { startsOn: today(), endsOn: plusDays(2) });
    const res = await receptionist.get(`/api/visits/${visit.id}`);
    assert.equal(res.body.data.excuseSlips.length, 1);
    assert.ok(!JSON.stringify(res.body).includes('secret-diagnosis-marker'));
    assert.ok(!('prescriptions' in res.body.data));
  });
});
