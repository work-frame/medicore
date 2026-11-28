// Staff authentication endpoints, mounted at /api/auth/staff.
//
//   POST /login             { staffNumber, password }
//   POST /change-password   { currentPassword, newPassword }
//   GET  /me
//   POST /logout

import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { pool, withTransaction } from '../db/pool.js';
import { AppError } from '../errors.js';
import { validateBody } from '../middleware/validate.js';
import { requireStaff } from '../middleware/auth.js';
import { config } from '../config.js';
import { hashPassword, MIN_PASSWORD_LENGTH, verifyPassword } from '../lib/passwords.js';
import { writeAudit } from '../audit/audit.js';
import { ActorType, AuditEvent } from '../audit/events.js';
import { destroySession, regenerateSession, saveSession, SESSION_COOKIE_NAME } from '../session.js';
import { clearFailures, recordFailure, waitBeforeAttempt } from './loginThrottle.js';

export const staffAuthRouter = Router();

// A real Argon2id hash of a random value. Unknown staff numbers are checked against it,
// so "no such user" takes as long as "wrong password" and timing reveals nothing.
const DUMMY_HASH = await hashPassword(`no-such-user-${Date.now()}-${Math.random()}`);

// 10 FAILED attempts per IP per 15 minutes (NFR-SEC-09). Successful logins are not
// counted, because every clinic computer may share one university IP address.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (req, res, next) =>
    next(new AppError(429, 'TOO_MANY_ATTEMPTS', 'Too many failed attempts. Wait 15 minutes and try again.')),
});

const PASSWORD_RULES = `at least ${MIN_PASSWORD_LENGTH} characters`;

function publicStaff(row) {
  return {
    id: row.id,
    staffNumber: row.staff_number ?? row.staffNumber,
    surname: row.surname,
    firstName: row.first_name ?? row.firstName,
    role: row.role,
  };
}

// ------------------------------------------------------------------ login

const loginSchema = z.object({
  staffNumber: z.string().trim().min(1, 'Staff number is required.').max(30),
  password: z.string().min(1, 'Password is required.').max(200),
});

staffAuthRouter.post('/login', loginLimiter, validateBody(loginSchema), async (req, res) => {
  const { staffNumber, password } = req.body;
  const throttleKey = `staff:${staffNumber.toUpperCase()}`;
  await waitBeforeAttempt(throttleKey);

  const [[staff]] = await pool.query(
    `SELECT id, staff_number, surname, first_name, role, password_hash, is_active, auth_version,
            must_change_password, temporary_password_expires_at
     FROM staff_users WHERE staff_number = ?`,
    [staffNumber]
  );
  const passwordOk = await verifyPassword(staff?.password_hash ?? DUMMY_HASH, password);

  // Unknown user, wrong password and deactivated account all get the same answer,
  // so nobody can test which staff numbers exist.
  if (!staff || !passwordOk || !staff.is_active) {
    recordFailure(throttleKey);
    await writeAudit(null, {
      actorType: ActorType.ANONYMOUS,
      eventType: AuditEvent.LOGIN_FAILED,
      entityType: 'staff_user',
      entityId: staff?.id,
      newValues: { staff_number: staffNumber, portal: 'staff' },
      ip: req.ip,
    });
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid login details.');
  }

  // The password was right, so saying the temporary one expired reveals nothing new.
  if (staff.must_change_password && staff.temporary_password_expires_at < new Date()) {
    await writeAudit(null, {
      actorType: ActorType.ANONYMOUS,
      eventType: AuditEvent.LOGIN_FAILED,
      entityType: 'staff_user',
      entityId: staff.id,
      newValues: { staff_number: staffNumber, portal: 'staff' },
      reason: 'Temporary password expired',
      ip: req.ip,
    });
    throw new AppError(401, 'TEMP_PASSWORD_EXPIRED', 'Your temporary password has expired. Ask an administrator for a new one.');
  }

  clearFailures(throttleKey);
  // A new session ID on login stops session fixation: an ID planted before login is useless.
  await regenerateSession(req);
  req.session.principal = { kind: 'staff', id: staff.id, authVersion: staff.auth_version };
  req.session.cookie.maxAge = config.staffIdleMs;
  await saveSession(req);

  await writeAudit(null, {
    actorType: ActorType.STAFF,
    actorId: staff.id,
    eventType: AuditEvent.LOGIN_SUCCEEDED,
    entityType: 'staff_user',
    entityId: staff.id,
    newValues: { portal: 'staff' },
    ip: req.ip,
  });

  res.json({ data: { staff: publicStaff(staff), mustChangePassword: Boolean(staff.must_change_password) } });
});

// ------------------------------------------------------------------ change password

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.').max(200),
  newPassword: z.string().min(MIN_PASSWORD_LENGTH, `New password must be ${PASSWORD_RULES}.`).max(128),
});

staffAuthRouter.post('/change-password', requireStaff, validateBody(changePasswordSchema), async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (newPassword === currentPassword) {
    throw new AppError(400, 'SAME_PASSWORD', 'Choose a password different from your current one.');
  }
  if (newPassword.toLowerCase().includes(req.staff.staffNumber.toLowerCase())) {
    throw new AppError(400, 'WEAK_PASSWORD', 'Your password must not contain your staff number.');
  }

  const [[row]] = await pool.query('SELECT password_hash FROM staff_users WHERE id = ?', [req.staff.id]);
  // 400, not 401: the user IS logged in; they just typed the old password wrongly.
  if (!(await verifyPassword(row.password_hash, currentPassword))) {
    throw new AppError(400, 'WRONG_PASSWORD', 'Your current password is incorrect.');
  }

  const newHash = await hashPassword(newPassword);
  const newVersion = await withTransaction(async (conn) => {
    await conn.query(
      `UPDATE staff_users
       SET password_hash = ?, must_change_password = FALSE, temporary_password_expires_at = NULL,
           auth_version = auth_version + 1
       WHERE id = ?`,
      [newHash, req.staff.id]
    );
    await writeAudit(conn, {
      actorType: ActorType.STAFF,
      actorId: req.staff.id,
      eventType: AuditEvent.PASSWORD_CHANGED,
      entityType: 'staff_user',
      entityId: req.staff.id,
      ip: req.ip,
    });
    const [[v]] = await conn.query('SELECT auth_version FROM staff_users WHERE id = ?', [req.staff.id]);
    return v.auth_version;
  });

  // Every other session for this account is now invalid (old auth_version).
  // This one continues under a fresh session ID with the new version.
  await regenerateSession(req);
  req.session.principal = { kind: 'staff', id: req.staff.id, authVersion: newVersion };
  req.session.cookie.maxAge = config.staffIdleMs;
  await saveSession(req);

  res.json({ data: { message: 'Password changed.' } });
});

// ------------------------------------------------------------------ me, logout

staffAuthRouter.get('/me', requireStaff, (req, res) => {
  res.json({ data: { staff: publicStaff(req.staff), mustChangePassword: req.staff.mustChangePassword } });
});

staffAuthRouter.post('/logout', async (req, res) => {
  const principal = req.session?.principal;
  if (principal?.kind === 'staff') {
    await writeAudit(null, {
      actorType: ActorType.STAFF,
      actorId: principal.id,
      eventType: AuditEvent.LOGOUT,
      entityType: 'staff_user',
      entityId: principal.id,
      ip: req.ip,
    });
  }
  await destroySession(req);
  res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
  res.json({ data: { message: 'Logged out.' } });
});
