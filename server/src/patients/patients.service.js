// Patient registration and search: the database logic behind /api/patients.
// Routes handle HTTP; this file handles rules and SQL, so tests and future
// features (bulk import, v2) can reuse it.

import { pool, withTransaction } from '../db/pool.js';
import { AppError } from '../errors.js';
import { generateTemporaryPassword, hashPassword, TEMP_PASSWORD_TTL_HOURS } from '../lib/passwords.js';
import { writeAudit } from '../audit/audit.js';
import { ActorType, AuditEvent } from '../audit/events.js';
import { issueClinicNumber } from './clinicNumber.js';

// Fields shown when identifying a patient. Never phone, clinical data or account data.
const SUMMARY_COLUMNS = `
  id, clinic_number, patient_type, matric_number, staff_number, surname, first_name,
  other_names, sex, date_of_birth, photo_path, digitization_status`;

export function toSummary(row) {
  return {
    id: row.id,
    clinicNumber: row.clinic_number,
    patientType: row.patient_type,
    matricNumber: row.matric_number,
    staffNumber: row.staff_number,
    surname: row.surname,
    firstName: row.first_name,
    otherNames: row.other_names,
    sex: row.sex,
    dateOfBirth: row.date_of_birth instanceof Date ? row.date_of_birth.toISOString().slice(0, 10) : row.date_of_birth,
    hasPhoto: Boolean(row.photo_path),
    digitizationStatus: row.digitization_status,
  };
}

async function findOne(executor, column, value) {
  const [[row]] = await executor.query(`SELECT ${SUMMARY_COLUMNS} FROM patients WHERE ${column} = ?`, [value]);
  return row ?? null;
}

// The identifier checks run before anything is written, so a duplicate returns the
// existing patient instead of an error deep inside the transaction.
const IDENTIFIER_CHECKS = [
  { field: 'clinicNumber', column: 'clinic_number', code: 'CLINIC_NUMBER_EXISTS', label: 'clinic number' },
  { field: 'matricNumber', column: 'matric_number', code: 'MATRIC_NUMBER_EXISTS', label: 'matric number' },
  { field: 'staffNumber', column: 'staff_number', code: 'STAFF_NUMBER_EXISTS', label: 'staff number' },
];

function duplicateError(check, existing) {
  return new AppError(
    409,
    check.code,
    `A patient with this ${check.label} is already registered. Open their record instead of registering again.`,
    { existingPatient: toSummary(existing) }
  );
}

