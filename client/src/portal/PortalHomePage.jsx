// Student home: the next dose first, then today's doses, a current excuse slip,
// the next appointment and, for freshers, registration progress.

import { Link } from 'react-router';
import { CalendarBlank, CaretRight, FileText, ListChecks, Pill } from '@phosphor-icons/react';
import { usePatientAuth } from '../auth/patientAuthContext.js';
import { formatDate, formatDateTime, formatTime } from '../lib/format.js';
import { lagosToday, toLagosLocal } from '../lib/clinicTime.js';
import { Alert, Badge, Panel, Skeleton } from '../components/ui.jsx';
import { allDoses, dayLabel, doseState, nextDose } from './doses.js';
import { usePortalData } from './usePortalData.js';

const PATHS = {
  meds: '/patient/me/medications',
  slips: '/patient/me/excuse-slips',
  appts: '/patient/me/appointments',
  reg: '/patient/me/registration-progress',
};

function SectionLink({ to, icon: Icon, title, children }) {
  return (
    <Link to={to} className="flex items-center gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-900/5 hover:bg-slate-50">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
        <Icon size={22} weight="duotone" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-slate-900">{title}</p>
        <div className="text-sm text-slate-600">{children}</div>
      </div>
      <CaretRight size={18} className="shrink-0 text-slate-400" aria-hidden="true" />
    </Link>
  );
}

export default function PortalHomePage() {
  const { patient } = usePatientAuth();
  const { data, error } = usePortalData(PATHS);

  if (error) return <Alert>{error}</Alert>;

  const now = toLagosLocal();
  const today = lagosToday();
  const doses = data ? allDoses(data.meds.medications.filter((m) => m.status === 'active')) : [];
  const next = nextDose(doses, now);
  const todays = doses.filter((d) => d.local.startsWith(today) && d.status !== 'cancelled');
  const currentSlip = data?.slips.slips.find((s) => s.status === 'current');
  const upcomingAppt = data?.appts.appointments
    .filter((a) => a.status === 'scheduled' && new Date(a.scheduledAt) > new Date())
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))[0];
  const reg = data?.reg;
  const active = data?.meds.medications.filter((m) => m.status === 'active') ?? [];
  const activeCount = active.length;
  const awaitingSchedule = active.some((m) => m.frequencyType === 'scheduled' && m.progress.total === 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Hello, {patient.firstName}</h1>
        <p className="mt-1 font-mono text-sm text-slate-600">{patient.matricNumber ?? patient.clinicNumber}</p>
      </div>

      {!data ? (
        <div aria-hidden="true" className="space-y-4">
          <Skeleton className="h-36 w-full rounded-xl" />
          <Skeleton className="h-20 w-full rounded-xl" />
          <Skeleton className="h-20 w-full rounded-xl" />
        </div>
      ) : (
        <>
          {next ? (
            <section className="rounded-xl bg-brand-700 p-5 text-white shadow-sm shadow-brand-900/20">
              <p className="text-sm font-medium text-brand-100">{next.local <= now ? 'Dose due now' : 'Next dose'}</p>
              <p className="mt-2 text-2xl font-semibold tracking-tight">
                {next.medication.drugName} <span className="font-normal text-brand-100">{next.medication.dose}</span>
              </p>
              <p className="mt-1 text-lg tabular-nums">
                {dayLabel(next.local.slice(0, 10), today)}, {next.local.slice(11)}
              </p>
              {next.medication.instructions && <p className="mt-2 text-sm text-brand-100">{next.medication.instructions}</p>}
              <p className="mt-3 text-sm text-brand-100">Collect each dose at the clinic pharmacy.</p>
            </section>
          ) : (
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="font-medium text-slate-900">No doses coming up</p>
              <p className="mt-1 text-sm text-slate-600">
                {awaitingSchedule
                  ? 'The pharmacist has not set your dose times yet. Check back soon.'
                  : activeCount
                    ? 'Every dose so far is recorded. See Medicines for the details.'
                    : 'When a doctor prescribes medicine, your dose times appear here.'}
              </p>
            </section>
          )}

          {todays.length > 0 && (
            <Panel title="Today">
              <ul className="divide-y divide-slate-100">
                {todays.map((d) => {
                  const state = doseState(d, now);
                  return (
                    <li key={`${d.medication.prescribedAt}-${d.scheduledAt}`} className="flex items-center justify-between gap-3 px-4 py-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <span className="w-12 shrink-0 font-semibold tabular-nums text-slate-900">{formatTime(d.scheduledAt)}</span>
                        <span className="min-w-0 break-words text-slate-800">
                          {d.medication.drugName} {d.medication.dose}
                        </span>
                      </div>
                      <Badge tone={state.tone}>{state.label}</Badge>
                    </li>
                  );
                })}
              </ul>
            </Panel>
          )}

          <div className="space-y-3">
            <SectionLink to="/portal/medications" icon={Pill} title="Medicines">
              {activeCount ? `${activeCount} active ${activeCount === 1 ? 'course' : 'courses'}` : 'No active medicine'}
            </SectionLink>
            <SectionLink to="/portal/slips" icon={FileText} title="Excuse slips">
              {currentSlip ? `Valid until ${formatDate(currentSlip.endsOn)}. Tap to show your lecturer.` : 'No slip valid today'}
            </SectionLink>
            <SectionLink to="/portal/appointments" icon={CalendarBlank} title="Appointments">
              {upcomingAppt ? `Next: ${formatDateTime(upcomingAppt.scheduledAt)}` : 'No upcoming appointment'}
            </SectionLink>
            {reg && reg.total > 0 && (
              <SectionLink to="/portal/registration" icon={ListChecks} title="Clinic registration">
                {reg.completed === reg.total ? 'All steps done' : `${reg.completed} of ${reg.total} steps done`}
              </SectionLink>
            )}
          </div>
        </>
      )}
    </div>
  );
}
