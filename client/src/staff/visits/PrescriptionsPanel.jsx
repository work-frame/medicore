// Prescriptions on a visit (FR-RX-01, FR-RX-05).
// Doctor: prescribe while the visit is open and the consultation is saved; stop an active course early.
// Nurse, pharmacist: read-only. Each item links to the prescription page with its dose schedule.

import { useState } from 'react';
import { Link } from 'react-router';
import { CaretRight, Plus } from '@phosphor-icons/react';
import { api } from '../../lib/api.js';
import { Alert, Badge, Button, ChoiceCards, Field, Panel, TextArea } from '../../components/ui.jsx';
import { frequencyText, RX_STATUS } from '../../lib/prescriptions.js';

const EMPTY = { drugName: '', dose: '', frequencyType: 'scheduled', timesPerDay: '2', durationDays: '5', instructions: '' };

function PrescribeForm({ visitId, onDone, onCancel }) {
  const [form, setForm] = useState(EMPTY);
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const scheduled = form.frequencyType === 'scheduled';

  const set = (name, value) => {
    setForm((f) => ({ ...f, [name]: value }));
    setFieldErrors((fe) => ({ ...fe, [name]: undefined }));
  };
  const update = (e) => set(e.target.name, e.target.value);

  async function submit(e) {
    e.preventDefault();
    setError(null);
    const local = {};
    if (!form.drugName.trim()) local.drugName = 'Drug name is required.';
    if (!form.dose.trim()) local.dose = 'Dose is required, for example "500 mg" or "2 tablets".';
    const days = Number(form.durationDays);
    if (!Number.isInteger(days) || days < 1 || days > 90) local.durationDays = 'Duration: 1 to 90 days.';
    if (Object.keys(local).length) {
      setFieldErrors(local);
      return;
    }
    setSaving(true);
    try {
      await api.post(`/visits/${visitId}/prescriptions`, {
        drugName: form.drugName,
        dose: form.dose,
        frequencyType: form.frequencyType,
        timesPerDay: scheduled ? Number(form.timesPerDay) : null,
        durationDays: days,
        instructions: form.instructions,
      });
      await onDone(`${form.drugName.trim()} prescribed.`);
    } catch (err) {
      setFieldErrors(err.fieldErrors());
      setError(err.message);
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4 border-t border-slate-100 p-4 sm:p-5">
      <Alert>{error}</Alert>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Drug" name="drugName" placeholder="e.g. Paracetamol" autoComplete="off" value={form.drugName} onChange={update} error={fieldErrors.drugName} />
        <Field label="Dose" name="dose" placeholder="e.g. 500 mg" autoComplete="off" value={form.dose} onChange={update} error={fieldErrors.dose} />
      </div>
      <ChoiceCards
        legend="How often"
        name="frequencyType"
        value={form.frequencyType}
        onChange={(v) => set('frequencyType', v)}
        error={fieldErrors.frequencyType}
        options={[
          { value: 'scheduled', label: 'At set times', description: 'The pharmacist schedules each dose.' },
          { value: 'as_needed', label: 'As needed', description: 'No schedule, for example for pain.' },
        ]}
      />
      <div className="grid grid-cols-2 gap-4">
        {scheduled && (
          <div className="space-y-1.5">
            <label htmlFor="field-timesPerDay" className="block text-sm font-medium text-slate-800">
              Times a day
            </label>
            <select
              id="field-timesPerDay"
              name="timesPerDay"
              value={form.timesPerDay}
              onChange={update}
              className="block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-900 shadow-sm focus:border-brand-600 focus:outline-none focus:ring-3 focus:ring-brand-600/20"
            >
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            {fieldErrors.timesPerDay && <p className="text-sm text-red-700">{fieldErrors.timesPerDay}</p>}
          </div>
        )}
        <Field
          label="For how many days"
          name="durationDays"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={form.durationDays}
          onChange={update}
          error={fieldErrors.durationDays}
        />
      </div>
      {scheduled && Number(form.timesPerDay) * Number(form.durationDays) > 0 && (
        <p className="text-sm text-slate-600">
          {frequencyText({ frequencyType: 'scheduled', timesPerDay: Number(form.timesPerDay), durationDays: Number(form.durationDays) })}. That is{' '}
          {Number(form.timesPerDay) * Number(form.durationDays)} doses in total.
        </p>
      )}
      <TextArea
        label="Instructions (optional)"
        name="instructions"
        rows={2}
        maxLength={255}
        placeholder="e.g. After meals"
        value={form.instructions}
        onChange={update}
        error={fieldErrors.instructions}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={saving}>
          Add prescription
        </Button>
        <Button variant="ghost" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function StopForm({ prescription, onDone, onCancel }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (reason.trim().length < 3) {
      setError('Give a reason of at least 3 characters.');
      return;
    }
    setBusy(true);
    try {
      const data = await api.post(`/prescriptions/${prescription.id}/discontinue`, { reason });
      const n = data.dosesCancelled;
      await onDone(`${prescription.drugName} stopped.${n ? ` ${n} upcoming ${n === 1 ? 'dose' : 'doses'} cancelled.` : ''}`);
    } catch (err) {
      setError(err.fieldErrors().reason ?? err.message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="mt-3 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <TextArea
        label="Why stop it?"
        name={`stop-${prescription.id}`}
        rows={2}
        maxLength={255}
        value={reason}
        onChange={(e) => {
          setReason(e.target.value);
          setError(null);
        }}
        error={error}
      />
      <p className="text-sm text-slate-600">Doses not yet given are cancelled. The student's schedule updates.</p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="danger" loading={busy}>
          Stop prescription
        </Button>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          Keep it
        </Button>
      </div>
    </form>
  );
}

export default function PrescriptionsPanel({ visitId, prescriptions, isDoctor, canPrescribe, needsConsultation, onChanged }) {
  const [adding, setAdding] = useState(false);
  const [stopping, setStopping] = useState(null);

  return (
    <Panel
      title="Prescriptions"
      actions={
        canPrescribe &&
        !adding && (
          <Button variant="secondary" className="min-h-9 px-3" onClick={() => setAdding(true)}>
            <Plus size={16} aria-hidden="true" />
            Add
          </Button>
        )
      }
    >
      {prescriptions.length === 0 && !adding && (
        <p className="p-4 text-sm text-slate-600 sm:p-5">
          {needsConsultation ? 'Save the consultation notes first, then add prescriptions here.' : 'None for this visit.'}
        </p>
      )}
      {prescriptions.length > 0 && (
        <ul className="divide-y divide-slate-100">
          {prescriptions.map((p) => (
            <li key={p.id} className="px-4 py-3.5 sm:px-5">
              <div className="flex items-start justify-between gap-3">
                <Link to={`/staff/prescriptions/${p.id}`} className="group min-w-0">
                  <p className="font-semibold text-slate-900 group-hover:underline group-hover:underline-offset-4">
                    {p.drugName} <span className="font-normal text-slate-700">{p.dose}</span>
                  </p>
                  <p className="text-sm text-slate-600">
                    {frequencyText(p)}
                    {p.frequencyType === 'scheduled' &&
                      (p.progress.total > 0 ? `. ${p.progress.given} of ${p.progress.total} given` : '. Not scheduled yet')}
                  </p>
                  {p.instructions && <p className="mt-0.5 text-sm text-slate-700">{p.instructions}</p>}
                  {p.endReason && <p className="mt-0.5 text-sm text-slate-600">Stopped: {p.endReason}</p>}
                </Link>
                <div className="flex shrink-0 items-center gap-2">
                  <Badge tone={RX_STATUS[p.status].tone}>{RX_STATUS[p.status].label}</Badge>
                  <CaretRight size={16} className="text-slate-400" aria-hidden="true" />
                </div>
              </div>
              {isDoctor && p.status === 'active' && stopping !== p.id && (
                <button
                  type="button"
                  onClick={() => setStopping(p.id)}
                  className="mt-1 min-h-9 text-sm font-medium text-red-700 hover:underline hover:underline-offset-4"
                >
                  Stop early
                </button>
              )}
              {stopping === p.id && (
                <StopForm
                  prescription={p}
                  onDone={async (m) => {
                    setStopping(null);
                    await onChanged(m);
                  }}
                  onCancel={() => setStopping(null)}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <PrescribeForm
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
