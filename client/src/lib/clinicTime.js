// Lagos wall-clock helpers. The API takes dose times as "YYYY-MM-DDTHH:mm" in Lagos time
// (UTC+1, no daylight saving) and returns UTC ISO strings.

const PARTS = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Lagos',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

// Any moment -> "YYYY-MM-DDTHH:mm" as a clock in Lagos would show it.
export function toLagosLocal(dateOrIso = new Date()) {
  const p = Object.fromEntries(PARTS.formatToParts(new Date(dateOrIso)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

export function lagosToday() {
  return toLagosLocal().slice(0, 10);
}

// "2026-12-01" + 3 -> "2026-12-04". Done in UTC so it never slips a day.
export function addDays(dateText, n) {
  const d = new Date(`${dateText}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Sensible starting clock times for each "times per day". The pharmacist can change them.
export const DEFAULT_TIMES = {
  1: ['08:00'],
  2: ['08:00', '20:00'],
  3: ['08:00', '14:00', '20:00'],
  4: ['06:00', '12:00', '18:00', '22:00'],
  5: ['06:00', '10:00', '14:00', '18:00', '22:00'],
  6: ['02:00', '06:00', '10:00', '14:00', '18:00', '22:00'],
};

// Builds `count` dose times from `startDate`, using the daily clock `times`, skipping any slot
// that is already in the past. A course started at 15:00 therefore begins at the next slot
// and still gets every dose.
export function buildSchedule({ startDate, times, count, now = toLagosLocal() }) {
  const daily = [...new Set(times.filter(Boolean))].sort();
  if (!daily.length || count < 1) return [];
  const out = [];
  for (let day = 0; out.length < count && day < 200; day += 1) {
    const date = addDays(startDate, day);
    for (const t of daily) {
      const slot = `${date}T${t}`;
      if (slot > now) out.push(slot);
      if (out.length === count) break;
    }
  }
  return out;
}
