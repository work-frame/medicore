// One visit (FR-VIS-03 to FR-VIS-06). What each role sees comes from the server:
//   everyone         patient, status, excuse slips
//   pharmacist       + prescriptions
//   nurse            + vitals (record), consultation (read), prescriptions
//   doctor           + vitals, consultation (write), complete the visit
//   receptionist, nurse, doctor can cancel a visit that has no consultation yet.
// A closed visit is read-only; the server refuses changes with 409 VISIT_CLOSED.

import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, CheckCircle, XCircle } from '@phosphor-icons/react';
import { api } from '../../lib/api.js';
import { formatDate, formatDateTime, formatTime, formatWaited } from '../../lib/format.js';
import { ageFrom, CLINICAL, fullName, SEX_LABELS, VISIT_STATUS_LABELS } from '../../lib/patients.js';
import { useStaffAuth } from '../../auth/staffAuthContext.js';
import { Alert, Badge, Button, Field, PageHeader, Panel, Skeleton, TextArea } from '../../components/ui.jsx';

const VISIT_TONES = { open: 'brand', completed: 'success', cancelled: 'neutral' };
const CANCELLERS = ['receptionist', 'nurse', 'doctor'];

function BackToVisits() {
  return (
    <Link to="/staff/visits" className="mb-3 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900">
      <ArrowLeft size={16} aria-hidden="true" />
      Visits
    </Link>
  );
}

// ------------------------------------------------------------------ vitals

const VITAL_FIELDS = [
  { name: 'temperatureC', label: 'Temperature', unit: '°C', step: '0.1', placeholder: '36.8' },
  { name: 'systolicBp', label: 'BP systolic', unit: 'mmHg', step: '1', placeholder: '120' },
  { name: 'diastolicBp', label: 'BP diastolic', unit: 'mmHg', step: '1', placeholder: '80' },
  { name: 'pulseBpm', label: 'Pulse', unit: 'bpm', step: '1', placeholder: '72' },
  { name: 'weightKg', label: 'Weight', unit: 'kg', step: '0.1', placeholder: '64.5' },
];
const EMPTY_VITALS = Object.fromEntries(VITAL_FIELDS.map((f) => [f.name, '']));

function VitalsReading({ v }) {
  const parts = [];
  if (v.temperatureC !== null) parts.push(['Temp', `${v.temperatureC} °C`]);
  if (v.systolicBp !== null) parts.push(['BP', `${v.systolicBp}/${v.diastolicBp}`]);
  if (v.pulseBpm !== null) parts.push(['Pulse', `${v.pulseBpm} bpm`]);
  if (v.weightKg !== null) parts.push(['Weight', `${v.weightKg} kg`]);
  return (
    <li className="px-4 py-3 sm:px-5">
      <p className="text-sm text-slate-600">{formatTime(v.recordedAt)}</p>
      <dl className="mt-1 grid grid-cols-2 gap-x-4 gap-y-1">
        {parts.map(([label, value]) => (
          <div key={label} className="flex items-baseline gap-2">
            <dt className="text-sm text-slate-600">{label}</dt>
            <dd className="font-semibold tabular-nums text-slate-900">{value}</dd>
          </div>
        ))}
      </dl>
    </li>
  );
}

