// Issues the next clinic number for a new patient without a card,
// e.g. MCU/2026/2027/0413 (docs/database-design.md 8.3).
//
// MUST be called inside a transaction that also inserts the patient. If that
// transaction rolls back, the serial is returned unused.
//
// Uses an upsert, then SELECT ... FOR UPDATE. It deliberately does not use
// LAST_INSERT_ID(), which returns a stale value on a session's first registration.
// A second registration at the same moment waits on the row lock and gets the next serial.
//
// Students who already hold a paper clinic card keep the number printed on it.
// Those numbers can occupy serials the counter has not reached yet, so the
// generator skips any number already in use.
//
// Never sort patients by clinic_number: it is text, so ".../10000" sorts before ".../9999".

const MAX_SKIPS = 10000;

export async function readClinicNumberSettings(conn) {
  const [settings] = await conn.query(
    `SELECT setting_key, setting_value FROM system_settings
     WHERE setting_key IN ('clinic_number_prefix', 'current_academic_session')`
  );
  const value = Object.fromEntries(settings.map((s) => [s.setting_key, s.setting_value]));
  if (!value.clinic_number_prefix || !value.current_academic_session) {
    throw new Error('clinic_number_prefix or current_academic_session is missing from system_settings.');
  }
  return { prefix: value.clinic_number_prefix, session: value.current_academic_session };
}

export function formatClinicNumber(prefix, session, serial) {
  return `${prefix}/${session}/${String(serial).padStart(4, '0')}`;
}

export async function issueClinicNumber(conn) {
  const { prefix, session } = await readClinicNumberSettings(conn);

  for (let attempt = 0; attempt < MAX_SKIPS; attempt += 1) {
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
    const candidate = formatClinicNumber(prefix, session, serial);
    const [[taken]] = await conn.query('SELECT id FROM patients WHERE clinic_number = ?', [candidate]);
    if (!taken) return candidate;
  }
  throw new Error(`No free clinic number found after ${MAX_SKIPS} attempts in session ${session}.`);
}
