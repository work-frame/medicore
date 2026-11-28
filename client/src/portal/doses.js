// Helpers for showing a student's doses in Lagos time.

import { addDays, lagosToday, toLagosLocal } from '../lib/clinicTime.js';
import { formatDate } from '../lib/format.js';

export function dayLabel(day, today = lagosToday()) {
  if (day === today) return 'Today';
  if (day === addDays(today, 1)) return 'Tomorrow';
  if (day === addDays(today, -1)) return 'Yesterday';
  return formatDate(day);
}

// Every dose across all medicines, with its medicine attached, in time order.
export function allDoses(medications) {
  return medications
    .flatMap((m) => m.doses.map((d) => ({ ...d, local: toLagosLocal(d.scheduledAt), medication: m })))
    .sort((a, b) => a.local.localeCompare(b.local));
}

// A dose counts as "due now" from its time until two hours later. After that, if the
// pharmacist has not recorded it, the student sees "Not recorded yet" rather than a stale "Due now".
const DUE_WINDOW_MS = 2 * 3600 * 1000;

export function dueWindowStart(nowMs = Date.now()) {
  return toLagosLocal(new Date(nowMs - DUE_WINDOW_MS));
}

// The dose to put at the top of the home page: one due now, else the next upcoming one.
export function nextDose(doses, now = toLagosLocal(), windowStart = dueWindowStart()) {
  const pending = doses.filter((d) => d.status === 'scheduled');
  return pending.find((d) => d.local <= now && d.local >= windowStart) ?? pending.find((d) => d.local > now) ?? null;
}

// What a student should read for one dose.
export function doseState(d, now = toLagosLocal(), windowStart = dueWindowStart()) {
  if (d.status === 'given') return { label: 'Given', tone: 'success' };
  if (d.status === 'missed') return { label: 'Missed', tone: 'warning' };
  if (d.status === 'cancelled') return { label: 'Cancelled', tone: 'neutral' };
  if (d.local > now) return { label: 'Upcoming', tone: 'neutral' };
  return d.local >= windowStart ? { label: 'Due now', tone: 'brand' } : { label: 'Not recorded yet', tone: 'neutral' };
}