function VitalsPanel({ visitId, vitals, canRecord, onRecorded }) {
  const [form, setForm] = useState(EMPTY_VITALS);
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(vitals.length === 0);

  const update = (e) => {
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));
    setFieldErrors((fe) => ({ ...fe, [e.target.name]: undefined }));
  };

  async function onSubmit(e) {
    e.preventDefault();
    setError(null);
    const body = {};
    const local = {};
    for (const { name, label } of VITAL_FIELDS) {
      const raw = form[name].trim().replace(',', '.');
      if (!raw) continue;
      const n = Number(raw);
      if (Number.isNaN(n)) local[name] = `${label} must be a number.`;
      else body[name] = n;
    }
    if (Object.keys(local).length) {
      setFieldErrors(local);
      return;
    }
    if (!Object.keys(body).length) {
      setError('Enter at least one reading.');
      return;
    }
    setSaving(true);
    try {
      await api.post(`/visits/${visitId}/vitals`, body);
      setForm(EMPTY_VITALS);
      setFieldErrors({});
      setOpen(false);
      await onRecorded('Vitals recorded.');
    } catch (err) {
      const fe = err.fieldErrors();
      setFieldErrors(fe);
      setError(fe['(body)'] ?? err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel title="Vitals" actions={vitals.length > 0 && <span className="text-sm text-slate-600">{vitals.length} recorded</span>}>
      {vitals.length > 0 && (
        <ul className="divide-y divide-slate-100 border-b border-slate-100">
          {[...vitals].reverse().map((v) => (
            <VitalsReading key={v.id} v={v} />
          ))}
        </ul>
      )}
      {vitals.length === 0 && !canRecord && <p className="p-4 text-sm text-slate-600 sm:p-5">No vitals recorded.</p>}

      {canRecord &&
        (open ? (
          <form onSubmit={onSubmit} noValidate className="space-y-4 p-4 sm:p-5">
            <Alert>{error}</Alert>
            <div className="grid grid-cols-2 gap-3">
              {VITAL_FIELDS.map((f) => (
                <Field
                  key={f.name}
                  label={`${f.label} (${f.unit})`}
                  name={f.name}
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder={f.placeholder}
                  className={f.name === 'weightKg' ? 'col-span-2 sm:col-span-1' : ''}
                  value={form[f.name]}
                  onChange={update}
                  error={fieldErrors[f.name]}
                />
              ))}
            </div>
            <p className="text-sm text-slate-600">Fill in what you measured. Blood pressure needs both numbers.</p>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" loading={saving}>
                Save vitals
              </Button>
              {vitals.length > 0 && (
                <Button variant="ghost" onClick={() => setOpen(false)} disabled={saving}>
                  Cancel
                </Button>
              )}
            </div>
          </form>
        ) : (
          <div className="p-4 sm:p-5">
            <Button variant="secondary" onClick={() => setOpen(true)}>
              Record another reading
            </Button>
          </div>
        ))}
    </Panel>
  );
}

// ------------------------------------------------------------------ consultation

const CONSULT_FIELDS = [
  { name: 'presentingComplaint', label: 'Presenting complaint', rows: 3, max: 2000 },
  { name: 'findings', label: 'Findings (optional)', rows: 4, max: 5000 },
  { name: 'diagnosis', label: 'Diagnosis (optional)', rows: 2, max: 2000 },
  { name: 'treatmentPlan', label: 'Treatment plan (optional)', rows: 4, max: 5000 },
];

function fromConsultation(c) {
  return Object.fromEntries(CONSULT_FIELDS.map((f) => [f.name, c?.[f.name] ?? '']));
}

function ConsultationReadOnly({ consultation }) {
  if (!consultation) return <p className="p-4 text-sm text-slate-600 sm:p-5">The doctor has not written a consultation yet.</p>;
  return (
    <dl className="space-y-4 p-4 sm:p-5">
      {CONSULT_FIELDS.map((f) => (
        <div key={f.name}>
          <dt className="text-sm text-slate-600">{f.label.replace(' (optional)', '')}</dt>
          <dd className="mt-0.5 whitespace-pre-wrap text-slate-900">{consultation[f.name] || '-'}</dd>
        </div>
      ))}
    </dl>
  );
}

function ConsultationForm({ visitId, consultation, onChanged }) {
  const [form, setForm] = useState(() => fromConsultation(consultation));
  const [saved, setSaved] = useState(() => fromConsultation(consultation));
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null); // 'save' | 'complete'
  const [savedAt, setSavedAt] = useState(consultation?.updatedAt ?? null);
  const dirty = CONSULT_FIELDS.some((f) => form[f.name] !== saved[f.name]);
  const exists = Boolean(consultation) || savedAt !== null;

  // Leaving with unsaved notes asks first.
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const update = (e) => {
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));
    setFieldErrors((fe) => ({ ...fe, [e.target.name]: undefined }));
  };

  async function save() {
    if (!form.presentingComplaint.trim()) {
      setFieldErrors({ presentingComplaint: 'Presenting complaint is required.' });
      document.getElementById('field-presentingComplaint')?.focus();
      return false;
    }
    try {
      const data = await api.put(`/visits/${visitId}/consultation`, form);
      const next = fromConsultation(data.consultation);
      setForm(next);
      setSaved(next);
      setSavedAt(data.consultation.updatedAt);
      setFieldErrors({});
      return true;
    } catch (err) {
      setFieldErrors(err.fieldErrors());
      setError(err.message);
      return false;
    }
  }

  async function onSave(e) {
    e.preventDefault();
    setError(null);
    setBusy('save');
    const ok = await save();
    setBusy(null);
    if (ok) await onChanged(null);
  }

  async function onComplete() {
    setError(null);
    setBusy('complete');
    const ok = dirty || !exists ? await save() : true;
    if (!ok) {
      setBusy(null);
      return;
    }
    try {
      await api.post(`/visits/${visitId}/complete`);
      await onChanged('Visit completed.');
    } catch (err) {
      setError(err.message);
      setBusy(null);
    }
  }

  return (
    <form onSubmit={onSave} noValidate className="space-y-4 p-4 sm:p-5">
      <Alert>{error}</Alert>
      {CONSULT_FIELDS.map((f) => (
        <TextArea
          key={f.name}
          label={f.label}
          name={f.name}
          rows={f.rows}
          maxLength={f.max}
          value={form[f.name]}
          onChange={update}
          error={fieldErrors[f.name]}
        />
      ))}
      <div className="flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-slate-600" aria-live="polite">
          {dirty ? 'Unsaved changes' : savedAt ? `Saved ${formatTime(savedAt)}` : 'Not saved yet'}
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="submit" variant="secondary" loading={busy === 'save'} disabled={busy === 'complete' || (!dirty && exists)}>
            Save notes
          </Button>
          <Button type="button" onClick={onComplete} loading={busy === 'complete'} disabled={busy === 'save'}>
            <CheckCircle size={18} aria-hidden="true" />
            {dirty ? 'Save and complete visit' : 'Complete visit'}
          </Button>
        </div>
      </div>
      <p className="text-sm text-slate-600">Completing closes the visit. Notes cannot be changed after that.</p>
    </form>
  );
}

