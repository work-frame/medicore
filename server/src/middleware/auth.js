// Authentication and authorization for staff routes.
//
//   router.post('/patients', ...staffOnly('receptionist', 'admin'), handler)
//
// requireStaff re-reads the staff row on EVERY request, so these take effect at once:
// - a deactivated account loses access on its next request
// - a changed or reissued password ends every older session (auth_version)
// - a role change applies immediately
// A patient session can never pass requireStaff (403), and a staff session can never
// pass requirePatient (403): each checks the session kind first.

import { pool } from '../db/pool.js';
import { AppError } from '../errors.js';
import { destroySession } from '../session.js';

// Roles allowed to see diagnoses and clinical notes (permission matrix).
export const CLINICAL_ROLES = Object.freeze(['nurse', 'doctor']);

export async function requireStaff(req, res, next) {
  const principal = req.session?.principal;
  if (!principal) throw new AppError(401, 'NOT_AUTHENTICATED', 'Please log in.');
  // Logged in, but as a patient: they are known, just not allowed here.
  if (principal.kind !== 'staff') throw new AppError(403, 'FORBIDDEN', 'This area is for clinic staff only.');
  const [[row]] = await pool.query(
    `SELECT id, staff_number, surname, first_name, role, is_active, auth_version, must_change_password
     FROM staff_users WHERE id = ?`,
    [principal.id]
  );
  if (!row || !row.is_active || row.auth_version !== principal.authVersion) {
    await destroySession(req);
    throw new AppError(401, 'SESSION_ENDED', 'Your session has ended. Please log in again.');
  }
  req.staff = {
    id: row.id,
    staffNumber: row.staff_number,
    surname: row.surname,
    firstName: row.first_name,
    role: row.role,
    mustChangePassword: Boolean(row.must_change_password),
  };
  return next();
}

// A user still on a temporary password may only change it, check who they are, or log out.
export function requirePasswordChanged(req, res, next) {
  if (req.staff.mustChangePassword) {
    throw new AppError(403, 'PASSWORD_CHANGE_REQUIRED', 'Change your temporary password before continuing.');
  }
  return next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.staff.role)) {
      throw new AppError(403, 'FORBIDDEN', 'Your role does not allow this action.');
    }
    return next();
  };
}

// The usual chain for a staff route. With no roles, any active staff member passes.
export function staffOnly(...roles) {
  const chain = [requireStaff, requirePasswordChanged];
  if (roles.length > 0) chain.push(requireRole(...roles));
  return chain;
}

// ------------------------------------------------------------------ patients

// Patient portal routes have no patient id in the URL or body at all: req.patient.id
// always comes from the session. Student A has no way to even ask for Student B's data.
export async function requirePatient(req, res, next) {
  const principal = req.session?.principal;
  if (!principal) throw new AppError(401, 'NOT_AUTHENTICATED', 'Please log in.');
  if (principal.kind !== 'patient') throw new AppError(403, 'FORBIDDEN', 'This area is for patients only.');
  const [[row]] = await pool.query(
    `SELECT a.id AS account_id, a.is_active, a.auth_version, a.must_change_password,
            p.id, p.clinic_number, p.matric_number, p.surname, p.first_name, p.other_names, p.photo_path
     FROM patient_accounts a JOIN patients p ON p.id = a.patient_id
     WHERE a.id = ?`,
    [principal.accountId]
  );
  if (!row || !row.is_active || row.auth_version !== principal.authVersion) {
    await destroySession(req);
    throw new AppError(401, 'SESSION_ENDED', 'Your session has ended. Please log in again.');
  }
  req.patient = {
    id: row.id,
    accountId: row.account_id,
    clinicNumber: row.clinic_number,
    matricNumber: row.matric_number,
    surname: row.surname,
    firstName: row.first_name,
    otherNames: row.other_names,
    hasPhoto: Boolean(row.photo_path),
    mustChangePassword: Boolean(row.must_change_password),
  };
  return next();
}

export function requirePatientPasswordChanged(req, res, next) {
  if (req.patient.mustChangePassword) {
    throw new AppError(403, 'PASSWORD_CHANGE_REQUIRED', 'Change your temporary password before continuing.');
  }
  return next();
}

export function patientOnly() {
  return [requirePatient, requirePatientPasswordChanged];
}
