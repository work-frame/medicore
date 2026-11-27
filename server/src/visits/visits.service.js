// Visits, vitals and consultations: the clinical workflow (docs/database-design.md 5).
//
//   check in (open) -> vitals (nurse) -> consultation (doctor) -> complete (doctor)
//                   \-> cancel (opened in error, or patient left), with a reason
//
// Every change locks the visit row (SELECT ... FOR UPDATE) inside its transaction, so a
// doctor completing a visit and a nurse adding vitals at the same moment cannot
// interleave: one waits for the other, then sees the visit's real status.

import { pool, withTransaction } from '../db/pool.js';
import { AppError } from '../errors.js';
import { writeAudit } from '../audit/audit.js';
import { ActorType, AuditEvent } from '../audit/events.js';
import { CLINICAL_ROLES } from '../middleware/auth.js';
import { clinicDayRangeUtc, toIso } from '../lib/clinicTime.js';
import { toSummary } from '../patients/patients.service.js';
import { prescriptionsForVisit } from '../prescriptions/prescriptions.service.js';
import { slipsForVisit } from '../excuseSlips/excuseSlips.service.js';

const audit = (conn, staff, ip, eventType, entityType, entityId, extra = {}) =>
  writeAudit(conn, { actorType: ActorType.STAFF, actorId: staff.id, eventType, entityType, entityId, ip, ...extra });

function visitView(row) {
  return {
    id: row.id,
    patientId: row.patient_id,
    status: row.status,
    checkedInAt: toIso(row.checked_in_at),
    checkedInBy: row.checked_in_by,
    closedAt: toIso(row.closed_at),
    closedBy: row.closed_by,
    closeReason: row.close_reason,
  };
}

function vitalsView(row) {
  const num = (v) => (v === null ? null : Number(v));
  return {
    id: row.id,
    recordedAt: toIso(row.recorded_at),
    recordedBy: row.recorded_by,
    temperatureC: num(row.temperature_c),
    systolicBp: row.systolic_bp,
    diastolicBp: row.diastolic_bp,
    pulseBpm: row.pulse_bpm,
    weightKg: num(row.weight_kg),
  };
}

