// Staff account management (FR-AUTH-04). Admin only. Five operations:
// list, create, change role, deactivate, reissue temporary password.
//
// Safety rules:
// - An admin cannot deactivate or demote themselves, or reissue their own password.
// - The last active admin can never be deactivated or demoted.
// - Deactivating or reissuing increments auth_version, so every existing session of
//   that account fails on its next request (as well as is_active being re-read).

import { pool, withTransaction } from '../db/pool.js';
import { AppError } from '../errors.js';
import { writeAudit } from '../audit/audit.js';
import { ActorType, AuditEvent } from '../audit/events.js';
import { generateTemporaryPassword, hashPassword, TEMP_PASSWORD_TTL_HOURS } from '../lib/passwords.js';
import { toIso } from '../lib/clinicTime.js';

const COLUMNS = `id, staff_number, surname, first_name, role, is_active, must_change_password,
                 temporary_password_expires_at, created_at`;

function staffView(row) {
  return {
    id: row.id,
    staffNumber: row.staff_number,
    surname: row.surname,
    firstName: row.first_name,
    role: row.role,
    isActive: Boolean(row.is_active),
    mustChangePassword: Boolean(row.must_change_password),
    temporaryPasswordExpiresAt: toIso(row.temporary_password_expires_at),
    createdAt: toIso(row.created_at),
  };
}

const audit = (conn, admin, ip, eventType, id, extra = {}) =>
  writeAudit(conn, { actorType: ActorType.STAFF, actorId: admin.id, eventType, entityType: 'staff_user', entityId: id, ip, ...extra });

async function lockStaff(conn, id) {
  const [[row]] = await conn.query(`SELECT ${COLUMNS} FROM staff_users WHERE id = ? FOR UPDATE`, [id]);
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Staff member not found.');
  return row;
}

// Locks every active admin row, ALWAYS before the target row and always in id order.
// One fixed lock order means two admins acting on each other at the same moment can
// never deadlock: the second simply waits, then sees the first one's committed change.
async function lockActiveAdmins(conn) {
  const [rows] = await conn.query("SELECT id FROM staff_users WHERE role = 'admin' AND is_active = TRUE ORDER BY id FOR UPDATE");
  return rows.map((r) => r.id);
}

function requireAnotherAdmin(activeAdminIds, id) {
  if (!activeAdminIds.some((a) => a !== id)) {
    throw new AppError(409, 'LAST_ADMIN', 'MediCore must keep at least one active administrator.');
  }
}

function refuseSelf(admin, id, action) {
  if (admin.id === id) throw new AppError(409, 'SELF_CHANGE', `You cannot ${action} your own account.`);
}

export async function listStaff() {
  const [rows] = await pool.query(`SELECT ${COLUMNS} FROM staff_users ORDER BY is_active DESC, surname, first_name, id`);
  return rows.map(staffView);
}

export async function createStaff(input, admin, ip) {
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword); // before the transaction: Argon2 is slow
  try {
    return await withTransaction(async (conn) => {
      const [r] = await conn.query(
        `INSERT INTO staff_users (staff_number, surname, first_name, role, password_hash,
                                  must_change_password, temporary_password_expires_at)
         VALUES (?, ?, ?, ?, ?, TRUE, UTC_TIMESTAMP() + INTERVAL ? HOUR)`,
        [input.staffNumber, input.surname, input.firstName, input.role, passwordHash, TEMP_PASSWORD_TTL_HOURS]
      );
      await audit(conn, admin, ip, AuditEvent.STAFF_ACCOUNT_CREATED, r.insertId, { newValues: input });
      const [[row]] = await conn.query(`SELECT ${COLUMNS} FROM staff_users WHERE id = ?`, [r.insertId]);
      return { staff: staffView(row), temporaryPassword, expiresAt: toIso(row.temporary_password_expires_at) };
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      throw new AppError(409, 'STAFF_NUMBER_EXISTS', 'A staff account with this staff number already exists.');
    }
    throw err;
  }
}

export async function changeRole(id, role, admin, ip) {
  refuseSelf(admin, id, 'change the role of');
  return withTransaction(async (conn) => {
    const admins = await lockActiveAdmins(conn);
    const row = await lockStaff(conn, id);
    if (row.role === role) return staffView(row);
    if (row.role === 'admin' && row.is_active) requireAnotherAdmin(admins, id);
    await conn.query('UPDATE staff_users SET role = ? WHERE id = ?', [role, id]);
    await audit(conn, admin, ip, AuditEvent.STAFF_ROLE_CHANGED, id, { oldValues: { role: row.role }, newValues: { role } });
    return staffView(await lockStaff(conn, id));
  });
}

export async function deactivate(id, reason, admin, ip) {
  refuseSelf(admin, id, 'deactivate');
  return withTransaction(async (conn) => {
    const admins = await lockActiveAdmins(conn);
    const row = await lockStaff(conn, id);
    if (!row.is_active) throw new AppError(409, 'ALREADY_INACTIVE', 'This account is already deactivated.');
    if (row.role === 'admin') requireAnotherAdmin(admins, id);
    await conn.query('UPDATE staff_users SET is_active = FALSE, auth_version = auth_version + 1 WHERE id = ?', [id]);
    await audit(conn, admin, ip, AuditEvent.STAFF_DEACTIVATED, id, { reason });
    return staffView(await lockStaff(conn, id));
  });
}

export async function reissuePassword(id, admin, ip) {
  refuseSelf(admin, id, 'reissue a password for');
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  return withTransaction(async (conn) => {
    const row = await lockStaff(conn, id);
    if (!row.is_active) throw new AppError(409, 'ACCOUNT_INACTIVE', 'This account is deactivated.');
    await conn.query(
      `UPDATE staff_users
       SET password_hash = ?, must_change_password = TRUE,
           temporary_password_expires_at = UTC_TIMESTAMP() + INTERVAL ? HOUR, auth_version = auth_version + 1
       WHERE id = ?`,
      [passwordHash, TEMP_PASSWORD_TTL_HOURS, id]
    );
    await audit(conn, admin, ip, AuditEvent.PASSWORD_ISSUED, id);
    const updated = await lockStaff(conn, id);
    return { staff: staffView(updated), temporaryPassword, expiresAt: toIso(updated.temporary_password_expires_at) };
  });
}
