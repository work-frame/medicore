// Register a patient (FR-PAT-01, FR-PAT-02). Receptionist and admin.
// Two paths, chosen explicitly so a card holder never silently gets a second clinic number:
//   existing_card  the clinic number printed on their card is entered as-is
//   new            MediCore generates the next clinic number
// Students get a portal account; the temporary password is shown once on the success screen.

import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ArrowLeft, CheckCircle, IdentificationCard, UserPlus } from '@phosphor-icons/react';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { filingName, fullName, todayInLagos } from '../../lib/patients.js';
import { Alert, Button, ChoiceCards, Field, OneTimeSecret, PageHeader, Panel } from '../../components/ui.jsx';

const EMPTY = {
  registrationPath: '',
  clinicNumber: '',
  patientType: 'student',
  matricNumber: '',
  staffNumber: '',
  surname: '',
  firstName: '',
  otherNames: '',
  sex: '',
  dateOfBirth: '',
  phone: '',
};

const DUPLICATE_CODES = ['CLINIC_NUMBER_EXISTS', 'MATRIC_NUMBER_EXISTS', 'STAFF_NUMBER_EXISTS'];

function BackToPatients() {
  return (
    <Link to="/staff/patients" className="mb-3 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900">
      <ArrowLeft size={16} aria-hidden="true" />
      Patients
    </Link>
  );
}

// Fields the browser can check before sending. The server checks everything again.
function checkLocally(form) {
  const errors = {};
  if (!form.registrationPath) errors.registrationPath = 'Choose whether the patient has a clinic card.';
  if (form.registrationPath === 'existing_card' && !form.clinicNumber.trim())
    errors.clinicNumber = 'Enter the clinic number printed on the card.';
  if (form.patientType === 'staff' && !form.staffNumber.trim()) errors.staffNumber = 'Staff patients need a staff number.';
  if (!form.surname.trim()) errors.surname = 'Surname is required.';
  if (!form.firstName.trim()) errors.firstName = 'First name is required.';
  if (!form.sex) errors.sex = 'Choose male or female.';
  if (!form.dateOfBirth) errors.dateOfBirth = 'Date of birth is required.';
  return errors;
}

function SuccessView({ result, onAnother }) {
  const navigate = useNavigate();
  const { patient, portalAccount } = result;
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState(null);

  async function checkIn() {
    setChecking(true);
    setError(null);
    try {
      await api.post('/visits', { patientId: patient.id });
      navigate(`/staff/patients/${patient.id}`, { state: { notice: `${fullName(patient)} is checked in.` } });
    } catch (err) {
      setError(err.message);
      setChecking(false);
    }
  }

  return (
    <section className="max-w-2xl">
      <BackToPatients />
      <div className="flex items-start gap-3">
        <CheckCircle size={32} weight="fill" className="shrink-0 text-emerald-600" aria-hidden="true" />
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Patient registered</h1>
          <p className="mt-1 text-[15px] text-slate-600">{filingName(patient)}</p>
        </div>
      </div>

      <div className="mt-6 space-y-4">
        <Panel>
          <div className="px-4 py-4 sm:px-5">
            <p className="text-sm text-slate-600">Clinic number</p>
            <p className="mt-1 font-mono text-2xl font-semibold tracking-tight text-slate-900">{patient.clinicNumber}</p>
            <p className="mt-2 text-sm text-slate-600">Write this on the clinic card if the patient is new.</p>
          </div>
        </Panel>

        {portalAccount ? (
          <OneTimeSecret
            value={portalAccount.temporaryPassword}
            loginWith={portalAccount.loginWith}
            expiresAt={formatDateTime(portalAccount.expiresAt)}
          />
        ) : (
          <p className="text-sm text-slate-600">Staff patients do not get a portal account.</p>
        )}

        <Alert>{error}</Alert>

        <div className="flex flex-col gap-2 sm:flex-row">
          <Button onClick={checkIn} loading={checking}>
            Check in now
          </Button>
          <Button variant="secondary" onClick={() => navigate(`/staff/patients/${patient.id}`)}>
            Open record
          </Button>
          <Button variant="ghost" onClick={onAnother}>
            <UserPlus size={18} aria-hidden="true" />
            Register another
          </Button>
        </div>
      </div>
    </section>
  );
}

