// Patient portal authentication, mounted at /api/auth/patient.
//
//   POST /login             { identifier, password }   identifier = matric OR clinic number
//   POST /change-password   { currentPassword, newPassword }
//   GET  /me
//   POST /logout
//
// Same protections as staff login: one generic failure message, a dummy hash for
// unknown identifiers, a growing delay per identifier, a per-IP limit on failures,
// a fresh session ID on login, and auth_version to end other sessions.

import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { pool, withTransaction } from '../db/pool.js';
import { AppError } from '../errors.js';
import { validateBody } from '../middleware/validate.js';
import { requirePatient } from '../middleware/auth.js';
import { config } from '../config.js';
import { hashPassword, MIN_PASSWORD_LENGTH, verifyPassword } from '../lib/passwords.js';
import { writeAudit } from '../audit/audit.js';
import { ActorType, AuditEvent } from '../audit/events.js';
import { destroySession, regenerateSession, saveSession, SESSION_COOKIE_NAME } from '../session.js';
import { clinicNumberVariants } from '../patients/patients.service.js';
import { clearFailures, recordFailure, waitBeforeAttempt } from './loginThrottle.js';

export const patientAuthRouter = Router();

const DUMMY_HASH = await hashPassword(`no-such-patient-${Date.now()}-${Math.random()}`);

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (req, res, next) =>
    next(new AppError(429, 'TOO_MANY_ATTEMPTS', 'Too many failed attempts. Wait 15 minutes and try again.')),
});

function publicPatient(p) {
  return {
    clinicNumber: p.clinicNumber ?? p.clinic_number,
    matricNumber: p.matricNumber ?? p.matric_number,
    surname: p.surname,
    firstName: p.firstName ?? p.first_name,
    otherNames: p.otherNames ?? p.other_names,
  };
}

// ------------------------------------------------------------------ login

const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Enter your matric number or clinic number.').max(40),
  password: z.string().min(1, 'Password is required.').max(200),
});

patientAuthRouter.post('/login', loginLimiter, validateBody(loginSchema), async (req, res) => {
  const { identifier, password } = req.body;
  // "mcu/2026/2027/17" finds "MCU/2026/2027/0017", exactly like staff search.
  const variants = clinicNumberVariants(identifier);
  const throttleKey = `patient:${variants[0]}`;
  await waitBeforeAttempt(throttleKey);

  // Only patients with a portal account can match. Staff patients have none.
  const [rows] = await pool.query(
    `SELECT a.id AS account_id, a.password_hash, a.is_active, a.auth_version, a.must_change_password,
            a.temporary_password_expires_at, p.id AS patient_id, p.clinic_number, p.matric_number,
            p.surname, p.first_name, p.other_names
     FROM patient_accounts a JOIN patients p ON p.id = a.patient_id
     WHERE p.clinic_number IN (?) OR p.matric_number IN (?)`,
    [variants, variants]
  );
  // More than one match would mean the identifier is ambiguous: refuse rather than guess.
  const account = rows.length === 1 ? rows[0] : null;
  const passwordOk = await verifyPassword(account?.password_hash ?? DUMMY_HASH, password);

  if (!account || !passwordOk || !account.is_active) {
    recordFailure(throttleKey);
    await writeAudit(null, {
      actorType: ActorType.ANONYMOUS,
      eventType: AuditEvent.LOGIN_FAILED,
      entityType: 'patient_account',
      entityId: account?.account_id,
      newValues: { identifier, portal: 'patient' },
      ip: req.ip,
    });
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid login details.');
  }

  if (account.must_change_password && account.temporary_password_expires_at < new Date()) {
    await writeAudit(null, {
      actorType: ActorType.ANONYMOUS,
      eventType: AuditEvent.LOGIN_FAILED,
      entityType: 'patient_account',
      entityId: account.account_id,
      newValues: { identifier, portal: 'patient' },
      reason: 'Temporary password expired',
      ip: req.ip,
    });
    throw new AppError(401, 'TEMP_PASSWORD_EXPIRED', 'Your temporary password has expired. Ask the clinic reception for a new one.');
  }

  clearFailures(throttleKey);
  await regenerateSession(req);
  req.session.principal = {
    kind: 'patient',
    accountId: account.account_id,
    patientId: account.patient_id,
    authVersion: account.auth_version,
  };
  req.session.cookie.maxAge = config.patientIdleMs;
  await saveSession(req);

  await writeAudit(null, {
    actorType: ActorType.PATIENT,
    actorId: account.patient_id,
    eventType: AuditEvent.LOGIN_SUCCEEDED,
    entityType: 'patient_account',
    entityId: account.account_id,
    newValues: { portal: 'patient' },
    ip: req.ip,
  });

  res.json({ data: { patient: publicPatient(account), mustChangePassword: Boolean(account.must_change_password) } });
});

