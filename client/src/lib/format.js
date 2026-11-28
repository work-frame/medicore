// The API sends UTC timestamps. People at the clinic read Lagos time.

const LAGOS = 'Africa/Lagos';

export function formatDateTime(iso) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: LAGOS, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(iso));
}

export function formatTime(iso) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-GB', { timeZone: LAGOS, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
}

// "2026-12-01" (a calendar date, no time) -> "1 Dec 2026". Read as UTC so it never shifts a day.
export function formatDate(dateText) {
  if (!dateText) return '';
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(
    new Date(`${dateText}T00:00:00Z`)
  );
}

export const ROLE_LABELS = {
  admin: 'Administrator',
  receptionist: 'Receptionist',
  nurse: 'Nurse',
  doctor: 'Doctor',
  pharmacist: 'Pharmacist',
};

// Time since a moment, for queues: "4 min", "1 h 20 min". `now` is passed in so a list
// can refresh every row from one clock.
export function formatWaited(iso, now = Date.now()) {
  if (!iso) return '';
  const minutes = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