export default function RegisterPatientPage() {
  const [form, setForm] = useState(EMPTY);
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState(null);
  const [duplicate, setDuplicate] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);

  const set = (name, value) => {
    setForm((f) => ({ ...f, [name]: value }));
    setFieldErrors((e) => ({ ...e, [name]: undefined }));
  };
  const update = (e) => set(e.target.name, e.target.value);

  async function onSubmit(e) {
    e.preventDefault();
    setError(null);
    setDuplicate(null);
    const local = checkLocally(form);
    setFieldErrors(local);
    if (Object.keys(local).length) {
      setError('Some fields need attention.');
      const first = document.querySelector('[aria-invalid="true"], fieldset input[type=radio]');
      first?.focus();
      return;
    }

    // Send only the fields that apply to this kind of patient.
    const body = {
      registrationPath: form.registrationPath,
      patientType: form.patientType,
      surname: form.surname,
      firstName: form.firstName,
      otherNames: form.otherNames,
      sex: form.sex,
      dateOfBirth: form.dateOfBirth,
      phone: form.phone,
    };
    if (form.registrationPath === 'existing_card') body.clinicNumber = form.clinicNumber;
    if (form.patientType === 'student') body.matricNumber = form.matricNumber;
    else body.staffNumber = form.staffNumber;

    setSubmitting(true);
    try {
      setResult(await api.post('/patients', body));
      window.scrollTo({ top: 0 });
    } catch (err) {
      if (DUPLICATE_CODES.includes(err.code) && err.details?.existingPatient) {
        setDuplicate({ message: err.message, patient: err.details.existingPatient });
      } else {
        setError(err.message);
        setFieldErrors(err.fieldErrors());
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSubmitting(false);
    }
  }

  if (result) {
    return (
      <SuccessView
        result={result}
        onAnother={() => {
          setResult(null);
          setForm(EMPTY);
          setFieldErrors({});
        }}
      />
    );
  }

  const isStudent = form.patientType === 'student';

  return (
    <section className="max-w-3xl">
      <PageHeader back={<BackToPatients />} title="Register patient" description="Search first. Register only if the patient is not already in MediCore." />

      <form onSubmit={onSubmit} noValidate className="space-y-6">
        {duplicate && (
          <Alert>
            <p className="font-medium">{duplicate.message}</p>
            <p className="mt-1">
              Already registered: {filingName(duplicate.patient)}, <span className="font-mono">{duplicate.patient.clinicNumber}</span>.{' '}
              <Link to={`/staff/patients/${duplicate.patient.id}`} className="font-semibold underline underline-offset-4">
                Open their record
              </Link>
            </p>
          </Alert>
        )}
        <Alert>{error}</Alert>

        <Panel title="Clinic card">
          <div className="space-y-4 p-4 sm:p-5">
            <ChoiceCards
              legend="Does the patient have a clinic card?"
              name="registrationPath"
              value={form.registrationPath}
              onChange={(v) => set('registrationPath', v)}
              error={fieldErrors.registrationPath}
              options={[
                { value: 'existing_card', label: 'Yes, has a card', description: 'Enter the number printed on it.' },
                { value: 'new', label: 'No, new to the clinic', description: 'MediCore gives the next clinic number.' },
              ]}
            />
            {form.registrationPath === 'existing_card' && (
              <Field
                label="Clinic number"
                name="clinicNumber"
                placeholder="e.g. MCU/2024/2025/0312"
                autoComplete="off"
                spellCheck={false}
                className="[&_input]:font-mono [&_input]:placeholder:font-sans sm:max-w-sm"
                value={form.clinicNumber}
                onChange={update}
                error={fieldErrors.clinicNumber}
              />
            )}
            {form.registrationPath === 'new' && (
              <p className="flex items-center gap-2 text-sm text-slate-600">
                <IdentificationCard size={18} aria-hidden="true" />
                The clinic number appears after you save.
              </p>
            )}
          </div>
        </Panel>

        <Panel title="Patient">
          <div className="space-y-4 p-4 sm:p-5">
            <ChoiceCards
              legend="Patient type"
              name="patientType"
              value={form.patientType}
              onChange={(v) => set('patientType', v)}
              error={fieldErrors.patientType}
              options={[
                { value: 'student', label: 'Student', description: 'Gets a portal account.' },
                { value: 'staff', label: 'University staff', description: 'No portal account.' },
              ]}
            />
            {isStudent ? (
              <Field
                label="Matric number (optional)"
                name="matricNumber"
                hint="Leave empty for a fresher who has no matric number yet."
                autoComplete="off"
                spellCheck={false}
                className="[&_input]:font-mono sm:max-w-sm"
                value={form.matricNumber}
                onChange={update}
                error={fieldErrors.matricNumber}
              />
            ) : (
              <Field
                label="Staff number"
                name="staffNumber"
                autoComplete="off"
                spellCheck={false}
                className="[&_input]:font-mono sm:max-w-sm"
                value={form.staffNumber}
                onChange={update}
                error={fieldErrors.staffNumber}
              />
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Surname" name="surname" autoComplete="off" value={form.surname} onChange={update} error={fieldErrors.surname} />
              <Field label="First name" name="firstName" autoComplete="off" value={form.firstName} onChange={update} error={fieldErrors.firstName} />
            </div>
            <Field
              label="Other names (optional)"
              name="otherNames"
              autoComplete="off"
              className="sm:max-w-[calc(50%-0.5rem)]"
              value={form.otherNames}
              onChange={update}
              error={fieldErrors.otherNames}
            />

            <ChoiceCards
              legend="Sex"
              columns="always-2"
              name="sex"
              value={form.sex}
              onChange={(v) => set('sex', v)}
              error={fieldErrors.sex}
              options={[
                { value: 'female', label: 'Female' },
                { value: 'male', label: 'Male' },
              ]}
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Date of birth"
                name="dateOfBirth"
                type="date"
                min="1900-01-01"
                max={todayInLagos()}
                value={form.dateOfBirth}
                onChange={update}
                error={fieldErrors.dateOfBirth}
              />
              <Field
                label="Phone (optional)"
                name="phone"
                type="tel"
                inputMode="tel"
                autoComplete="off"
                placeholder="e.g. 0803 123 4567"
                value={form.phone}
                onChange={update}
                error={fieldErrors.phone}
              />
            </div>
          </div>
        </Panel>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Link
            to="/staff/patients"
            className="inline-flex min-h-11 items-center justify-center rounded-lg px-4 text-sm font-semibold text-slate-700 hover:bg-slate-100"
          >
            Cancel
          </Link>
          <Button type="submit" loading={submitting}>
            Register patient
          </Button>
        </div>
      </form>
    </section>
  );
}
