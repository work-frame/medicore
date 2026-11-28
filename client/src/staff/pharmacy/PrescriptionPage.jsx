// One prescription with its dose schedule. Pharmacist, doctor, nurse can view.
// Pharmacist: build the schedule (FR-RX-02), mark or move doses, complete the course.
// The student sees the same schedule in their portal as "6 of 10 doses".

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, CheckCircle } from '@phosphor-icons/react';
import { api } from '../../lib/api.js';
import { formatDate, formatTime } from '../../lib/format.js';
import { buildSchedule, DEFAULT_TIMES, lagosToday, toLagosLocal } from '../../lib/clinicTime.js';
import { fullName } from '../../lib/patients.js';
import { DOSE_STATUS, frequencyText, maxDoses, RX_STATUS } from '../../lib/prescriptions.js';
import { useStaffAuth } from '../../auth/staffAuthContext.js';
import { Alert, Badge, Button, Field, PageHeader, Panel, Skeleton } from '../../components/ui.jsx';
import DoseActions from './DoseActions.jsx';

function Back({ isPharmacist, visitId }) {
  const to = isPharmacist ? '/staff/pharmacy?tab=prescriptions' : `/staff/visits/${visitId}`;
  return (
    <Link to={to} className="mb-3 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900">
      <ArrowLeft size={16} aria-hidden="true" />
      {isPharmacist ? 'Pharmacy' : 'Visit'}
    </Link>
  );
}

function Progress({ progress }) {
  const pct = progress.total ? Math.round((progress.given / progress.total) * 100) : 0;
  return (
    <div>
      <p className="text-2xl font-semibold tabular-nums text-slate-900">
        {progress.given} of {progress.total} <span className="text-base font-normal text-slate-600">doses given</span>
      </p>
      <div
        className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-valuenow={progress.given}
        aria-label="Doses given"
      >
        <div className="h-full rounded-full bg-brand-600 transition-[width] duration-300" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-sm text-slate-600">
        {progress.remaining} still due
        {progress.missed > 0 && `, ${progress.missed} missed`}
      </p>
    </div>
  );
}

