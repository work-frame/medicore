// The pharmacist's workspace.
//   Doses          one Lagos day at a time: due doses grouped by clock time, marked Given or Missed
//   Prescriptions  active courses; those still waiting for a dose schedule come first

import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { CaretLeft, CaretRight, MagnifyingGlass } from '@phosphor-icons/react';
import { api } from '../../lib/api.js';
import { formatDate, formatTime } from '../../lib/format.js';
import { addDays, lagosToday, toLagosLocal } from '../../lib/clinicTime.js';
import { filingName } from '../../lib/patients.js';
import { DOSE_STATUS, frequencyText } from '../../lib/prescriptions.js';
import { Alert, Badge, Button, PageHeader, Skeleton } from '../../components/ui.jsx';
import DoseActions from './DoseActions.jsx';

// Find a patient in the lists already on screen: every word typed must appear in the name,
// clinic, matric or staff number, or the drug. Runs in the browser only (no request, no audit entry).
function matches(find, patient, drugName) {
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = [patient.firstName, patient.otherNames, patient.surname, patient.clinicNumber, patient.matricNumber, patient.staffNumber, drugName]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return words.every((w) => text.includes(w));
}

function FindBox({ value, onChange }) {
  return (
    <div className="relative mb-4">
      <label htmlFor="pharmacy-find" className="sr-only">
        Find a patient or drug
      </label>
      <MagnifyingGlass size={20} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true" />
      <input
        id="pharmacy-find"
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Name, clinic number, matric number or drug"
        autoComplete="off"
        spellCheck={false}
        className="block min-h-11 w-full rounded-lg border border-slate-300 bg-white pl-10 pr-3 text-base text-slate-900 shadow-sm shadow-slate-900/5 placeholder:text-slate-500 focus:border-brand-600 focus:outline-none focus:ring-3 focus:ring-brand-600/20"
      />
    </div>
  );
}

function NoMatch({ find, onClear }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 px-6 py-10 text-center">
      <p className="font-medium text-slate-900">Nothing matches "{find}"</p>
      <p className="mt-1 text-sm text-slate-600">Check the spelling, or try the surname or clinic number alone.</p>
      <button type="button" onClick={onClear} className="mt-3 min-h-11 text-sm font-semibold text-brand-700 hover:underline hover:underline-offset-4">
        Show everyone
      </button>
    </div>
  );
}

