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

// Reads a date-time typed by staff. "2026-12-01T08:00" (no zone) means 08:00 in Lagos.
// A value with an explicit zone ("...Z" or "...+01:00") is taken as given.
// Returns a Date, or null if the text is not a valid date-time.
export function parseClinicDateTime(text) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:\d{2})?$/.exec(String(text).trim());
  if (!m) return null;
  const [, date, hh, mm, ss = '00', zone] = m;
  const iso = `${date}T${hh}:${mm}:${ss}${zone ?? `+0${CLINIC_OFFSET_HOURS}:00`}`;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  // Reject impossible values such as 25:00 that JavaScript would quietly roll over.
  if (Number(hh) > 23 || Number(mm) > 59 || Number(ss) > 59) return null;
  return d;
}

export function isRealDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}
