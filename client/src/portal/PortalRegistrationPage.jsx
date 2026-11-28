// Clinic registration progress for freshers (FR-REG-02). Read-only checklist.

import { CheckCircle, Circle } from '@phosphor-icons/react';
import { formatDateTime } from '../lib/format.js';
import { Alert, Skeleton } from '../components/ui.jsx';
import { usePortalData } from './usePortalData.js';

export default function PortalRegistrationPage() {
  const { data, error } = usePortalData({ reg: '/patient/me/registration-progress' });
  const reg = data?.reg;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Clinic registration</h1>
        <p className="mt-1 text-sm text-slate-600">The clinic ticks each step when you complete it.</p>
      </div>
      {error && <Alert>{error}</Alert>}
      {!data && !error && <Skeleton className="h-48 w-full rounded-xl" />}
      {reg && (
        <>
          <p className="text-xl font-semibold tabular-nums text-slate-900">
            {reg.completed} of {reg.total} <span className="text-base font-normal text-slate-600">steps done</span>
          </p>
          <ol className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
            {reg.steps.map((step) => (
              <li key={step.name} className="flex gap-3 px-4 py-3.5">
                {step.done ? (
                  <CheckCircle size={24} weight="fill" className="shrink-0 text-emerald-600" aria-label="Done" />
                ) : (
                  <Circle size={24} className="shrink-0 text-slate-400" aria-label="Not done yet" />
                )}
                <div className="min-w-0">
                  <p className={`font-medium ${step.done ? 'text-slate-900' : 'text-slate-800'}`}>{step.name}</p>
                  {step.description && <p className="text-sm text-slate-600">{step.description}</p>}
                  {step.done && step.completedAt && <p className="text-sm text-slate-600">Done {formatDateTime(step.completedAt)}</p>}
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
