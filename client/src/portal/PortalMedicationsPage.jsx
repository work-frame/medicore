// The student's medicines (FR-MED-04): each course with "6 of 10 doses given" and its dose times.
// Read-only. No diagnosis or reason for stopping is ever shown here (the API does not send them).

import { formatDate, formatTime } from '../lib/format.js';
import { lagosToday, toLagosLocal } from '../lib/clinicTime.js';
import { frequencyText } from '../lib/prescriptions.js';
import { Alert, Badge, Skeleton } from '../components/ui.jsx';
import { dayLabel, doseState, dueWindowStart } from './doses.js';
import { usePortalData } from './usePortalData.js';

const STATUS = {
  active: { label: 'Taking now', tone: 'brand' },
  completed: { label: 'Finished', tone: 'success' },
  discontinued: { label: 'Stopped', tone: 'neutral' },
};

function Course({ m }) {
  const now = toLagosLocal();
  const windowStart = dueWindowStart();
  const today = lagosToday();
  const doses = m.doses.filter((d) => d.status !== 'cancelled').map((d) => ({ ...d, local: toLagosLocal(d.scheduledAt) }));
  const { given, total, missed, remaining } = m.progress;
  const pct = total ? Math.round((given / total) * 100) : 0;

  const byDay = doses.reduce((acc, d) => {
    (acc[d.local.slice(0, 10)] ??= []).push(d);
    return acc;
  }, {});
  const days = Object.keys(byDay);
  // Show today and what is coming; earlier days fold away under "Earlier doses".
  const upcomingDays = days.filter((d) => d >= today);
  const pastDays = days.filter((d) => d < today);

  const renderDay = (day) => (
    <li key={day} className="py-2.5">
      <p className="text-sm font-medium text-slate-900">{dayLabel(day, today)}</p>
      <ul className="mt-1.5 flex flex-wrap gap-2">
        {byDay[day].map((d) => {
          const s = doseState(d, now, windowStart);
          return (
            <li key={d.scheduledAt} className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5">
              <span className="font-semibold tabular-nums text-slate-900">{formatTime(d.scheduledAt)}</span>
              <Badge tone={s.tone}>{s.label}</Badge>
            </li>
          );
        })}
      </ul>
    </li>
  );

  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-900/5 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-slate-900">
            {m.drugName} <span className="font-normal text-slate-700">{m.dose}</span>
          </h2>
          <p className="text-sm text-slate-600">{frequencyText(m)}</p>
          {m.instructions && <p className="mt-1 text-sm text-slate-800">{m.instructions}</p>}
          <p className="mt-1 text-sm text-slate-600">Prescribed {formatDate(m.prescribedAt.slice(0, 10))}</p>
        </div>
        <Badge tone={STATUS[m.status].tone}>{STATUS[m.status].label}</Badge>
      </div>

      {m.frequencyType === 'scheduled' && total > 0 && (
        <div className="mt-4">
          <p className="text-xl font-semibold tabular-nums text-slate-900">
            {given} of {total} <span className="text-base font-normal text-slate-600">doses given</span>
          </p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={given} aria-label="Doses given">
            <div className="h-full rounded-full bg-brand-600" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1.5 text-sm text-slate-600">
            {remaining} still to come{missed > 0 && `, ${missed} missed`}
          </p>
        </div>
      )}
      {m.frequencyType === 'scheduled' && total === 0 && m.status === 'active' && (
        <p className="mt-4 text-sm text-slate-600">Your dose times will appear here once the pharmacist sets them.</p>
      )}
      {m.frequencyType === 'as_needed' && <p className="mt-4 text-sm text-slate-600">Take only when you need it, as the clinic explained.</p>}

      {upcomingDays.length > 0 && <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-100">{upcomingDays.map(renderDay)}</ul>}
      {pastDays.length > 0 && (
        <details className="mt-2 border-t border-slate-100 pt-2">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-brand-700">Earlier doses ({pastDays.length} {pastDays.length === 1 ? 'day' : 'days'})</summary>
          <ul className="divide-y divide-slate-100">{[...pastDays].reverse().map(renderDay)}</ul>
        </details>
      )}
    </article>
  );
}

export default function PortalMedicationsPage() {
  const { data, error } = usePortalData({ meds: '/patient/me/medications' });
  const meds = data?.meds.medications;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Medicines</h1>
        <p className="mt-1 text-sm text-slate-600">Times are Lagos time. Collect each dose at the clinic pharmacy.</p>
      </div>
      {error && <Alert>{error}</Alert>}
      {!data && !error && <Skeleton className="h-48 w-full rounded-xl" />}
      {meds && meds.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-300 px-6 py-10 text-center">
          <p className="font-medium text-slate-900">No medicines yet</p>
          <p className="mt-1 text-sm text-slate-600">When a doctor prescribes something, it shows here with its dose times.</p>
        </div>
      )}
      {meds?.filter((m) => m.status === 'active').map((m) => <Course key={`${m.prescribedAt}-${m.drugName}`} m={m} />)}
      {meds?.some((m) => m.status !== 'active') && (
        <>
          <h2 className="pt-4 text-sm font-semibold text-slate-900">Past medicines</h2>
          {meds
            .filter((m) => m.status !== 'active')
            .map((m) => (
              <Course key={`${m.prescribedAt}-${m.drugName}`} m={m} />
            ))}
        </>
      )}
    </div>
  );
}