// ------------------------------------------------------------------ prescriptions and slips (read-only here)

function PrescriptionsPanel({ prescriptions }) {
  return (
    <Panel title="Prescriptions">
      {prescriptions.length === 0 ? (
        <p className="p-4 text-sm text-slate-600 sm:p-5">None for this visit.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {prescriptions.map((p) => (
            <li key={p.id} className="flex flex-col gap-1 px-4 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:px-5">
              <div className="min-w-0">
                <p className="font-semibold text-slate-900">
                  {p.drugName} <span className="font-normal text-slate-700">{p.dose}</span>
                </p>
                <p className="text-sm text-slate-600">
                  {p.frequencyType === 'scheduled' ? `${p.timesPerDay} times a day` : 'As needed'}, {p.durationDays}{' '}
                  {p.durationDays === 1 ? 'day' : 'days'}
                  {p.frequencyType === 'scheduled' && p.progress.total > 0 && `. ${p.progress.given} of ${p.progress.total} doses given`}
                </p>
                {p.instructions && <p className="mt-0.5 text-sm text-slate-700">{p.instructions}</p>}
              </div>
              <Badge tone={p.status === 'active' ? 'brand' : p.status === 'completed' ? 'success' : 'neutral'}>
                {p.status[0].toUpperCase() + p.status.slice(1)}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function SlipsPanel({ slips }) {
  return (
    <Panel title="Excuse slips">
      {slips.length === 0 ? (
        <p className="p-4 text-sm text-slate-600 sm:p-5">None for this visit.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {slips.map((s) => (
            <li key={s.id} className="flex flex-col gap-1 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <div>
                <p className="font-mono font-semibold text-slate-900">{s.referenceCode}</p>
                <p className="text-sm text-slate-600">
                  {formatDate(s.startsOn)} to {formatDate(s.endsOn)}
                </p>
              </div>
              {s.revoked ? <Badge tone="danger">Revoked</Badge> : <Badge tone="success">Valid</Badge>}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

// ------------------------------------------------------------------ cancel

function CancelPanel({ visitId, onCancelled }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  const [fieldError, setFieldError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function cancel(e) {
    e.preventDefault();
    if (!reason.trim()) {
      setFieldError('Say why, for example "Left before being seen".');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.post(`/visits/${visitId}/cancel`, { reason });
      await onCancelled('Visit cancelled.');
    } catch (err) {
      setFieldError(err.fieldErrors().reason);
      setError(err.message);
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div>
        <Button variant="ghost" onClick={() => setOpen(true)} className="text-red-700 hover:bg-red-50">
          <XCircle size={18} aria-hidden="true" />
          Cancel this visit
        </Button>
      </div>
    );
  }
  return (
    <Panel title="Cancel visit">
      <form onSubmit={cancel} noValidate className="space-y-3 p-4 sm:p-5">
        <p className="text-sm text-slate-700">Use this when the patient left or was checked in by mistake. It cannot be undone.</p>
        <Alert>{error}</Alert>
        <TextArea
          label="Reason"
          name="reason"
          rows={2}
          maxLength={500}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setFieldError(null);
          }}
          error={fieldError}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="danger" loading={busy}>
            Cancel visit
          </Button>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
            Keep visit
          </Button>
        </div>
      </form>
    </Panel>
  );
}

// ------------------------------------------------------------------ page

export default function VisitPage() {
  const { id } = useParams();
  const { staff } = useStaffAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [notice, setNotice] = useState(null);
  const [version, setVersion] = useState(0); // remounts forms after a reload

  const load = useCallback(async () => {
    const d = await api.get(`/visits/${id}`);
    setData(d);
    setVersion((n) => n + 1);
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    api
      .get(`/visits/${id}`)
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

  // After any change: reload so the page shows exactly what the server now holds.
  const changed = useCallback(
    async (message) => {
      setNotice(message);
      try {
        await load();
      } catch (err) {
        setError(err.message);
      }
      if (message) window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [load]
  );

  if (notFound) {
    return (
      <section>
        <BackToVisits />
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
          <p className="font-medium text-slate-900">Visit not found</p>
          <p className="mt-1 text-sm text-slate-600">It may have been mistyped. Open it from the queue instead.</p>
        </div>
      </section>
    );
  }
  if (!data) {
    return (
      <section>
        <BackToVisits />
        {error ? (
          <Alert>{error}</Alert>
        ) : (
          <div aria-hidden="true" className="space-y-4">
            <Skeleton className="h-9 w-64" />
            <Skeleton className="h-40 w-full rounded-xl" />
          </div>
        )}
      </section>
    );
  }

  const { visit, patient, excuseSlips } = data;
  const isOpen = visit.status === 'open';
  const isClinical = CLINICAL.includes(staff.role);
  const isDoctor = staff.role === 'doctor';
  const hasConsultation = Boolean(data.consultation);
  const age = ageFrom(patient.dateOfBirth);
  const canCancel = isOpen && CANCELLERS.includes(staff.role) && !hasConsultation;

  return (
    <section className="space-y-6">
      <PageHeader
        back={<BackToVisits />}
        title={
          <Link to={`/staff/patients/${patient.id}`} className="hover:underline hover:underline-offset-4">
            {fullName(patient)}
          </Link>
        }
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-mono text-slate-900">{patient.clinicNumber}</span>
            <span>
              {SEX_LABELS[patient.sex]}
              {age !== null && `, ${age} years`}
            </span>
            <Badge tone={VISIT_TONES[visit.status]}>{VISIT_STATUS_LABELS[visit.status]}</Badge>
          </span>
        }
      />

      {notice && <Alert tone="success">{notice}</Alert>}
      {error && <Alert>{error}</Alert>}

      <p className="text-sm text-slate-600">
        Checked in {formatDateTime(visit.checkedInAt)}
        {isOpen && `, waiting ${formatWaited(visit.checkedInAt)}`}
        {visit.closedAt && `. ${visit.status === 'completed' ? 'Completed' : 'Cancelled'} ${formatDateTime(visit.closedAt)}`}
        {visit.closeReason && `. Reason: ${visit.closeReason}`}
      </p>

      <div className={isClinical ? 'grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-start' : 'grid gap-6'}>
        <div className="space-y-6">
          {isClinical && (
            <Panel title="Consultation" actions={hasConsultation && !isOpen && <Badge tone="neutral">Locked</Badge>}>
              {isDoctor && isOpen ? (
                <ConsultationForm key={version} visitId={visit.id} consultation={data.consultation} onChanged={changed} />
              ) : (
                <ConsultationReadOnly consultation={data.consultation} />
              )}
            </Panel>
          )}
          {data.prescriptions && <PrescriptionsPanel prescriptions={data.prescriptions} />}
          <SlipsPanel slips={excuseSlips} />
        </div>

        {/* Phones: vitals first (short, read before the notes). Wide screens: right-hand column. */}
        <div className="order-first space-y-6 lg:order-none">
          {isClinical && (
            <VitalsPanel key={version} visitId={visit.id} vitals={data.vitals} canRecord={isOpen} onRecorded={changed} />
          )}
          {canCancel && <CancelPanel visitId={visit.id} onCancelled={changed} />}
        </div>
      </div>
    </section>
  );
}
