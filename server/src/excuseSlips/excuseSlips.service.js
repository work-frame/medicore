// Medical excuse slips (docs/database-design.md 6.3).
// A slip proves a student is under clinic care. It NEVER carries a diagnosis or drugs:
// the patient shows it to lecturers.

import { randomInt } from 'node:crypto';
import { pool, withTransaction } from '../db/pool.js';
import { AppError } from '../errors.js';
import { writeAudit } from '../audit/audit.js';
import { ActorType, AuditEvent } from '../audit/events.js';
import { toIso } from '../lib/clinicTime.js';

// No 0/O or 1/I/L: lecturers may read the code aloud or type it.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function newReferenceCode() {
  let code = 'EX-';
  for (let i = 0; i < 6; i += 1) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

const toDate = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v);

export function slipView(row) {
  return {
    id: row.id,
    referenceCode: row.reference_code,
    startsOn: toDate(row.starts_on),
    endsOn: toDate(row.ends_on),
    issuedBy: row.issued_by,
    issuedAt: toIso(row.created_at),
    revoked: row.revoked_at !== null,
    revokedAt: toIso(row.revoked_at),
    revokeReason: row.revoke_reason,
  };
}

const audit = (conn, staff, ip, eventType, id, extra = {}) =>
  writeAudit(conn, { actorType: ActorType.STAFF, actorId: staff.id, eventType, entityType: 'excuse_slip', entityId: id, ip, ...extra });

export async function issueSlip(visitId, { startsOn, endsOn }, staff, ip) {
  return withTransaction(async (conn) => {
    const [[visit]] = await conn.query('SELECT status FROM visits WHERE id = ? FOR UPDATE', [visitId]);
    if (!visit) throw new AppError(404, 'NOT_FOUND', 'Visit not found.');
    if (visit.status === 'cancelled') throw new AppError(409, 'VISIT_CANCELLED', 'This visit was cancelled.');
    const [[consultation]] = await conn.query('SELECT id FROM consultations WHERE visit_id = ?', [visitId]);
    if (!consultation) {
      throw new AppError(409, 'CONSULTATION_REQUIRED', 'A doctor must see the patient before a slip can be issued.');
    }

    // 31^6 is about 887 million codes; a clash is very unlikely, but retry rather than fail.
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = newReferenceCode();
      try {
        const [r] = await conn.query(
          'INSERT INTO excuse_slips (consultation_id, issued_by, reference_code, starts_on, ends_on) VALUES (?, ?, ?, ?, ?)',
          [consultation.id, staff.id, code, startsOn, endsOn]
        );
        await audit(conn, staff, ip, AuditEvent.EXCUSE_SLIP_ISSUED, r.insertId, {
          newValues: { visit_id: visitId, reference_code: code, starts_on: startsOn, ends_on: endsOn },
        });
        const [[row]] = await conn.query('SELECT * FROM excuse_slips WHERE id = ?', [r.insertId]);
        return slipView(row);
      } catch (err) {
        if (err.code !== 'ER_DUP_ENTRY') throw err;
      }
    }
    throw new Error('Could not generate a unique excuse slip reference code.');
  });
}

async function lockSlip(conn, id) {
  const [[slip]] = await conn.query('SELECT * FROM excuse_slips WHERE id = ? FOR UPDATE', [id]);
  if (!slip) throw new AppError(404, 'NOT_FOUND', 'Excuse slip not found.');
  if (slip.revoked_at) throw new AppError(409, 'SLIP_REVOKED', 'This slip has been revoked.');
  return slip;
}

// The slip was valid; the doctor shortens it. Never extends it.
export async function endSlipEarly(id, endsOn, staff, ip) {
  return withTransaction(async (conn) => {
    const slip = await lockSlip(conn, id);
    const current = toDate(slip.ends_on);
    const start = toDate(slip.starts_on);
    if (endsOn >= current) {
      throw new AppError(400, 'NOT_EARLIER', `The new end date must be before the current one (${current}).`);
    }
    if (endsOn < start) {
      throw new AppError(400, 'BEFORE_START', `The new end date cannot be before the start date (${start}).`);
    }
    await conn.query('UPDATE excuse_slips SET ends_on = ? WHERE id = ?', [endsOn, id]);
    await audit(conn, staff, ip, AuditEvent.EXCUSE_SLIP_ENDED_EARLY, id, {
      oldValues: { ends_on: current },
      newValues: { ends_on: endsOn },
    });
    const [[row]] = await conn.query('SELECT * FROM excuse_slips WHERE id = ?', [id]);
    return slipView(row);
  });
}

// The slip should never have existed (for example, the wrong patient).
export async function revokeSlip(id, reason, staff, ip) {
  return withTransaction(async (conn) => {
    await lockSlip(conn, id);
    await conn.query(
      'UPDATE excuse_slips SET revoked_at = UTC_TIMESTAMP(), revoked_by = ?, revoke_reason = ? WHERE id = ?',
      [staff.id, reason, id]
    );
    await audit(conn, staff, ip, AuditEvent.EXCUSE_SLIP_REVOKED, id, { reason });
    const [[row]] = await conn.query('SELECT * FROM excuse_slips WHERE id = ?', [id]);
    return slipView(row);
  });
}

export async function slipsForVisit(visitId) {
  const [rows] = await pool.query(
    `SELECT s.* FROM excuse_slips s JOIN consultations c ON c.id = s.consultation_id
     WHERE c.visit_id = ? ORDER BY s.id`,
    [visitId]
  );
  return rows.map(slipView);
}
