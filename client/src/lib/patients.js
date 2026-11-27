// Small helpers for showing patients the same way on every screen.

export function fullName(p) {
  return [p.firstName, p.otherNames, p.surname].filter(Boolean).join(' ');
}

// How the clinic files names: SURNAME, First Other
export function filingName(p) {
  return `${p.surname.toUpperCase()}, ${[p.firstName, p.otherNames].filter(Boolean).join(' ')}`;
}

// Whole years between date of birth and today in Lagos.
export function ageFrom(dateOfBirth) {
  if (!dateOfBirth) return null;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());
  const [ty, tm, td] = today.split('-').map(Number);
  const [y, m, d] = dateOfBirth.split('-').map(Number);
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
}

export function todayInLagos() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());
}

export const SEX_LABELS = { male: 'Male', female: 'Female' };
export const TYPE_LABELS = { student: 'Student', staff: 'Staff' };
export const DIGITIZATION_LABELS = {
  not_digitized: 'Paper only',
  partial: 'Partly digitised',
  complete: 'Fully digitised',
};
export const VISIT_STATUS_LABELS = { open: 'Open', completed: 'Completed', cancelled: 'Cancelled' };

// Roles allowed to register patients, check them in and reissue portal passwords.
export const FRONT_DESK = ['receptionist', 'admin'];
export const CLINICAL = ['nurse', 'doctor'];
