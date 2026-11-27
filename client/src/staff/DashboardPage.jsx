// Today's numbers (FR-DASH-01). Counts only; every staff role sees the same.
// Grouped the way the clinic works: patients moving through today, then treatment and bookings.

import { useCallback, useEffect, useState } from 'react';
import {
  ArrowClockwise,
  CalendarCheck,
  ClipboardText,
  DoorOpen,
  Pill,
  Stethoscope,
  UsersThree,
} from '@phosphor-icons/react';
import { api } from '../lib/api.js';
import { formatDate, formatTime } from '../lib/format.js';
import { Alert, Button, Skeleton } from '../components/ui.jsx';
import { useStaffAuth } from '../auth/staffAuthContext.js';

const GROUPS = [
  {
    title: 'Patient flow today',
    cards: [
      { key: 'pendingConsultations', label: 'Waiting for a doctor', icon: Stethoscope, featured: true },
      { key: 'openVisits', label: 'Open visits', icon: DoorOpen },
      { key: 'todaysVisits', label: "Today's visits", icon: UsersThree },
    ],
  },
  {
    title: 'Treatment and bookings',
    cards: [
      { key: 'activeTreatments', label: 'Active treatments', icon: ClipboardText },
      { key: 'dosesDueToday', label: 'Doses due today', icon: Pill },
      { key: 'todaysAppointments', label: "Today's appointments", icon: CalendarCheck },
    ],
  },
];

function greeting() {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', hour: 'numeric', hourCycle: 'h23' }).format(new Date())
  );
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function StatCard({ label, value, icon: Icon, featured, loading }) {
  if (featured) {
    return (
      <li className="relative overflow-hidden rounded-xl bg-brand-700 p-5 text-white shadow-sm shadow-brand-900/20 col-span-2 lg:col-span-1 lg:row-span-2 lg:flex lg:flex-col lg:justify-between lg:p-6">
        <div className="flex items-center gap-2 text-sm font-medium text-brand-100">
          <Icon size={20} weight="duotone" aria-hidden="true" />
          {label}
        </div>
        {loading ? (
          <Skeleton className="mt-4 h-12 w-20 bg-white/20" />
        ) : (
          <p className="mt-4 text-5xl font-semibold tabular-nums tracking-tight lg:text-6xl">{value}</p>
        )}
      </li>
    );
  }
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-900/5 sm:flex-row sm:items-center sm:gap-4 sm:p-5">
      <span className="flex h-10 w-10 shrink-0 sm:h-11 sm:w-11 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
        <Icon size={22} weight="duotone" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="text-sm text-slate-600">{label}</p>
        {loading ? (
          <Skeleton className="mt-1.5 h-7 w-12" />
        ) : (
          <p className="text-2xl font-semibold tabular-nums tracking-tight text-slate-900">{value}</p>
        )}
      </div>
    </li>
  );
}

export default function DashboardPage() {
  const { staff } = useStaffAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.get('/dashboard'));
      setUpdatedAt(new Date().toISOString());
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  // First load. If the page closes before the answer arrives, the result is ignored.
  useEffect(() => {
    let cancelled = false;
    api
      .get('/dashboard')
      .then((d) => {
        if (cancelled) return;
        setData(d);
        setUpdatedAt(new Date().toISOString());
      })
      .catch((err) => !cancelled && setError(err.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const showSkeleton = loading && !data;

  return (
    <section>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-slate-600">{data ? formatDate(data.date) : 'Today'}, Lagos time</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
            {greeting()}, {staff.firstName}
          </h1>
        </div>
        <div className="flex items-center gap-3">
          {updatedAt && (
            <p className="text-sm text-slate-600" aria-live="polite">
              Updated {formatTime(updatedAt)}
            </p>
          )}
          <Button variant="secondary" onClick={refresh} loading={loading && Boolean(data)}>
            {!(loading && data) && <ArrowClockwise size={18} aria-hidden="true" />}
            Refresh
          </Button>
        </div>
      </header>

      {error && (
        <div className="mt-6">
          <Alert>
            <p>{error}</p>
            {!data && (
              <button type="button" onClick={refresh} className="mt-1 font-semibold underline underline-offset-4">
                Try again
              </button>
            )}
          </Alert>
        </div>
      )}

      {(data || showSkeleton) && (
        <div className="mt-8 space-y-8" aria-busy={showSkeleton || undefined}>
          {GROUPS.map((group, gi) => (
            <div key={group.title}>
              <h2 className="text-sm font-semibold text-slate-900">{group.title}</h2>
              <ul
                className={`mt-3 grid grid-cols-2 gap-3 sm:gap-4 ${
                  gi === 0 ? 'lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:grid-rows-2' : '[&>li:last-child]:col-span-2 lg:grid-cols-3 lg:[&>li:last-child]:col-span-1'
                }`}
              >
                {group.cards.map((card) => (
                  <StatCard key={card.key} {...card} value={data?.[card.key]} loading={showSkeleton} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
