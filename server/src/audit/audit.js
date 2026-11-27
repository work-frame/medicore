// Writes one audit_logs row. Pass a transaction connection so the audit row commits or
// rolls back together with the change it describes (docs/database-design.md 5.5).

import { pool } from '../db/pool.js';

// Never stored in old_values or new_values (docs/database-design.md 8.1).
const SECRET_KEYS = new Set([
  'password', 'password_hash', 'passwordHash', 'newPassword', 'currentPassword',
  'temporaryPassword', 'temporary_password', 'session', 'sessionId', 'session_id',
]);

function stripSecrets(values) {
  if (values == null) return null;
  return JSON.stringify(Object.fromEntries(Object.entries(values).filter(([key]) => !SECRET_KEYS.has(key))));
}

export async function writeAudit(executor, entry) {
  const db = executor ?? pool;
  await db.query(
    `INSERT INTO audit_logs
       (actor_type, actor_id, event_type, entity_type, entity_id, old_values, new_values, reason, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      entry.actorType,
      entry.actorId ?? null,
      entry.eventType,
      entry.entityType ?? null,
      entry.entityId ?? null,
      stripSecrets(entry.oldValues),
      stripSecrets(entry.newValues),
      entry.reason ?? null,
      entry.ip ?? null,
    ]
  );
}
