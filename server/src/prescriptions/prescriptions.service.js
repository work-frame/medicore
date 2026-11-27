// Prescriptions and their dose schedule (docs/database-design.md 6.1, 6.2).
//
//   doctor prescribes -> pharmacist schedules doses -> pharmacist marks each dose
//   given or missed -> pharmacist completes the course
//   (doctor may discontinue at any point: remaining doses become cancelled)
//
// Pharmacists see drugs and doses, never diagnoses.

import { pool, withTransaction } from '../db/pool.js';
import { AppError } from '../errors.js';
import { writeAudit } from '../audit/audit.js';
import { ActorType, AuditEvent } from '../audit/events.js';
import { clinicDayRangeUtc, toIso } from '../lib/clinicTime.js';
import { toSummary } from '../patients/patients.service.js';

const audit = (conn, staff, ip, eventType, entityType, entityId, extra = {}) =>
  writeAudit(conn, { actorType: ActorType.STAFF, actorId: staff.id, eventType, entityType, entityId, ip, ...extra });

export function prescriptionView(row) {
  return {
    id: row.id,
    consultationId: row.consultation_id,
    drugName: row.drug_name,
    dose: row.dose,
    frequencyType: row.frequency_type,
    timesPerDay: row.times_per_day,
    durationDays: row.duration_days,
    instructions: row.instructions,
    status: row.status,
    endedAt: toIso(row.ended_at),
    endedBy: row.ended_by,
    endReason: row.end_reason,
    createdAt: toIso(row.created_at),
  };
}

export function doseView(row) {
  return {
    id: row.id,
    prescriptionId: row.prescription_id,
    scheduledAt: toIso(row.scheduled_at),
    status: row.status,
    resolvedAt: toIso(row.resolved_at),
    resolvedBy: row.resolved_by,
  };
}

// "6 of 10 doses": given out of all doses that are not cancelled. Counted from rows.
export function progressOf(doses) {
  const counted = doses.filter((d) => d.status !== 'cancelled');
  return {
    given: counted.filter((d) => d.status === 'given').length,
    missed: counted.filter((d) => d.status === 'missed').length,
    remaining: counted.filter((d) => d.status === 'scheduled').length,
    total: counted.length,
  };
}

async function lockPrescription(conn, id) {
  const [[row]] = await conn.query('SELECT * FROM prescriptions WHERE id = ? FOR UPDATE', [id]);
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Prescription not found.');
  return row;
}

function requireActive(p) {
  if (p.status !== 'active') {
    throw new AppError(409, 'PRESCRIPTION_ENDED', `This prescription is already ${p.status}.`);
  }
}

async function dosesOf(executor, prescriptionId) {
  const [rows] = await executor.query(
    'SELECT * FROM medication_doses WHERE prescription_id = ? ORDER BY scheduled_at, id',
    [prescriptionId]
  );
  return rows.map(doseView);
}

// ------------------------------------------------------------------ prescribe