// Registers one patient. Everything below happens in ONE transaction:
//   clinic number (generated or from the card), patient row, portal account for
//   students, and the audit rows. Any failure rolls all of it back.
// A duplicate identifier creates nothing and writes no audit row.
export async function registerPatient(input, staff, ip) {
  for (const check of IDENTIFIER_CHECKS) {
    const value = input[check.field];
    if (!value) continue;
    const existing = await findOne(pool, check.column, value);
    if (existing) throw duplicateError(check, existing);
  }

  // Students get a portal account. Hash outside the transaction: Argon2 is slow on
  // purpose, and the clinic-number row lock must be held for milliseconds, not 100 ms.
  const createAccount = input.patientType === 'student';
  const temporaryPassword = createAccount ? generateTemporaryPassword() : null;
  const passwordHash = createAccount ? await hashPassword(temporaryPassword) : null;

  try {
    return await withTransaction(async (conn) => {
      const clinicNumber =
        input.registrationPath === 'existing_card' ? input.clinicNumber : await issueClinicNumber(conn);

      const [patientResult] = await conn.query(
        `INSERT INTO patients (patient_type, clinic_number, matric_number, staff_number, surname, first_name,
                               other_names, sex, date_of_birth, phone, registered_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          input.patientType, clinicNumber, input.matricNumber, input.staffNumber, input.surname,
          input.firstName, input.otherNames, input.sex, input.dateOfBirth, input.phone, staff.id,
        ]
      );
      const patientId = patientResult.insertId;

      await writeAudit(conn, {
        actorType: ActorType.STAFF,
        actorId: staff.id,
        eventType: AuditEvent.PATIENT_CREATED,
        entityType: 'patient',
        entityId: patientId,
        newValues: { ...input, clinicNumber },
        ip,
      });

      let portalAccount = null;
      if (createAccount) {
        const [accountResult] = await conn.query(
          `INSERT INTO patient_accounts (patient_id, password_hash, must_change_password,
                                         temporary_password_expires_at, created_by)
           VALUES (?, ?, TRUE, UTC_TIMESTAMP() + INTERVAL ? HOUR, ?)`,
          [patientId, passwordHash, TEMP_PASSWORD_TTL_HOURS, staff.id]
        );
        const [[{ expiresAt }]] = await conn.query(
          'SELECT temporary_password_expires_at AS expiresAt FROM patient_accounts WHERE id = ?',
          [accountResult.insertId]
        );
        await writeAudit(conn, {
          actorType: ActorType.STAFF,
          actorId: staff.id,
          eventType: AuditEvent.PATIENT_ACCOUNT_CREATED,
          entityType: 'patient_account',
          entityId: accountResult.insertId,
          newValues: { patient_id: patientId },
          ip,
        });
        portalAccount = {
          loginWith: [clinicNumber, input.matricNumber].filter(Boolean),
          temporaryPassword,
          expiresAt: expiresAt.toISOString(),
        };
      }

      const created = await findOne(conn, 'id', patientId);
      return { patient: toSummary(created), portalAccount };
    });
  } catch (err) {
    // Another receptionist saved the same identifier between our check and our insert.
    // The unique index caught it and the transaction rolled back; report it the same way.
    if (err.code === 'ER_DUP_ENTRY') {
      for (const check of IDENTIFIER_CHECKS) {
        const value = input[check.field];
        const existing = value ? await findOne(pool, check.column, value) : null;
        if (existing) throw duplicateError(check, existing);
      }
    }
    throw err;
  }
}

// ------------------------------------------------------------------ search

// "MCU/2026/2027/12" also finds "MCU/2026/2027/0012": the last part is padded to 4 digits.
export function clinicNumberVariants(q) {
  const compact = q.replace(/\s+/g, '').toUpperCase();
  const variants = new Set([compact]);
  const match = /^(.*\/)(\d{1,3})$/.exec(compact);
  if (match) variants.add(match[1] + match[2].padStart(4, '0'));
  return [...variants];
}

// Typed text is matched literally: % and _ are not wildcards for the user.
function escapeLike(text) {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export async function searchPatients(q, page, pageSize, staff, ip) {
  const offset = (page - 1) * pageSize;
  let matchType = 'identifier';
  let rows;
  let total;

  // 1. Exact identifier: clinic number, matric number or staff number.
  const ids = clinicNumberVariants(q);
  const [exact] = await pool.query(
    `SELECT ${SUMMARY_COLUMNS} FROM patients
     WHERE clinic_number IN (?) OR matric_number IN (?) OR staff_number IN (?)
     ORDER BY surname, first_name, id`,
    [ids, ids, ids]
  );

  if (exact.length > 0) {
    rows = exact.slice(offset, offset + pageSize);
    total = exact.length;
  } else {
    // 2. Name: one word matches surname or first name; two words match in either order.
    matchType = 'name';
    const words = q.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => `${escapeLike(w)}%`);
    let where;
    let params;
    if (words.length === 1) {
      where = 'surname LIKE ? OR first_name LIKE ?';
      params = [words[0], words[0]];
    } else {
      where = '(surname LIKE ? AND first_name LIKE ?) OR (surname LIKE ? AND first_name LIKE ?)';
      params = [words[0], words[1], words[1], words[0]];
    }
    const [[{ count }]] = await pool.query(`SELECT COUNT(*) AS count FROM patients WHERE ${where}`, params);
    total = count;
    [rows] = await pool.query(
      `SELECT ${SUMMARY_COLUMNS} FROM patients WHERE ${where}
       ORDER BY surname, first_name, id LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    );
  }

  // Clinic registration progress for the students on this page only (at most pageSize rows),
  // so staff can tell at a glance who has finished. Staff patients have no steps: null.
  const registration = new Map();
  const studentIds = rows.filter((r) => r.patient_type === 'student').map((r) => r.id);
  if (studentIds.length > 0) {
    const [[{ steps }]] = await pool.query('SELECT COUNT(*) AS steps FROM registration_steps WHERE is_active = TRUE');
    const [done] = await pool.query(
      `SELECT pr.patient_id, COUNT(*) AS completed
       FROM patient_registration_progress pr
       JOIN registration_steps s ON s.id = pr.step_id AND s.is_active = TRUE
       WHERE pr.patient_id IN (?)
       GROUP BY pr.patient_id`,
      [studentIds]
    );
    const byPatient = new Map(done.map((d) => [d.patient_id, Number(d.completed)]));
    for (const id of studentIds) registration.set(id, { completed: byPatient.get(id) ?? 0, total: Number(steps) });
  }

  await writeAudit(null, {
    actorType: ActorType.STAFF,
    actorId: staff.id,
    eventType: AuditEvent.PATIENT_SEARCHED,
    entityType: 'patient',
    newValues: { query: q, match_type: matchType, results: total },
    ip,
  });

  return {
    matchType,
    results: rows.map((r) => ({ ...toSummary(r), registration: registration.get(r.id) ?? null })),
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

// ------------------------------------------------------------------ patient record

// The record staff open before treating someone (acceptance criteria 7 and 8).
// Every staff member sees identity, contact, portal status and the visit list.
// Only nurses and doctors also see each visit's diagnosis. Viewing is audited.
export async function getPatientRecord(patientId, staff, ip, clinicalRoles) {
  const [[row]] = await pool.query(`SELECT ${SUMMARY_COLUMNS}, phone FROM patients WHERE id = ?`, [patientId]);
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Patient not found.');
  const clinical = clinicalRoles.includes(staff.role);

  const [[account]] = await pool.query(
    'SELECT is_active, must_change_password FROM patient_accounts WHERE patient_id = ?',
    [patientId]
  );
  const [visits] = await pool.query(
    `SELECT v.id, v.status, v.checked_in_at, v.closed_at, v.close_reason, c.diagnosis
     FROM visits v LEFT JOIN consultations c ON c.visit_id = v.id
     WHERE v.patient_id = ? ORDER BY v.checked_in_at DESC, v.id DESC LIMIT 100`,
    [patientId]
  );

  await writeAudit(null, {
    actorType: ActorType.STAFF,
    actorId: staff.id,
    eventType: AuditEvent.PATIENT_RECORD_VIEWED,
    entityType: 'patient',
    entityId: patientId,
    newValues: { clinical_details: clinical },
    ip,
  });

  return {
    patient: { ...toSummary(row), phone: row.phone },
    portalAccount: account
      ? { active: Boolean(account.is_active), mustChangePassword: Boolean(account.must_change_password) }
      : null,
    visits: visits.map((v) => ({
      id: v.id,
      status: v.status,
      checkedInAt: v.checked_in_at?.toISOString() ?? null,
      closedAt: v.closed_at?.toISOString() ?? null,
      closeReason: v.close_reason,
      ...(clinical ? { diagnosis: v.diagnosis } : {}),
    })),
  };
}

// Only a nurse or doctor may declare how much of the paper history is digitized,
// and the database requires their name and the time (chk_patient_digitization_actor).
export async function setDigitizationStatus(patientId, status, staff, ip) {
  return withTransaction(async (conn) => {
    const [[row]] = await conn.query('SELECT digitization_status FROM patients WHERE id = ? FOR UPDATE', [patientId]);
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Patient not found.');
    await conn.query(
      `UPDATE patients SET digitization_status = ?, digitization_updated_by = ?, digitization_updated_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      [status, staff.id, patientId]
    );
    await writeAudit(conn, {
      actorType: ActorType.STAFF,
      actorId: staff.id,
      eventType: AuditEvent.DIGITIZATION_STATUS_CHANGED,
      entityType: 'patient',
      entityId: patientId,
      oldValues: { digitization_status: row.digitization_status },
      newValues: { digitization_status: status },
      ip,
    });
    return toSummary(await findOne(conn, 'id', patientId));
  });
}

// ------------------------------------------------------------------ portal password

// Issues a new temporary password for a student's portal account, creating the account
// if the student has none (for example the seeded demo students). The new password is
// returned once and never stored or audited in plain text. Existing sessions end
// (auth_version) and the student must change it at the next login.
export async function issuePortalPassword(patientId, staff, ip) {
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword); // before the transaction: Argon2 is slow
  return withTransaction(async (conn) => {
    const [[patient]] = await conn.query(
      'SELECT id, patient_type, clinic_number, matric_number FROM patients WHERE id = ? FOR UPDATE',
      [patientId]
    );
    if (!patient) throw new AppError(404, 'NOT_FOUND', 'Patient not found.');
    if (patient.patient_type !== 'student') {
      throw new AppError(409, 'NO_PORTAL_ACCOUNT', 'Staff patients do not have portal accounts.');
    }
    const [[account]] = await conn.query('SELECT id, is_active FROM patient_accounts WHERE patient_id = ? FOR UPDATE', [
      patientId,
    ]);
    if (account && !account.is_active) {
      throw new AppError(409, 'ACCOUNT_INACTIVE', 'This portal account is deactivated.');
    }

    let accountId;
    if (account) {
      accountId = account.id;
      await conn.query(
        `UPDATE patient_accounts
         SET password_hash = ?, must_change_password = TRUE,
             temporary_password_expires_at = UTC_TIMESTAMP() + INTERVAL ? HOUR, auth_version = auth_version + 1
         WHERE id = ?`,
        [passwordHash, TEMP_PASSWORD_TTL_HOURS, accountId]
      );
    } else {
      const [r] = await conn.query(
        `INSERT INTO patient_accounts (patient_id, password_hash, must_change_password, temporary_password_expires_at, created_by)
         VALUES (?, ?, TRUE, UTC_TIMESTAMP() + INTERVAL ? HOUR, ?)`,
        [patientId, passwordHash, TEMP_PASSWORD_TTL_HOURS, staff.id]
      );
      accountId = r.insertId;
      await writeAudit(conn, {
        actorType: ActorType.STAFF, actorId: staff.id, eventType: AuditEvent.PATIENT_ACCOUNT_CREATED,
        entityType: 'patient_account', entityId: accountId, newValues: { patient_id: patientId }, ip,
      });
    }
    await writeAudit(conn, {
      actorType: ActorType.STAFF, actorId: staff.id, eventType: AuditEvent.PASSWORD_ISSUED,
      entityType: 'patient_account', entityId: accountId, newValues: { patient_id: patientId }, ip,
    });
    const [[{ expiresAt }]] = await conn.query(
      'SELECT temporary_password_expires_at AS expiresAt FROM patient_accounts WHERE id = ?',
      [accountId]
    );
    return {
      created: !account,
      portalAccount: {
        loginWith: [patient.clinic_number, patient.matric_number].filter(Boolean),
        temporaryPassword,
        expiresAt: expiresAt.toISOString(),
      },
    };
  });
}
