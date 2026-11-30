// Fresher clinic registration on the patient record (FR-REG-01). Students only.
// Receptionist, nurse, doctor and admin tick each step as the student completes it;
// a tick made by mistake can be undone with a reason. Pharmacists see it read-only.
// The student sees the same checklist in their portal (without staff names).

import { useEffect, useState } from 'react';
import { CheckCircle, Circle } from '@phosphor-icons/react';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { Alert, Badge, Button, Panel, Skeleton, TextArea } from '../../components/ui.jsx';

const REGISTRATION_ROLES = ['receptionist', 'nurse', 'doctor', 'admin'];

function StepRow({ step, patientId, canTick, onChange }) {
  const [busy, setBusy] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);

  async function run(path, body) {
    setBusy(true);
    setError(null);
    try {
      onChange(await api.post(path, body));
      setUndoing(false);
      setReason('');
    } catch (err) {
      setError(err.fieldErrors().reason ?? err.message);
    } finally {
      setBusy(false);
    }
  }

  const base = `/patients/${patientId}/registration-progress/${step.id}`;

  return (
    <li className="px-4 py-3.5 sm:px-5">
      <div className="flex items-start gap-3">
        {step.done ? (
          <CheckCircle size={24} weight="fill" className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />
        ) : (
          <Circle size={24} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1">
          <p className="font-medium text-slate-900">
            {step.name}
            <span className="sr-only">{step.done ? ', done' : ', not done yet'}</span>
          </p>
          {step.description && <p className="text-sm text-slate-600">{step.description}</p>}
          {step.done && (
            <p className="text-sm text-slate-600">
              Done {formatDateTime(step.completedAt)}, by {step.completedBy}
            </p>
          )}
        </div>
        {canTick && !step.done && (
          <Button variant="secondary" className="min-h-10 shrink-0 px-3" onClick={() => run(base)} loading={busy}>
            Mark done
          </Button>
        )}
        {canTick && step.done && !undoing && (
          <button
            type="button"
            onClick={() => setUndoing(true)}
            className="min-h-10 shrink-0 text-sm font-medium text-slate-600 hover:text-slate-900 hover:underline hover:underline-offset-4"
          >
            Undo
          </button>
        )}
      </div>

      {undoing && (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (reason.trim().length < 3) setError('Give a reason of at least 3 characters.');
            else run(`${base}/undo`, { reason });
          }}
          className="mt-3 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:ml-9"
        >
          <TextArea
            label="Why undo this step?"
            name={`undo-step-${step.id}`}
            rows={2}
            maxLength={255}
            placeholder="e.g. Ticked for the wrong student"
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              setError(null);
            }}
            error={error}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="danger" loading={busy}>
              Undo step
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setUndoing(false);
                setError(null);
              }}
              disabled={busy}
            >
              Keep it
            </Button>
          </div>
        </form>
      )}
      {error && !undoing && (
        <p role="alert" className="mt-2 text-sm text-red-700 sm:ml-9">
          {error}
        </p>
      )}
    </li>
  );
}

export default function RegistrationPanel({ patientId, role }) {
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);
  const canTick = REGISTRATION_ROLES.includes(role);

  useEffect(() => {
    let cancelled = false;
    api
      .get(`/patients/${patientId}/registration-progress`)
      .then((d) => !cancelled && setProgress(d))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [patientId]);

  const allDone = progress && progress.total > 0 && progress.completed === progress.total;

  return (
    <Panel
      title="Clinic registration"
      actions={
        progress && (
          <Badge tone={allDone ? 'success' : progress.completed ? 'warning' : 'neutral'}>
            {allDone ? 'Complete' : `${progress.completed} of ${progress.total} done`}
          </Badge>
        )
      }
    >
      {error && (
        <div className="p-4 sm:p-5">
          <Alert>{error}</Alert>
        </div>
      )}
      {!progress && !error && (
        <div aria-hidden="true" className="space-y-3 p-5">
          <Skeleton className="h-4 w-56" />
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-4 w-52" />
        </div>
      )}
      {progress && (
        <>
          <p className="px-4 pt-3 text-sm text-slate-600 sm:px-5">
            {canTick
              ? 'Tick each step as the student completes it. The student sees this list in their portal.'
              : 'The student sees this list in their portal.'}
          </p>
          <ol className="divide-y divide-slate-100">
            {progress.steps.map((s) => (
              <StepRow key={s.id} step={s} patientId={patientId} canTick={canTick} onChange={setProgress} />
            ))}
          </ol>
        </>
      )}
    </Panel>
  );
}