export async function prescribe(visitId, input, staff, ip) {
  return withTransaction(async (conn) => {
    const [[visit]] = await conn.query('SELECT status FROM visits WHERE id = ? FOR UPDATE', [visitId]);
    if (!visit) throw new AppError(404, 'NOT_FOUND', 'Visit not found.');
    if (visit.status !== 'open') throw new AppError(409, 'VISIT_CLOSED', `This visit is already ${visit.status}.`);
    const [[consultation]] = await conn.query('SELECT id FROM consultations WHERE visit_id = ?', [visitId]);
    if (!consultation) throw new AppError(409, 'CONSULTATION_REQUIRED', 'Record the consultation before prescribing.');

    const [r] = await conn.query(
      `INSERT INTO prescriptions (consultation_id, drug_name, dose, frequency_type, times_per_day, duration_days, instructions)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [consultation.id, input.drugName, input.dose, input.frequencyType, input.timesPerDay, input.durationDays, input.instructions]
    );
    await audit(conn, staff, ip, AuditEvent.PRESCRIPTION_CREATED, 'prescription', r.insertId, {
      newValues: { visit_id: visitId, ...input },
    });
    const [[row]] = await conn.query('SELECT * FROM prescriptions WHERE id = ?', [r.insertId]);
    return prescriptionView(row);
  });
}

// ------------------------------------------------------------------ read

const WITH_PATIENT = `
  SELECT pr.*, p.id AS p_id, p.clinic_number, p.patient_type, p.matric_number, p.staff_number, p.surname,
         p.first_name, p.other_names, p.sex, p.date_of_birth, p.photo_path, p.digitization_status, v.id AS visit_id
  FROM prescriptions pr
  JOIN consultations c ON c.id = pr.consultation_id
  JOIN visits v ON v.id = c.visit_id
  JOIN patients p ON p.id = v.patient_id`;

export async function listPrescriptions(status) {
  const [rows] = await pool.query(`${WITH_PATIENT} WHERE pr.status = ? ORDER BY pr.created_at, pr.id LIMIT 200`, [status]);
  const result = [];
  for (const row of rows) {
    const doses = await dosesOf(pool, row.id);
    result.push({
      ...prescriptionView(row),
      visitId: row.visit_id,
      patient: toSummary({ ...row, id: row.p_id }),
      progress: progressOf(doses),
    });
  }
  return result;
}

export async function getPrescription(id) {
  const [[row]] = await pool.query(`${WITH_PATIENT} WHERE pr.id = ?`, [id]);
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Prescription not found.');
  const doses = await dosesOf(pool, id);
  return {
    prescription: { ...prescriptionView(row), visitId: row.visit_id },
    patient: toSummary({ ...row, id: row.p_id }),
    doses,
    progress: progressOf(doses),
  };
}

// Prescriptions for one visit, used by the visit view.
export async function prescriptionsForVisit(visitId) {
  const [rows] = await pool.query(
    `SELECT pr.* FROM prescriptions pr JOIN consultations c ON c.id = pr.consultation_id
     WHERE c.visit_id = ? ORDER BY pr.id`,
    [visitId]
  );
  const result = [];
  for (const row of rows) {
    const doses = await dosesOf(pool, row.id);
    result.push({ ...prescriptionView(row), doses, progress: progressOf(doses) });
  }
  return result;
}

// ------------------------------------------------------------------ end a course

export async function discontinue(id, reason, staff, ip) {
  return withTransaction(async (conn) => {
    const p = await lockPrescription(conn, id);
    requireActive(p);
    await conn.query(
      `UPDATE prescriptions SET status = 'discontinued', ended_at = UTC_TIMESTAMP(), ended_by = ?, end_reason = ?
       WHERE id = ?`,
      [staff.id, reason, id]
    );
    // The patient is no longer expected to take these: cancelled, never "missed".
    const [cancelled] = await conn.query(
      `UPDATE medication_doses SET status = 'cancelled', resolved_by = ?, resolved_at = UTC_TIMESTAMP()
       WHERE prescription_id = ? AND status = 'scheduled'`,
      [staff.id, id]
    );
    await audit(conn, staff, ip, AuditEvent.PRESCRIPTION_DISCONTINUED, 'prescription', id, {
      reason,
      newValues: { doses_cancelled: cancelled.affectedRows },
    });
    const [[row]] = await conn.query('SELECT * FROM prescriptions WHERE id = ?', [id]);
    return { prescription: prescriptionView(row), dosesCancelled: cancelled.affectedRows };
  });
}

export async function complete(id, staff, ip) {
  return withTransaction(async (conn) => {
    const p = await lockPrescription(conn, id);
    requireActive(p);
    const [[{ open }]] = await conn.query(
      "SELECT COUNT(*) AS open FROM medication_doses WHERE prescription_id = ? AND status = 'scheduled'",
      [id]
    );
    if (open > 0) {
      throw new AppError(409, 'DOSES_OUTSTANDING', `Record the remaining ${open} dose(s) as given or missed first.`);
    }
    await conn.query(
      "UPDATE prescriptions SET status = 'completed', ended_at = UTC_TIMESTAMP(), ended_by = ? WHERE id = ?",
      [staff.id, id]
    );
    await audit(conn, staff, ip, AuditEvent.PRESCRIPTION_COMPLETED, 'prescription', id);
    const [[row]] = await conn.query('SELECT * FROM prescriptions WHERE id = ?', [id]);
    return prescriptionView(row);
  });
}

// ------------------------------------------------------------------ doses

// times: array of Date. Never more doses (not counting cancelled) than the course allows.
export async function scheduleDoses(prescriptionId, times, staff, ip) {
  return withTransaction(async (conn) => {
    const p = await lockPrescription(conn, prescriptionId);
    requireActive(p);
    if (p.frequency_type !== 'scheduled') {
      throw new AppError(409, 'AS_NEEDED_NO_SCHEDULE', 'This drug is taken as needed, so it has no dose schedule.');
    }
    const allowed = p.times_per_day * p.duration_days;
    const [[{ used }]] = await conn.query(
      "SELECT COUNT(*) AS used FROM medication_doses WHERE prescription_id = ? AND status <> 'cancelled'",
      [prescriptionId]
    );
    if (used + times.length > allowed) {
      throw new AppError(
        409,
        'TOO_MANY_DOSES',
        `This course allows ${allowed} doses (${p.times_per_day} a day for ${p.duration_days} days). ${used} already scheduled.`
      );
    }
    try {
      for (const t of times) {
        await conn.query('INSERT INTO medication_doses (prescription_id, scheduled_at, scheduled_by) VALUES (?, ?, ?)', [
          prescriptionId, t, staff.id,
        ]);
      }
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') {
        throw new AppError(409, 'DOSE_TIME_TAKEN', 'A dose is already scheduled at one of these times. Nothing was saved.');
      }
      throw err;
    }
    await audit(conn, staff, ip, AuditEvent.DOSES_SCHEDULED, 'prescription', prescriptionId, {
      newValues: { times: times.map((t) => t.toISOString()) },
    });
    const doses = await dosesOf(conn, prescriptionId);
    return { doses, progress: progressOf(doses) };
  });
}

async function lockDose(conn, doseId) {
  const [[dose]] = await conn.query('SELECT * FROM medication_doses WHERE id = ? FOR UPDATE', [doseId]);
  if (!dose) throw new AppError(404, 'NOT_FOUND', 'Dose not found.');
  if (dose.status !== 'scheduled') {
    throw new AppError(409, 'DOSE_ALREADY_RECORDED', `This dose is already ${dose.status}.`);
  }
  return dose;
}

export async function resolveDose(doseId, outcome, staff, ip) {
  return withTransaction(async (conn) => {
    const dose = await lockDose(conn, doseId);
    // The status condition is a second guard behind the row lock: a stale request can
    // never overwrite a dose that was cancelled or recorded in the meantime.
    const [result] = await conn.query(
      `UPDATE medication_doses SET status = ?, resolved_by = ?, resolved_at = UTC_TIMESTAMP()
       WHERE id = ? AND status = 'scheduled'`,
      [outcome, staff.id, doseId]
    );
    if (result.affectedRows !== 1) throw new AppError(409, 'DOSE_ALREADY_RECORDED', 'This dose was changed by someone else.');
    await audit(conn, staff, ip, outcome === 'given' ? AuditEvent.DOSE_GIVEN : AuditEvent.DOSE_MISSED, 'medication_dose', doseId, {
      newValues: { prescription_id: dose.prescription_id },
    });
    const [[row]] = await conn.query('SELECT * FROM medication_doses WHERE id = ?', [doseId]);
    return doseView(row);
  });
}

export async function rescheduleDose(doseId, newTime, staff, ip) {
  return withTransaction(async (conn) => {
    const dose = await lockDose(conn, doseId);
    try {
      const [result] = await conn.query(
        "UPDATE medication_doses SET scheduled_at = ? WHERE id = ? AND status = 'scheduled'",
        [newTime, doseId]
      );
      if (result.affectedRows !== 1) throw new AppError(409, 'DOSE_ALREADY_RECORDED', 'This dose was changed by someone else.');
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') throw new AppError(409, 'DOSE_TIME_TAKEN', 'Another dose is already at that time.');
      throw err;
    }
    await audit(conn, staff, ip, AuditEvent.DOSE_RESCHEDULED, 'medication_dose', doseId, {
      oldValues: { scheduled_at: toIso(dose.scheduled_at) },
      newValues: { scheduled_at: newTime.toISOString() },
    });
    const [[row]] = await conn.query('SELECT * FROM medication_doses WHERE id = ?', [doseId]);
    return doseView(row);
  });
}

// Pharmacist's list for one Lagos day, with patient and drug. Default: still to be given.
export async function dosesForDay(date, status) {
  const [start, end] = clinicDayRangeUtc(date);
  const [rows] = await pool.query(
    `SELECT d.*, pr.drug_name, pr.dose, pr.instructions,
            p.id AS p_id, p.clinic_number, p.patient_type, p.matric_number, p.staff_number, p.surname,
            p.first_name, p.other_names, p.sex, p.date_of_birth, p.photo_path, p.digitization_status
     FROM medication_doses d
     JOIN prescriptions pr ON pr.id = d.prescription_id
     JOIN consultations c ON c.id = pr.consultation_id
     JOIN visits v ON v.id = c.visit_id
     JOIN patients p ON p.id = v.patient_id
     WHERE d.status = ? AND d.scheduled_at >= ? AND d.scheduled_at < ?
     ORDER BY d.scheduled_at, d.id LIMIT 500`,
    [status, start, end]
  );
  return rows.map((r) => ({
    ...doseView(r),
    drugName: r.drug_name,
    dose: r.dose,
    instructions: r.instructions,
    patient: toSummary({ ...r, id: r.p_id }),
  }));
}