function consultationView(row) {
  if (!row) return null;
  return {
    id: row.id,
    doctorId: row.doctor_id,
    presentingComplaint: row.presenting_complaint,
    findings: row.findings,
    diagnosis: row.diagnosis,
    treatmentPlan: row.treatment_plan,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

// Locks the visit for the rest of the transaction. 404 if it does not exist.
async function lockVisit(conn, visitId) {
  const [[visit]] = await conn.query('SELECT * FROM visits WHERE id = ? FOR UPDATE', [visitId]);
  if (!visit) throw new AppError(404, 'NOT_FOUND', 'Visit not found.');
  return visit;
}

function requireOpen(visit) {
  if (visit.status !== 'open') {
    throw new AppError(409, 'VISIT_CLOSED', `This visit is already ${visit.status}. It can no longer be changed here.`);
  }
}

// ------------------------------------------------------------------ check in

export async function openVisit(patientId, staff, ip) {
  const [[patient]] = await pool.query('SELECT id FROM patients WHERE id = ?', [patientId]);
  if (!patient) throw new AppError(404, 'NOT_FOUND', 'Patient not found.');

  try {
    return await withTransaction(async (conn) => {
      const [r] = await conn.query('INSERT INTO visits (patient_id, checked_in_by) VALUES (?, ?)', [patientId, staff.id]);
      await audit(conn, staff, ip, AuditEvent.VISIT_OPENED, 'visit', r.insertId, { newValues: { patient_id: patientId } });
      const [[row]] = await conn.query('SELECT * FROM visits WHERE id = ?', [r.insertId]);
      return visitView(row);
    });
  } catch (err) {
    // uq_visits_open_patient: this patient already has an open visit.
    if (err.code === 'ER_DUP_ENTRY') {
      const [[open]] = await pool.query("SELECT * FROM visits WHERE patient_id = ? AND status = 'open'", [patientId]);
      throw new AppError(409, 'OPEN_VISIT_EXISTS', 'This patient is already checked in.', {
        openVisit: open ? visitView(open) : null,
      });
    }
    throw err;
  }
}

// ------------------------------------------------------------------ queue

// No date: every open visit (the waiting list). With a date: every visit that Lagos day.
// Returns at most LIST_LIMIT visits, plus the true total so a cut-off list is visible.
const LIST_LIMIT = 200;

export async function listVisits({ status, date, patientId }) {
  const where = [];
  const params = [];
  if (patientId) {
    where.push('v.patient_id = ?');
    params.push(patientId);
  }
  if (status) {
    where.push('v.status = ?');
    params.push(status);
  }
  if (date) {
    const [start, end] = clinicDayRangeUtc(date);
    where.push('v.checked_in_at >= ? AND v.checked_in_at < ?');
    params.push(start, end);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM visits v ${whereSql}`, params);
  const [rows] = await pool.query(
    `SELECT v.*, p.id AS p_id, p.clinic_number, p.patient_type, p.matric_number, p.staff_number, p.surname,
            p.first_name, p.other_names, p.sex, p.date_of_birth, p.photo_path, p.digitization_status,
            (SELECT COUNT(*) FROM vital_signs vs WHERE vs.visit_id = v.id) AS vitals_count,
            EXISTS (SELECT 1 FROM consultations c WHERE c.visit_id = v.id) AS has_consultation
     FROM visits v JOIN patients p ON p.id = v.patient_id
     ${whereSql}
     ORDER BY v.checked_in_at, v.id
     LIMIT ${LIST_LIMIT}`,
    params
  );
  const visits = rows.map((r) => ({
    ...visitView(r),
    patient: toSummary({ ...r, id: r.p_id }),
    vitalsCount: Number(r.vitals_count),
    hasConsultation: Boolean(r.has_consultation),
  }));
  return { visits, total: Number(total), truncated: Number(total) > visits.length };
}

// ------------------------------------------------------------------ one visit

// Everyone on staff sees the visit, patient and excuse slips (slips carry no diagnosis).
// Nurses, doctors and pharmacists see prescriptions. Only nurses and doctors see
// vitals and the consultation. Viewing is audited: it is access to a medical record.
export async function getVisit(visitId, staff, ip) {
  const [[visit]] = await pool.query('SELECT * FROM visits WHERE id = ?', [visitId]);
  if (!visit) throw new AppError(404, 'NOT_FOUND', 'Visit not found.');
  const [[patient]] = await pool.query('SELECT * FROM patients WHERE id = ?', [visit.patient_id]);
  const clinical = CLINICAL_ROLES.includes(staff.role);

  const result = { visit: visitView(visit), patient: toSummary(patient) };
  if (clinical) {
    const [vitals] = await pool.query('SELECT * FROM vital_signs WHERE visit_id = ? ORDER BY recorded_at, id', [visitId]);
    const [[consultation]] = await pool.query('SELECT * FROM consultations WHERE visit_id = ?', [visitId]);
    result.vitals = vitals.map(vitalsView);
    result.consultation = consultationView(consultation);
  }
  if (clinical || staff.role === 'pharmacist') {
    result.prescriptions = await prescriptionsForVisit(visitId);
  }
  result.excuseSlips = await slipsForVisit(visitId);
  await audit(null, staff, ip, AuditEvent.VISIT_VIEWED, 'visit', visitId, { newValues: { clinical_details: clinical } });
  return result;
}

// ------------------------------------------------------------------ vitals

export async function recordVitals(visitId, readings, staff, ip) {
  return withTransaction(async (conn) => {
    requireOpen(await lockVisit(conn, visitId));
    const [r] = await conn.query(
      `INSERT INTO vital_signs (visit_id, recorded_by, temperature_c, systolic_bp, diastolic_bp, pulse_bpm, weight_kg)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [visitId, staff.id, readings.temperatureC, readings.systolicBp, readings.diastolicBp, readings.pulseBpm, readings.weightKg]
    );
    await audit(conn, staff, ip, AuditEvent.VITALS_RECORDED, 'vital_signs', r.insertId, {
      newValues: { visit_id: visitId, ...readings },
    });
    const [[row]] = await conn.query('SELECT * FROM vital_signs WHERE id = ?', [r.insertId]);
    return vitalsView(row);
  });
}