// ------------------------------------------------------------------ change password

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.').max(200),
  newPassword: z.string().min(MIN_PASSWORD_LENGTH, `New password must be at least ${MIN_PASSWORD_LENGTH} characters.`).max(128),
});

patientAuthRouter.post('/change-password', requirePatient, validateBody(changePasswordSchema), async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (newPassword === currentPassword) {
    throw new AppError(400, 'SAME_PASSWORD', 'Choose a password different from your current one.');
  }
  const lower = newPassword.toLowerCase();
  for (const id of [req.patient.clinicNumber, req.patient.matricNumber].filter(Boolean)) {
    if (lower.includes(id.toLowerCase())) {
      throw new AppError(400, 'WEAK_PASSWORD', 'Your password must not contain your matric or clinic number.');
    }
  }

  const [[row]] = await pool.query('SELECT password_hash FROM patient_accounts WHERE id = ?', [req.patient.accountId]);
  if (!(await verifyPassword(row.password_hash, currentPassword))) {
    throw new AppError(400, 'WRONG_PASSWORD', 'Your current password is incorrect.');
  }

  const newHash = await hashPassword(newPassword);
  const newVersion = await withTransaction(async (conn) => {
    await conn.query(
      `UPDATE patient_accounts
       SET password_hash = ?, must_change_password = FALSE, temporary_password_expires_at = NULL,
           auth_version = auth_version + 1
       WHERE id = ?`,
      [newHash, req.patient.accountId]
    );
    await writeAudit(conn, {
      actorType: ActorType.PATIENT,
      actorId: req.patient.id,
      eventType: AuditEvent.PASSWORD_CHANGED,
      entityType: 'patient_account',
      entityId: req.patient.accountId,
      ip: req.ip,
    });
    const [[v]] = await conn.query('SELECT auth_version FROM patient_accounts WHERE id = ?', [req.patient.accountId]);
    return v.auth_version;
  });

  await regenerateSession(req);
  req.session.principal = {
    kind: 'patient',
    accountId: req.patient.accountId,
    patientId: req.patient.id,
    authVersion: newVersion,
  };
  req.session.cookie.maxAge = config.patientIdleMs;
  await saveSession(req);
  res.json({ data: { message: 'Password changed.' } });
});

// ------------------------------------------------------------------ me, logout

patientAuthRouter.get('/me', requirePatient, (req, res) => {
  res.json({ data: { patient: publicPatient(req.patient), mustChangePassword: req.patient.mustChangePassword } });
});

patientAuthRouter.post('/logout', async (req, res) => {
  const principal = req.session?.principal;
  if (principal?.kind === 'patient') {
    await writeAudit(null, {
      actorType: ActorType.PATIENT,
      actorId: principal.patientId,
      eventType: AuditEvent.LOGOUT,
      entityType: 'patient_account',
      entityId: principal.accountId,
      ip: req.ip,
    });
  }
  await destroySession(req);
  res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
  res.json({ data: { message: 'Logged out.' } });
});
