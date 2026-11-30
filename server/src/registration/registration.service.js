// Fresher clinic registration progress (FR-REG-01, FR-REG-02).
// A row in patient_registration_progress means the step is done; no row means pending.
// Ticking is idempotent (a second tick changes nothing). Undoing needs a reason and deletes
// the row; the audit log keeps who ticked it, when, who undid it and why.
// Only students have registration steps.

import { pool, withTransaction } from '../db/pool.js';
import { AppError } from '../errors.js';
import { toIso } from '../lib/clinicTime.js';
import { writeAudit } from '../audit/audit.js';
import { ActorType, AuditEvent } from '../audit/events.js';

async function lockStudent(conn, patientId) {
  const [[patient]] = await conn.query('SELECT id, patient_type FROM patients WHERE id = ? FOR UPDATE', [patientId]);
  if (!patient) throw new AppError(404, 'NOT_FOUND', 'Patient not found.');
  if (patient.patient_type !== 'student') {
    throw new AppError(409, 'NOT_A_STUDENT', 'Clinic registration steps apply to students only.');
  }
}

async function activeStep(conn, stepId) {
  const [[step]] = await conn.query('SELECT id, name FROM registration_steps WHERE id = ? AND is_active = TRUE', [stepId]);
  if (!step) throw new AppError(404, 'STEP_NOT_FOUND', 'Registration step not found.');
  return step;
}

// Active steps in order, each with whether this patient has done it, when, and who ticked it.
export async function getRegistrationProgress(patientId, executor = pool) {
  const [[patient]] = await executor.query('SELECT id, patient_type FROM patients WHERE id = ?', [patientId]);
  if (!patient) throw new AppError(404, 'NOT_FOUND', 'Patient not found.');
  if (patient.patient_type !== 'student') {
    throw new AppError(409, 'NOT_A_STUDENT', 'Clinic registration steps apply to students only.');
  }
  const [rows] = await executor.query(
    `SELECT s.id, s.name, s.description, pr.completed_at, su.first_name, su.surname
     FROM registration_steps s
     LEFT JOIN patient_registration_progress pr ON pr.step_id = s.id AND pr.patient_id = ?
     LEFT JOIN staff_users su ON su.id = pr.completed_by
     WHERE s.is_active = TRUE
     ORDER BY s.sort_order, s.id`,
    [patientId]
  );
  const steps = rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    done: Boolean(r.completed_at),
    completedAt: toIso(r.completed_at),
    completedBy: r.completed_at ? `${r.first_name} ${r.surname}` : null,
  }));
  return { completed: steps.filter((s) => s.done).length, total: steps.length, steps };
}

export async function completeStep(patientId, stepId, staff, ip) {
  return withTransaction(async (conn) => {
    await lockStudent(conn, patientId);
    const step = await activeStep(conn, stepId);
    const [[existing]] = await conn.query(
      'SELECT id FROM patient_registration_progress WHERE patient_id = ? AND step_id = ?',
      [patientId, stepId]
    );
    if (!existing) {
      await conn.query(
        'INSERT INTO patient_registration_progress (patient_id, step_id, completed_by, completed_at) VALUES (?, ?, ?, UTC_TIMESTAMP())',
        [patientId, stepId, staff.id]
      );
      await writeAudit(conn, {
        actorType: ActorType.STAFF,
        actorId: staff.id,
        eventType: AuditEvent.REGISTRATION_STEP_COMPLETED,
        entityType: 'patient',
        entityId: patientId,
        newValues: { step_id: step.id, step: step.name },
        ip,
      });
    }
    return getRegistrationProgress(patientId, conn);
  });
}

export async function undoStep(patientId, stepId, reason, staff, ip) {
  return withTransaction(async (conn) => {
    await lockStudent(conn, patientId);
    const step = await activeStep(conn, stepId);
    const [[row]] = await conn.query(
      'SELECT id, completed_by, completed_at FROM patient_registration_progress WHERE patient_id = ? AND step_id = ?',
      [patientId, stepId]
    );
    if (!row) throw new AppError(409, 'STEP_NOT_DONE', 'This step is not marked as done.');
    await conn.query('DELETE FROM patient_registration_progress WHERE id = ?', [row.id]);
    await writeAudit(conn, {
      actorType: ActorType.STAFF,
      actorId: staff.id,
      eventType: AuditEvent.REGISTRATION_STEP_UNDONE,
      entityType: 'patient',
      entityId: patientId,
      oldValues: { step_id: step.id, step: step.name, completed_by: row.completed_by, completed_at: toIso(row.completed_at) },
      reason,
      ip,
    });
    return getRegistrationProgress(patientId, conn);
  });
}