// ------------------------------------------------------------------ consultation

// Creates the consultation, or updates it while the visit is still open. Every update
// keeps the previous values in the audit log. After the visit closes, changes need the
// correction workflow (docs/database-design.md 5.5), which is not built yet.
export async function saveConsultation(visitId, fields, staff, ip) {
  return withTransaction(async (conn) => {
    requireOpen(await lockVisit(conn, visitId));
    const [[existing]] = await conn.query('SELECT * FROM consultations WHERE visit_id = ? FOR UPDATE', [visitId]);
    const values = [fields.presentingComplaint, fields.findings, fields.diagnosis, fields.treatmentPlan];

    let id;
    if (!existing) {
      const [r] = await conn.query(
        `INSERT INTO consultations (visit_id, doctor_id, presenting_complaint, findings, diagnosis, treatment_plan)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [visitId, staff.id, ...values]
      );
      id = r.insertId;
      await audit(conn, staff, ip, AuditEvent.CONSULTATION_CREATED, 'consultation', id, { newValues: { visit_id: visitId, ...fields } });
    } else {
      id = existing.id;
      await conn.query(
        `UPDATE consultations SET presenting_complaint = ?, findings = ?, diagnosis = ?, treatment_plan = ? WHERE id = ?`,
        [...values, id]
      );
      const before = consultationView(existing);
      await audit(conn, staff, ip, AuditEvent.CONSULTATION_UPDATED, 'consultation', id, {
        oldValues: {
          presentingComplaint: before.presentingComplaint,
          findings: before.findings,
          diagnosis: before.diagnosis,
          treatmentPlan: before.treatmentPlan,
        },
        newValues: fields,
      });
    }
    const [[row]] = await conn.query('SELECT * FROM consultations WHERE id = ?', [id]);
    return { consultation: consultationView(row), created: !existing };
  });
}

// ------------------------------------------------------------------ close

export async function completeVisit(visitId, staff, ip) {
  return withTransaction(async (conn) => {
    const visit = await lockVisit(conn, visitId);
    requireOpen(visit);
    const [[consultation]] = await conn.query('SELECT id FROM consultations WHERE visit_id = ?', [visitId]);
    if (!consultation) {
      throw new AppError(409, 'CONSULTATION_REQUIRED', 'Record the consultation before completing the visit.');
    }
    await conn.query(
      "UPDATE visits SET status = 'completed', closed_at = UTC_TIMESTAMP(), closed_by = ? WHERE id = ?",
      [staff.id, visitId]
    );
    await audit(conn, staff, ip, AuditEvent.VISIT_COMPLETED, 'visit', visitId);
    const [[row]] = await conn.query('SELECT * FROM visits WHERE id = ?', [visitId]);
    return visitView(row);
  });
}

export async function cancelVisit(visitId, reason, staff, ip) {
  return withTransaction(async (conn) => {
    const visit = await lockVisit(conn, visitId);
    requireOpen(visit);
    const [[consultation]] = await conn.query('SELECT id FROM consultations WHERE visit_id = ?', [visitId]);
    if (consultation) {
      throw new AppError(409, 'CONSULTATION_EXISTS', 'A consultation was recorded. Complete the visit instead of cancelling it.');
    }
    await conn.query(
      "UPDATE visits SET status = 'cancelled', closed_at = UTC_TIMESTAMP(), closed_by = ?, close_reason = ? WHERE id = ?",
      [staff.id, reason, visitId]
    );
    await audit(conn, staff, ip, AuditEvent.VISIT_CANCELLED, 'visit', visitId, { reason });
    const [[row]] = await conn.query('SELECT * FROM visits WHERE id = ?', [visitId]);
    return visitView(row);
  });
}