function ScheduleBuilder({ prescription, existing, onSaved }) {
  const count = maxDoses(prescription) - existing;
  const [startDate, setStartDate] = useState(lagosToday());
  const [times, setTimes] = useState(() => DEFAULT_TIMES[prescription.timesPerDay] ?? ['08:00']);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const slots = useMemo(() => buildSchedule({ startDate, times, count }), [startDate, times, count]);
  const duplicateTimes = new Set(times).size !== times.length;

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await api.post(`/prescriptions/${prescription.id}/doses`, { times: slots });
      await onSaved(`${slots.length} doses scheduled.`);
    } catch (err) {
      const detail = Array.isArray(err.details) ? err.details[0]?.message : null;
      setError(detail ?? err.message);
      setSaving(false);
    }
  }

  const byDay = slots.reduce((acc, s) => {
    const d = s.slice(0, 10);
    (acc[d] ??= []).push(s.slice(11));
    return acc;
  }, {});

  return (
    <Panel title="Set the dose schedule">
      <div className="space-y-5 p-4 sm:p-5">
        <p className="text-sm text-slate-700">
          {existing > 0 ? `${existing} doses are already scheduled. ` : ''}
          This adds {count} {count === 1 ? 'dose' : 'doses'}. Times already past today are skipped, so the course still gets every dose.
        </p>
        <Field label="First day" name="startDate" type="date" min={lagosToday()} value={startDate} onChange={(e) => setStartDate(e.target.value)} className="sm:max-w-xs" />
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-slate-800">Times each day (Lagos)</legend>
          <div className="flex flex-wrap gap-2">
            {times.map((t, i) => (
              <input
                key={i}
                type="time"
                aria-label={`Dose time ${i + 1}`}
                value={t}
                onChange={(e) => setTimes((ts) => ts.map((x, j) => (j === i ? e.target.value : x)))}
                className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-base tabular-nums text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-3 focus:ring-brand-600/20"
              />
            ))}
          </div>
          {duplicateTimes && <p className="mt-1.5 text-sm text-red-700">Two dose times are the same. Change one.</p>}
        </fieldset>

        {slots.length > 0 && (
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-sm font-medium text-slate-900">
              {slots.length} doses, {formatDate(slots[0].slice(0, 10))} {slots[0].slice(11)} to {formatDate(slots.at(-1).slice(0, 10))}{' '}
              {slots.at(-1).slice(11)}
            </p>
            <ul className="mt-2 grid gap-x-6 gap-y-1 text-sm text-slate-700 sm:grid-cols-2">
              {Object.entries(byDay).map(([day, ts]) => (
                <li key={day} className="flex gap-3">
                  <span className="w-24 shrink-0 text-slate-600">{formatDate(day)}</span>
                  <span className="tabular-nums">{ts.join(', ')}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <Alert>{error}</Alert>
        <Button onClick={save} loading={saving} disabled={!slots.length || duplicateTimes || slots.length !== count}>
          Save schedule
        </Button>
      </div>
    </Panel>
  );
}

function DoseList({ doses, isPharmacist, active, label, onChanged }) {
  const today = lagosToday();
  const now = toLagosLocal();
  const days = doses.reduce((acc, d) => {
    const day = toLagosLocal(d.scheduledAt).slice(0, 10);
    (acc[day] ??= []).push(d);
    return acc;
  }, {});

  // Open today's doses, or else the first day that still has doses due.
  const firstPending = Object.keys(days).find((k) => days[k].some((d) => d.status === 'scheduled'));

  return (
    <Panel title="Doses">
      <div className="divide-y divide-slate-100">
        {Object.entries(days).map(([day, list]) => {
          return (
            <details key={day} open={day === today || day === firstPending} className="group">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2.5 hover:bg-slate-50 sm:px-5">
                <span className="font-medium text-slate-900">
                  {day === today ? 'Today' : formatDate(day)}
                </span>
                <span className="text-sm text-slate-600">
                  {list.filter((d) => d.status === 'given').length} of {list.filter((d) => d.status !== 'cancelled').length} given
                </span>
              </summary>
              <ul className="space-y-0 pb-2">
                {list.map((d) => (
                  <li key={d.id} className="flex flex-col gap-2 px-4 py-2 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                    <div className="flex items-center gap-3">
                      <span className="w-12 font-semibold tabular-nums text-slate-900">{formatTime(d.scheduledAt)}</span>
                      <Badge tone={d.status === 'scheduled' && toLagosLocal(d.scheduledAt) < now ? 'warning' : DOSE_STATUS[d.status].tone}>
                        {d.status === 'scheduled' && toLagosLocal(d.scheduledAt) < now ? 'Overdue' : DOSE_STATUS[d.status].label}
                      </Badge>
                    </div>
                    {isPharmacist && active && d.status === 'scheduled' && (
                      <DoseActions dose={d} label={`${label} at ${formatTime(d.scheduledAt)}`} onDone={onChanged} allowMove />
                    )}
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
      </div>
    </Panel>
  );
}

export default function PrescriptionPage() {
  const { id } = useParams();
  const { staff } = useStaffAuth();
  const isPharmacist = staff.role === 'pharmacist';
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [notice, setNotice] = useState(null);
  const [version, setVersion] = useState(0);
  const [completing, setCompleting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get(`/prescriptions/${id}`)
      .then((d) => !cancelled && setData(d))
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 404) setNotFound(true);
        else setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const changed = useCallback(
    async (message) => {
      setNotice(message);
      setError(null);
      try {
        setData(await api.get(`/prescriptions/${id}`));
        setVersion((v) => v + 1);
      } catch (err) {
        setError(err.message);
      }
    },
    [id]
  );

  async function completeCourse() {
    setCompleting(true);
    setError(null);
    try {
      await api.post(`/prescriptions/${id}/complete`);
      await changed('Course completed.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err.message);
    } finally {
      setCompleting(false);
    }
  }

  if (notFound) {
    return (
      <section>
        <Back isPharmacist={isPharmacist} />
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
          <p className="font-medium text-slate-900">Prescription not found</p>
        </div>
      </section>
    );
  }
  if (!data) {
    return (
      <section>
        {error ? (
          <Alert>{error}</Alert>
        ) : (
          <div aria-hidden="true" className="space-y-4">
            <Skeleton className="h-9 w-64" />
            <Skeleton className="h-32 w-full rounded-xl" />
          </div>
        )}
      </section>
    );
  }

  const { prescription: p, patient, doses, progress } = data;
  const active = p.status === 'active';
  const scheduled = p.frequencyType === 'scheduled';
  const canSchedule = isPharmacist && active && scheduled && progress.total < maxDoses(p);
  const canComplete = isPharmacist && active && progress.remaining === 0 && (!scheduled || progress.total > 0);

  return (
    <section className="space-y-6">
      <PageHeader
        back={<Back isPharmacist={isPharmacist} visitId={p.visitId} />}
        title={
          <span>
            {p.drugName} <span className="font-normal text-slate-600">{p.dose}</span>
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Link to={`/staff/patients/${patient.id}`} className="font-medium text-slate-900 hover:underline hover:underline-offset-4">
              {fullName(patient)}
            </Link>
            <span className="font-mono">{patient.clinicNumber}</span>
            <Badge tone={RX_STATUS[p.status].tone}>{RX_STATUS[p.status].label}</Badge>
          </span>
        }
      />

      {notice && <Alert tone="success">{notice}</Alert>}
      {error && <Alert>{error}</Alert>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:items-start">
        <Panel title="Course">
          <div className="space-y-4 p-4 sm:p-5">
            <div>
              <p className="text-slate-900">{frequencyText(p)}</p>
              {p.instructions && <p className="mt-1 text-sm text-slate-700">{p.instructions}</p>}
              {p.endReason && <p className="mt-1 text-sm text-slate-600">Stopped: {p.endReason}</p>}
            </div>
            {scheduled && progress.total > 0 && <Progress progress={progress} />}
            {scheduled && progress.total === 0 && active && (
              <p className="text-sm text-slate-600">{isPharmacist ? 'No schedule yet. Set it to start the course.' : 'The pharmacist has not set a schedule yet.'}</p>
            )}
            {!scheduled && <p className="text-sm text-slate-600">Taken as needed, so there is no dose schedule.</p>}
            {canComplete && (
              <div className="border-t border-slate-100 pt-4">
                <Button onClick={completeCourse} loading={completing}>
                  <CheckCircle size={18} aria-hidden="true" />
                  Complete course
                </Button>
                <p className="mt-2 text-sm text-slate-600">Every dose is recorded. Completing marks the course finished for the student too.</p>
              </div>
            )}
          </div>
        </Panel>

        <div className="space-y-6">
          {canSchedule && <ScheduleBuilder key={version} prescription={p} existing={progress.total} onSaved={changed} />}
          {doses.length > 0 && (
            <DoseList key={`d-${version}`} doses={doses} isPharmacist={isPharmacist} active={active} label={p.drugName} onChanged={changed} />
          )}
        </div>
      </div>
    </section>
  );
}
