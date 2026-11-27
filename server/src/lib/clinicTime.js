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
