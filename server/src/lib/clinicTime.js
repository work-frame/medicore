// The database stores UTC. The clinic works in Lagos time (WAT, UTC+1, no daylight
// saving). "Today's visits" means today in Lagos: a student checked in at 00:30 WAT
// is 23:30 UTC on the previous calendar day.

const CLINIC_OFFSET_HOURS = 1;
const HOUR_MS = 3600 * 1000;

// Today's date in Lagos as YYYY-MM-DD.
export function clinicToday(now = new Date()) {
  return new Date(now.getTime() + CLINIC_OFFSET_HOURS * HOUR_MS).toISOString().slice(0, 10);
}

// The UTC start (inclusive) and end (exclusive) of one Lagos calendar day.
export function clinicDayRangeUtc(dateText) {
  const startUtc = new Date(Date.parse(`${dateText}T00:00:00Z`) - CLINIC_OFFSET_HOURS * HOUR_MS);
  const endUtc = new Date(startUtc.getTime() + 24 * HOUR_MS);
  return [startUtc, endUtc];
}

export function toIso(value) {
  return value instanceof Date ? value.toISOString() : value ?? null;
}

// Reads a date-time typed by staff, ALWAYS as Lagos local time: "2026-12-01T08:00".
// The API accepts exactly one format, so one input can only ever mean one instant.
// Anything with a timezone suffix ("Z", "+01:00") or seconds is refused, never
// reinterpreted. The server's own timezone is never consulted: the offset is written
// into the text before parsing. Returns a Date, or null if the text is not valid.
export function parseClinicDateTime(text) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(String(text).trim());
  if (!m) return null;
  const [, date, hh, mm] = m;
  if (!isRealDate(date) || Number(hh) > 23 || Number(mm) > 59) return null;
  const d = new Date(`${date}T${hh}:${mm}:00+0${CLINIC_OFFSET_HOURS}:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function isRealDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}
