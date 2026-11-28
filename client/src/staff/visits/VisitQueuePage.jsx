// The visit queue (FR-VIS-02). Any staff member.
// "Open now" is the live queue, oldest first, refreshed every 30 seconds while the tab is visible.
// "Today" shows every visit checked in today, including completed and cancelled ones.
// Nurses start on "Needs vitals" and doctors on "Waiting for doctor", the rows they act on.

import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ArrowClockwise, CaretRight, CheckCircle, Circle } from '@phosphor-icons/react';
import { api } from '../../lib/api.js';
import { formatTime, formatWaited } from '../../lib/format.js';
import { filingName, VISIT_STATUS_LABELS } from '../../lib/patients.js';
import { useStaffAuth } from '../../auth/staffAuthContext.js';
import { Alert, Badge, Button, PageHeader, Skeleton } from '../../components/ui.jsx';

const POLL_MS = 30_000;
const VISIT_TONES = { open: 'brand', completed: 'success', cancelled: 'neutral' };

const FILTERS = {
  all: { label: 'All open', test: () => true },
  vitals: { label: 'Needs vitals', test: (v) => v.vitalsCount === 0 },
  doctor: { label: 'Waiting for doctor', test: (v) => !v.hasConsultation },
};

function defaultFilter(role) {
  if (role === 'nurse') return 'vitals';
  if (role === 'doctor') return 'doctor';
  return 'all';
}

function Step({ done, label }) {
  return (
    <span className={`inline-flex items-center gap-1 text-sm ${done ? 'text-emerald-700' : 'text-slate-500'}`}>
      {done ? <CheckCircle size={16} weight="fill" aria-hidden="true" /> : <Circle size={16} aria-hidden="true" />}
      {label}
      <span className="sr-only">{done ? 'done' : 'not yet'}</span>
    </span>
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

export default function VisitQueuePage() {
  const { staff } = useStaffAuth();
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'today' ? 'today' : 'open';
  const filter = FILTERS[params.get('show')] ? params.get('show') : defaultFilter(staff.role);

  const [answer, setAnswer] = useState({ key: null, data: null, error: null, at: null });
  const [tick, setTick] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const key = `${view}|${tick}`;
  const loading = answer.key !== key;

  // Refresh on a timer, but only while someone can see the page.
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') setTick((t) => t + 1);
    }, POLL_MS);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const path = view === 'today' ? '/visits?date=today' : '/visits?status=open';
    api
      .get(path)
      .then((data) => {
        if (cancelled) return;
        setAnswer({ key, data, error: null, at: new Date().toISOString() });
        setNow(Date.now());
      })
      .catch((err) => !cancelled && setAnswer((a) => ({ ...a, key, error: err.message })));
    return () => {
      cancelled = true;
    };
  }, [key, view]);

  const setParam = (name, value) => {
    const next = new URLSearchParams(params);
    next.set(name, value);
    setParams(next, { replace: true });
  };

  // Rows from a different view must not show under this one while it loads.
  const sameView = answer.key?.startsWith(`${view}|`);
  const all = sameView ? (answer.data?.visits ?? []) : [];
  const rows = view === 'open' ? all.filter(FILTERS[filter].test) : all;
  const counts = Object.fromEntries(Object.entries(FILTERS).map(([k, f]) => [k, all.filter(f.test).length]));

  return (
    <section>
      <PageHeader
        title="Visits"
        description={view === 'open' ? 'Patients checked in and not yet seen off, oldest first.' : 'Everyone checked in today.'}
        actions={
          <>
            {answer.at && sameView && (
              <span className="text-sm text-slate-600" aria-live="polite">
                Updated {formatTime(answer.at)}
              </span>
            )}
            <Button variant="secondary" onClick={() => setTick((t) => t + 1)} loading={loading && sameView}>
              {!(loading && sameView) && <ArrowClockwise size={18} aria-hidden="true" />}
              Refresh
            </Button>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs label="Which visits" value={view} onChange={(v) => setParam('view', v)} options={[['open', 'Open now'], ['today', 'Today']]} />
        {view === 'open' && (
          <Tabs
            label="Filter"
            value={filter}
            onChange={(v) => setParam('show', v)}
            options={Object.entries(FILTERS).map(([k, f]) => [k, sameView && answer.data ? `${f.label} (${counts[k]})` : f.label])}
          />
        )}
      </div>

      {answer.error && sameView && <Alert>{answer.error}</Alert>}
      {answer.data?.truncated && sameView && (
        <div className="mb-3">
          <Alert tone="info">Showing the first {all.length} of {answer.data.total}. Close finished visits to shorten the queue.</Alert>
        </div>
      )}

      {!sameView || (!answer.data && !answer.error) ? (
        <div aria-hidden="true" className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-4 border-b border-slate-100 px-5 py-4 last:border-0">
              <Skeleton className="h-4 w-14" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-48" />
                <Skeleton className="h-3.5 w-32" />
              </div>
            </div>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 px-6 py-12 text-center">
          <p className="font-medium text-slate-900">
            {view === 'today' ? 'No one checked in today yet' : all.length ? `No one under "${FILTERS[filter].label}"` : 'The queue is empty'}
          </p>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">
            {view === 'open' && all.length
              ? `${all.length} open ${all.length === 1 ? 'visit is' : 'visits are'} under "All open".`
              : 'Patients appear here when reception checks them in.'}
          </p>
        </div>
      ) : (
        <ul className={`overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm shadow-slate-900/5 ${loading ? 'opacity-70' : ''}`}>
          {rows.map((v) => (
            <li key={v.id} className="border-b border-slate-100 last:border-0">
              <Link
                to={`/staff/visits/${v.id}`}
                className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3.5 transition-colors hover:bg-slate-50 sm:px-5"
              >
                <div className="w-16 text-sm">
                  <p className="font-semibold tabular-nums text-slate-900">{formatTime(v.checkedInAt)}</p>
                  {v.status === 'open' && <p className="text-slate-600">{formatWaited(v.checkedInAt, now)}</p>}
                </div>
                <div className="min-w-0">
                  <p className="truncate font-semibold text-slate-900">{filingName(v.patient)}</p>
                  <p className="truncate font-mono text-sm text-slate-600">{v.patient.clinicNumber}</p>
                  <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                    {v.status === 'open' ? (
                      <>
                        <Step done={v.vitalsCount > 0} label="Vitals" />
                        <Step done={v.hasConsultation} label="Consultation" />
                      </>
                    ) : (
                      <Badge tone={VISIT_TONES[v.status]}>{VISIT_STATUS_LABELS[v.status]}</Badge>
                    )}
                  </div>
                </div>
                <CaretRight size={18} className="text-slate-400" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
