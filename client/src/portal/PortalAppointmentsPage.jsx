// The student's clinic appointments (FR-APT-01). Read-only.

import { useState } from 'react';
import { formatDateTime } from '../lib/format.js';
import { Alert, Badge, Skeleton } from '../components/ui.jsx';
import { usePortalData } from './usePortalData.js';

const STATUS = {
  scheduled: { label: 'Booked', tone: 'brand' },
  completed: { label: 'Attended', tone: 'success' },
  missed: { label: 'Missed', tone: 'warning' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

function List({ title, items }) {
  if (!items.length) return null;
  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold text-slate-900">{title}</h2>
      <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
        {items.map((a) => {
          const s = STATUS[a.status] ?? { label: a.status, tone: 'neutral' };
          return (
            <li key={`${a.scheduledAt}-${a.doctor}`} className="flex items-start justify-between gap-3 px-4 py-3.5">
              <div className="min-w-0">
                <p className="font-semibold text-slate-900">{formatDateTime(a.scheduledAt)}</p>
                {a.purpose && <p className="text-sm text-slate-800">{a.purpose}</p>}
                <p className="text-sm text-slate-600">{a.doctor}</p>
              </div>
              <Badge tone={s.tone}>{s.label}</Badge>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function PortalAppointmentsPage() {
  const { data, error } = usePortalData({ appts: '/patient/me/appointments' });
  const all = data?.appts.appointments ?? [];
  const [now] = useState(() => new Date().toISOString());
  const upcoming = all.filter((a) => a.status === 'scheduled' && a.scheduledAt >= now).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  const past = all.filter((a) => !upcoming.includes(a));

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Appointments</h1>
        <p className="mt-1 text-sm text-slate-600">Clinic bookings made for you by the clinic.</p>
      </div>
      {error && <Alert>{error}</Alert>}
      {!data && !error && <Skeleton className="h-32 w-full rounded-xl" />}
      {data && all.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-300 px-6 py-10 text-center">
          <p className="font-medium text-slate-900">No appointments</p>
          <p className="mt-1 text-sm text-slate-600">If the doctor books a follow-up for you, it shows here.</p>
        </div>
      )}
      <List title="Coming up" items={upcoming} />
      <List title="Past" items={past} />
    </div>
  );
}
