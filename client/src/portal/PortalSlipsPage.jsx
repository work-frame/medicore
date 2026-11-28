// Excuse slips (FR-EXC-02), built to be shown to a lecturer on the student's phone.
// Only approved fields: name, matric and clinic number, dates, issuing doctor, reference code.
// No diagnosis. Revoked slips never reach this page. A live clock on each slip shows the
// lecturer it is the real page, not a screenshot.

import { useEffect, useState } from 'react';
import { SealCheck } from '@phosphor-icons/react';
import { formatDate, formatDateTime } from '../lib/format.js';
import { Alert, Badge, Skeleton } from '../components/ui.jsx';
import { usePortalData } from './usePortalData.js';

const STATUS = {
  current: { label: 'Valid today', tone: 'success' },
  upcoming: { label: 'Starts later', tone: 'warning' },
  ended: { label: 'Ended', tone: 'neutral' },
};

function days(a, b) {
  return Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000) + 1;
}

function LiveClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const text = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(now);
  return (
    <p className="flex items-center gap-2 text-sm text-slate-600">
      <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60 motion-reduce:hidden" />
        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
      </span>
      Live page, {text}
    </p>
  );
}

function Slip({ s }) {
  const n = days(s.startsOn, s.endsOn);
  const current = s.status === 'current';
  return (
    <article
      className={`overflow-hidden rounded-xl border bg-white shadow-sm shadow-slate-900/5 ${current ? 'border-brand-600 ring-1 ring-brand-600' : 'border-slate-200'}`}
    >
      <div className={`flex items-center justify-between gap-3 px-4 py-3 sm:px-5 ${current ? 'bg-brand-700 text-white' : 'bg-slate-50 text-slate-800'}`}>
        <p className="flex items-center gap-2 text-sm font-semibold">
          <SealCheck size={20} weight="fill" aria-hidden="true" />
          McPherson University Clinic
        </p>
        <span className={`shrink-0 whitespace-nowrap ${current ? 'rounded-md bg-white/15 px-2 py-0.5 text-xs font-medium' : ''}`}>
          {current ? 'Valid today' : <Badge tone={STATUS[s.status].tone}>{STATUS[s.status].label}</Badge>}
        </span>
      </div>
      <div className="space-y-4 p-4 sm:p-5">
        <div>
          <p className="text-sm text-slate-600">Medical excuse for</p>
          <p className="text-xl font-semibold text-slate-900">{s.patientName}</p>
          <p className="mt-0.5 font-mono text-sm text-slate-700">
            {s.matricNumber ?? 'No matric number yet'}
          </p>
          <p className="font-mono text-sm text-slate-600">{s.clinicNumber}</p>
        </div>
        <div>
          <p className="text-sm text-slate-600">Excused from classes</p>
          <p className="text-lg font-semibold text-slate-900">
            {n === 1 ? formatDate(s.startsOn) : `${formatDate(s.startsOn)} to ${formatDate(s.endsOn)}`}
          </p>
          <p className="text-sm text-slate-600">{n === 1 ? '1 day' : `${n} days, both dates included`}</p>
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <div>
            <dt className="text-slate-600">Issued by</dt>
            <dd className="font-medium text-slate-900">{s.issuedBy}</dd>
          </div>
          <div>
            <dt className="text-slate-600">Issued</dt>
            <dd className="font-medium text-slate-900">{formatDateTime(s.issuedAt)}</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-slate-600">Reference</dt>
            <dd className="font-mono text-lg font-semibold tracking-wide text-slate-900">{s.referenceCode}</dd>
          </div>
        </dl>
        <div className="border-t border-slate-100 pt-3">
          {current && <LiveClock />}
          <p className="mt-1 text-sm text-slate-600">To confirm this slip, contact the clinic and quote the reference.</p>
        </div>
      </div>
    </article>
  );
}

export default function PortalSlipsPage() {
  const { data, error } = usePortalData({ slips: '/patient/me/excuse-slips' });
  const slips = data?.slips.slips;
  const order = { current: 0, upcoming: 1, ended: 2 };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Excuse slips</h1>
        <p className="mt-1 text-sm text-slate-600">Show this page to your lecturer. It shows no medical details.</p>
      </div>
      {error && <Alert>{error}</Alert>}
      {!data && !error && <Skeleton className="h-72 w-full rounded-xl" />}
      {slips && slips.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-300 px-6 py-10 text-center">
          <p className="font-medium text-slate-900">No excuse slips</p>
          <p className="mt-1 text-sm text-slate-600">If a doctor excuses you from classes, the slip shows here.</p>
        </div>
      )}
      {slips &&
        [...slips]
          .sort((a, b) => order[a.status] - order[b.status])
          .map((s) => <Slip key={s.referenceCode} s={s} />)}
    </div>
  );
}
