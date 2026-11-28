// Shared wording for prescriptions and doses.

export const RX_STATUS = {
  active: { label: 'Active', tone: 'brand' },
  completed: { label: 'Completed', tone: 'success' },
  discontinued: { label: 'Stopped', tone: 'neutral' },
};

export const DOSE_STATUS = {
  scheduled: { label: 'Due', tone: 'brand' },
  given: { label: 'Given', tone: 'success' },
  missed: { label: 'Missed', tone: 'warning' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

const PER_DAY = { 1: 'Once a day', 2: 'Twice a day' };

export function frequencyText(p) {
  const days = `${p.durationDays} ${p.durationDays === 1 ? 'day' : 'days'}`;
  if (p.frequencyType !== 'scheduled') return `As needed for ${days}`;
  return `${PER_DAY[p.timesPerDay] ?? `${p.timesPerDay} times a day`} for ${days}`;
}

// The most doses a scheduled prescription may have.
export function maxDoses(p) {
  return p.frequencyType === 'scheduled' ? p.timesPerDay * p.durationDays : 0;
}
