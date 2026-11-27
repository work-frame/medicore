// Issues the next clinic number, e.g. MCU/2026/2027/0413 (docs/database-design.md 8.3).
//
// MUST be called inside a transaction that also inserts the patient. If that
// transaction rolls back, the serial is returned unused.
//
// Uses an upsert, then SELECT ... FOR UPDATE. It deliberately does not use
// LAST_INSERT_ID(), which returns a stale value on a session's first registration.
// A second registration at the same moment waits on the row lock and gets the next serial.

export async function issueClinicNumber(conn) {
  const [settings] = await conn.query(
    `SELECT setting_key, setting_value FROM system_settings
     WHERE setting_key IN ('clinic_number_prefix', 'current_academic_session')`
  );
  const value = Object.fromEntries(settings.map((s) => [s.setting_key, s.setting_value]));
  const prefix = value.clinic_number_prefix;
  const session = value.current_academic_session;
  if (!prefix || !session) {
    throw new Error('clinic_number_prefix or current_academic_session is missing from system_settings.');
  }

  await conn.query(
    `INSERT INTO clinic_number_sequences (academic_session, last_serial)
     VALUES (?, 1)
     ON DUPLICATE KEY UPDATE last_serial = last_serial + 1`,
    [session]
  );
  const [[{ last_serial: serial }]] = await conn.query(
    'SELECT last_serial FROM clinic_number_sequences WHERE academic_session = ? FOR UPDATE',
    [session]
  );

  return `${prefix}/${session}/${String(serial).padStart(4, '0')}`;
}
