// Excuse slips on a visit (FR-SLIP-01 to 03). Everyone on staff can see them (they carry no diagnosis).
// Doctor: issue one once the consultation exists (also after the visit is completed), end one early, revoke one.
// The student sees the slip, with its reference code, in their portal to show lecturers.

import { useState } from 'react';
import { Plus } from '@phosphor-icons/react';
import { api } from '../../lib/api.js';
import { formatDate, formatDateTime } from '../../lib/format.js';
import { addDays, lagosToday } from '../../lib/clinicTime.js';
import { Alert, Badge, Button, Field, Panel, TextArea } from '../../components/ui.jsx';

function slipState(s, today) {
  if (s.revoked) return { label: 'Revoked', tone: 'danger' };
  if (s.endsOn < today) return { label: 'Ended', tone: 'neutral' };
  if (s.startsOn > today) return { label: 'Starts later', tone: 'warning' };
  return { label: 'Valid today', tone: 'success' };
}

function daysBetween(a, b) {
  return Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000) + 1;
}

function IssueForm({ visitId, onDone, onCancel }) {
  const today = lagosToday();
  const [form, setForm] = useState({ startsOn: today, endsOn: addDays(today, 2) });
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const valid = form.startsOn && form.endsOn && form.endsOn >= form.startsOn;

  const update = (e) => {
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));
    setFieldErrors({});
  };

  async function submit(e) {
    e.preventDefault();
    setError(null);
    if (!valid) {
      setFieldErrors({ endsOn: 'The end date cannot be before the start date.' });
      return;
    }
    setBusy(true);
    try {
      const data = await api.post(`/visits/${visitId}/excuse-slips`, form);
      await onDone(`Excuse slip ${data.slip.referenceCode} issued.`);
    } catch (err) {
      setFieldErrors(err.fieldErrors());
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4 border-t border-slate-100 p-4 sm:p-5">
      <Alert>{error}</Alert>
      <div className="grid grid-cols-2 gap-3">
        <Field label="First day off" name="startsOn" type="date" value={form.startsOn} onChange={update} error={fieldErrors.startsOn} />
        <Field label="Last day off" name="endsOn" type="date" min={form.startsOn} value={form.endsOn} onChange={update} error={fieldErrors.endsOn} />
      </div>
      {valid && (
        <p className="text-sm text-slate-600">
          {daysBetween(form.startsOn, form.endsOn)} {daysBetween(form.startsOn, form.endsOn) === 1 ? 'day' : 'days'}, both dates included. The slip shows no diagnosis.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={busy}>
          Issue slip
        </Button>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function SlipActions({ slip, onChanged }) {
  const [mode, setMode] = useState(null); // 'end' | 'revoke'
  const [endsOn, setEndsOn] = useState(() => {
    const t = lagosToday();
    return t > slip.startsOn && t < slip.endsOn ? t : slip.startsOn;
  });
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function run(path, body, message) {
    setBusy(true);
    setError(null);
    try {
      await api.post(path, body);
      setMode(null);
      await onChanged(message);
    } catch (err) {
      const fe = err.fieldErrors();
      setError(fe.endsOn ?? fe.reason ?? err.message);
      setBusy(false);
    }
  }

  if (!mode) {
    return (
      <div className="mt-1 flex flex-wrap gap-x-4">
        {slip.startsOn < slip.endsOn && (
          <button type="button" onClick={() => setMode('end')} className="min-h-9 text-sm font-medium text-brand-700 hover:underline hover:underline-offset-4">
            End early
          </button>
        )}
        <button type="button" onClick={() => setMode('revoke')} className="min-h-9 text-sm font-medium text-red-700 hover:underline hover:underline-offset-4">
          Revoke
        </button>
      </div>
    );
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (mode === 'end') run(`/excuse-slips/${slip.id}/end-early`, { endsOn }, `Slip ${slip.referenceCode} now ends ${formatDate(endsOn)}.`);
        else if (reason.trim().length < 3) setError('Give a reason of at least 3 characters.');
        else run(`/excuse-slips/${slip.id}/revoke`, { reason }, `Slip ${slip.referenceCode} revoked.`);
      }}
      className="mt-3 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3"
    >
      {mode === 'end' ? (
        <Field
          label="New last day off"
          name={`end-${slip.id}`}
          type="date"
          min={slip.startsOn}
          max={addDays(slip.endsOn, -1)}
          value={endsOn}
          onChange={(e) => {
            setEndsOn(e.target.value);
            setError(null);
          }}
          error={error}
          className="sm:max-w-xs"
        />
      ) : (
        <>
          <TextArea
            label="Why revoke it?"
            name={`revoke-${slip.id}`}
            rows={2}
            maxLength={255}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              setError(null);
            }}
            error={error}
          />
          <p className="text-sm text-slate-600">The slip stops being valid straight away. This cannot be undone.</p>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant={mode === 'revoke' ? 'danger' : 'primary'} loading={busy}>
          {mode === 'end' ? 'Save new end date' : 'Revoke slip'}
        </Button>
        <Button variant="ghost" onClick={() => setMode(null)} disabled={busy}>
          Back
        </Button>
      </div>
    </form>
  );
}

export default function SlipsPanel({ visitId, slips, canIssue, isDoctor, needsConsultation, onChanged }) {
  const [adding, setAdding] = useState(false);
  const today = lagosToday();

  return (
    <Panel
      title="Excuse slips"
      actions={
        canIssue &&
        !adding && (
          <Button variant="secondary" className="min-h-9 px-3" onClick={() => setAdding(true)}>
            <Plus size={16} aria-hidden="true" />
            Issue
          </Button>
        )
      }
    >
      {slips.length === 0 && !adding && (
        <p className="p-4 text-sm text-slate-600 sm:p-5">
          {isDoctor && needsConsultation ? 'Save the consultation notes first, then issue a slip here.' : 'None for this visit.'}
        </p>
      )}
      {slips.length > 0 && (
        <ul className="divide-y divide-slate-100">
          {slips.map((s) => {
            const state = slipState(s, today);
            return (
              <li key={s.id} className="px-4 py-3.5 sm:px-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono font-semibold text-slate-900">{s.referenceCode}</p>
                    <p className="text-sm text-slate-700">
                      {s.startsOn === s.endsOn
                        ? `${formatDate(s.startsOn)} (1 day)`
                        : `${formatDate(s.startsOn)} to ${formatDate(s.endsOn)} (${daysBetween(s.startsOn, s.endsOn)} days)`}
                    </p>
                    <p className="text-sm text-slate-600">Issued {formatDateTime(s.issuedAt)}</p>
                    {s.revoked && <p className="text-sm text-slate-600">Revoked: {s.revokeReason}</p>}
                  </div>
                  <Badge tone={state.tone}>{state.label}</Badge>
                </div>
                {isDoctor && !s.revoked && <SlipActions slip={s} onChanged={onChanged} />}
              </li>
            );
          })}
        </ul>
      )}
      {adding && (
        <IssueForm
          visitId={visitId}
          onDone={async (m) => {
            setAdding(false);
            await onChanged(m);
          }}
          onCancel={() => setAdding(false)}
        />
      )}
    </Panel>
  );
}