function Tabs({ value, onChange, options, label }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex rounded-lg bg-slate-200/70 p-1">
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={value === key}
          onClick={() => onChange(key)}
          className={`min-h-9 whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors ${
            value === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

function ListSkeleton() {
  return (
    <div aria-hidden="true" className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      {[0, 1, 2].map((i) => (
        <div key={i} className="space-y-2 border-b border-slate-100 px-5 py-4 last:border-0">
          <Skeleton className="h-4 w-52" />
          <Skeleton className="h-3.5 w-36" />
        </div>
      ))}
    </div>
  );
}

function Empty({ title, children }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 px-6 py-12 text-center">
      <p className="font-medium text-slate-900">{title}</p>
      {children && <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">{children}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ doses for a day

function DosesTab({ date, status, setParam, find, setFind }) {
  const [answer, setAnswer] = useState({ key: null, doses: null, error: null });
  const [tick, setTick] = useState(0);
  const [notice, setNotice] = useState(null);
  const key = `${date}|${status}|${tick}`;
  const today = lagosToday();
  const now = toLagosLocal();

  useEffect(() => {
    let cancelled = false;
    api
      .get(`/doses?date=${date}&status=${status}`)
      .then((d) => !cancelled && setAnswer({ key, doses: d.doses, error: null }))
      .catch((err) => !cancelled && setAnswer({ key, doses: null, error: err.message }));
    return () => {
      cancelled = true;
    };
  }, [key, date, status]);

  const done = useCallback(async (message) => {
    setNotice(message);
    setTick((t) => t + 1);
  }, []);

  const loaded = answer.key?.startsWith(`${date}|${status}|`);
  const doses = loaded ? answer.doses : null;
  const shown = (doses ?? []).filter((d) => matches(find, d.patient, d.drugName));

  // Group by clock time so a 08:00 round is one block.
  const groups = [];
  for (const d of shown) {
    const t = formatTime(d.scheduledAt);
    if (!groups.length || groups.at(-1).time !== t) groups.push({ time: t, doses: [] });
    groups.at(-1).doses.push(d);
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap items-center gap-1">
          <Button variant="ghost" className="w-11 px-0" aria-label="Previous day" onClick={() => setParam('date', addDays(date, -1))}>
            <CaretLeft size={18} aria-hidden="true" />
          </Button>
          <input
            type="date"
            aria-label="Day"
            value={date}
            onChange={(e) => e.target.value && setParam('date', e.target.value)}
            className="min-h-11 w-40 rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-3 focus:ring-brand-600/20"
          />
          <Button variant="ghost" className="w-11 px-0" aria-label="Next day" onClick={() => setParam('date', addDays(date, 1))}>
            <CaretRight size={18} aria-hidden="true" />
          </Button>
          {date !== today && (
            <Button variant="ghost" onClick={() => setParam('date', today)}>
              Today
            </Button>
          )}
        </div>
        <Tabs
          label="Dose status"
          value={status}
          onChange={(v) => setParam('status', v)}
          options={[
            ['scheduled', 'Due'],
            ['given', 'Given'],
            ['missed', 'Missed'],
          ]}
        />
      </div>

      {notice && (
        <div className="mb-3">
          <Alert tone="success">{notice}</Alert>
        </div>
      )}
      {answer.error && loaded && <Alert>{answer.error}</Alert>}

      {!loaded ? (
        <ListSkeleton />
      ) : doses && doses.length > 0 && shown.length === 0 ? (
        <NoMatch find={find} onClear={() => setFind('')} />
      ) : doses && doses.length === 0 ? (
        <Empty title={status === 'scheduled' ? `No doses due ${date === today ? 'today' : `on ${formatDate(date)}`}` : `No ${DOSE_STATUS[status].label.toLowerCase()} doses on ${formatDate(date)}`}>
          {status === 'scheduled' && 'Doses appear here once a prescription has a schedule.'}
        </Empty>
      ) : (
        <div className={`space-y-5 ${answer.key !== key ? 'opacity-70' : ''}`}>
          {groups.map((g) => (
            <section key={g.time}>
              <h2 className="mb-2 text-sm font-semibold tabular-nums text-slate-900">
                {g.time} <span className="font-normal text-slate-600">({g.doses.length})</span>
              </h2>
              <ul className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm shadow-slate-900/5">
                {g.doses.map((d) => {
                  const overdue = d.status === 'scheduled' && toLagosLocal(d.scheduledAt) < now;
                  return (
                    <li key={d.id} className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3.5 last:border-0 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900">
                          {d.drugName} <span className="font-normal text-slate-700">{d.dose}</span>
                          {overdue && (
                            <span className="ml-2 align-middle">
                              <Badge tone="warning">Overdue</Badge>
                            </span>
                          )}
                        </p>
                        <p className="text-sm text-slate-700">
                          {filingName(d.patient)} <span className="font-mono text-slate-600">{d.patient.clinicNumber}</span>
                        </p>
                        {d.instructions && <p className="text-sm text-slate-600">{d.instructions}</p>}
                        <Link to={`/staff/prescriptions/${d.prescriptionId}`} className="text-sm font-medium text-brand-700 hover:underline hover:underline-offset-4">
                          Full schedule
                        </Link>
                      </div>
                      {d.status === 'scheduled' ? (
                        <DoseActions dose={d} label={`${d.drugName} for ${d.patient.firstName} ${d.patient.surname}`} onDone={done} />
                      ) : (
                        <Badge tone={DOSE_STATUS[d.status].tone}>
                          {DOSE_STATUS[d.status].label} {d.resolvedAt && formatTime(d.resolvedAt)}
                        </Badge>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ active prescriptions

function PrescriptionsTab({ find, setFind }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get('/prescriptions?status=active')
      .then((d) => !cancelled && setData(d.prescriptions))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <ListSkeleton />;
  if (data.length === 0) return <Empty title="No active prescriptions">Prescriptions appear here when a doctor writes one.</Empty>;

  const needsSchedule = (p) => p.frequencyType === 'scheduled' && p.progress.total === 0;
  const sorted = [...data]
    .filter((p) => matches(find, p.patient, p.drugName))
    .sort((a, b) => Number(needsSchedule(b)) - Number(needsSchedule(a)));
  const waiting = sorted.filter(needsSchedule).length; // only what the search shows

  return (
    <div>
      {waiting > 0 && (
        <div className="mb-3">
          <Alert tone="info">
            {waiting} {waiting === 1 ? 'prescription needs' : 'prescriptions need'} a dose schedule.
          </Alert>
        </div>
      )}
      {sorted.length === 0 && <NoMatch find={find} onClear={() => setFind('')} />}
      <ul className={`overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm shadow-slate-900/5 ${sorted.length ? '' : 'hidden'}`}>
        {sorted.map((p) => (
          <li key={p.id} className="border-b border-slate-100 last:border-0">
            <Link
              to={`/staff/prescriptions/${p.id}`}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3.5 hover:bg-slate-50 sm:px-5"
            >
              <div className="min-w-0">
                <p className="font-semibold text-slate-900">
                  {p.drugName} <span className="font-normal text-slate-700">{p.dose}</span>
                </p>
                <p className="truncate text-sm text-slate-700">
                  {filingName(p.patient)} <span className="font-mono text-slate-600">{p.patient.clinicNumber}</span>
                </p>
                <p className="text-sm text-slate-600">{frequencyText(p)}</p>
              </div>
              <div className="flex items-center gap-2">
                {needsSchedule(p) ? (
                  <Badge tone="warning">Needs schedule</Badge>
                ) : p.frequencyType === 'scheduled' ? (
                  <span className="text-sm tabular-nums text-slate-700">
                    {p.progress.given} of {p.progress.total} given
                  </span>
                ) : (
                  <Badge>As needed</Badge>
                )}
                <CaretRight size={16} className="text-slate-400" aria-hidden="true" />
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ------------------------------------------------------------------ page

export default function PharmacyPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'prescriptions' ? 'prescriptions' : 'doses';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(params.get('date') ?? '') ? params.get('date') : lagosToday();
  const status = ['scheduled', 'given', 'missed'].includes(params.get('status')) ? params.get('status') : 'scheduled';
  // Kept when switching tabs, so a student found under Prescriptions is still found under Doses.
  const [find, setFind] = useState('');

  const setParam = (name, value) => {
    const next = new URLSearchParams(params);
    next.set(name, value);
    setParams(next, { replace: true });
  };

  return (
    <section>
      <PageHeader title="Pharmacy" description="Give doses on time and schedule new prescriptions." />
      <div className="mb-5">
        <Tabs
          label="Pharmacy view"
          value={tab}
          onChange={(v) => setParam('tab', v)}
          options={[
            ['doses', 'Doses'],
            ['prescriptions', 'Prescriptions'],
          ]}
        />
      </div>
      <FindBox value={find} onChange={setFind} />
      {tab === 'doses' ? (
        <DosesTab date={date} status={status} setParam={setParam} find={find} setFind={setFind} />
      ) : (
        <PrescriptionsTab find={find} setFind={setFind} />
      )}
    </section>
  );
}
