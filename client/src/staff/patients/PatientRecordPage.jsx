// One patient's record (FR-PAT-04). Any staff member can view; actions depend on role:
//   receptionist, admin   check in (FR-VIS-01), issue or reissue the student's portal password
//   nurse, doctor         set how much of the paper file is digitised; see diagnoses in visit history
// Viewing a record is audited by the server.

import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { ArrowLeft, CaretRight, Key, SignIn } from '@phosphor-icons/react';
import { api } from '../../lib/api.js';
import { formatDate, formatDateTime } from '../../lib/format.js';
import { useStaffAuth } from '../../auth/staffAuthContext.js';
import {
  ageFrom,
  CLINICAL,
  DIGITIZATION_LABELS,
  FRONT_DESK,
  fullName,
  SEX_LABELS,
  TYPE_LABELS,
  VISIT_STATUS_LABELS,
} from '../../lib/patients.js';
import { Alert, Badge, Button, OneTimeSecret, PageHeader, Panel, Skeleton } from '../../components/ui.jsx';
import RegistrationPanel from './RegistrationPanel.jsx';

const VISIT_TONES = { open: 'brand', completed: 'success', cancelled: 'neutral' };

function BackToPatients() {
  return (
    <Link to="/staff/patients" className="mb-3 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900">
      <ArrowLeft size={16} aria-hidden="true" />
      Patients
    </Link>
  );
}

function Detail({ label, children, mono = false }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-slate-600">{label}</dt>
      <dd className={`mt-0.5 break-words text-slate-900 ${mono ? 'font-mono text-[15px]' : ''}`}>{children || '-'}</dd>
    </div>
  );
}

function RecordSkeleton() {
  return (
    <div aria-hidden="true" className="space-y-6">
      <Skeleton className="h-9 w-64" />
      <div className="grid gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="space-y-2">
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="h-4 w-32" />
          </div>
        ))}
      </div>
    </div>
  );
}

function DigitizationControl({ patient, onSaved }) {
  const [value, setValue] = useState(patient.digitizationStatus);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const changed = value !== patient.digitizationStatus;

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const data = await api.put(`/patients/${patient.id}/digitization`, { status: value });
      onSaved(data.patient);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-2">
      <label htmlFor="digitization" className="block text-sm font-medium text-slate-800">
        Paper file digitised
      </label>
      <div className="flex flex-wrap gap-2">
        <select
          id="digitization"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-900 shadow-sm focus:border-brand-600 focus:outline-none focus:ring-3 focus:ring-brand-600/20"
        >
          {Object.entries(DIGITIZATION_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <Button variant="secondary" onClick={save} disabled={!changed} loading={saving}>
          Save
        </Button>
      </div>
      <Alert>{error}</Alert>
    </div>
  );
}

function PortalPanel({ patient, portalAccount, canManage, onIssued }) {
  const [confirming, setConfirming] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [error, setError] = useState(null);
  const [secret, setSecret] = useState(null);

  let status = 'No portal account yet';
  let tone = 'neutral';
  if (portalAccount && !portalAccount.active) {
    status = 'Deactivated';
    tone = 'danger';
  } else if (portalAccount?.mustChangePassword) {
    status = 'Waiting for first sign-in';
    tone = 'warning';
  } else if (portalAccount) {
    status = 'Active';
    tone = 'success';
  }

  async function issue() {
    setIssuing(true);
    setError(null);
    try {
      const data = await api.post(`/patients/${patient.id}/reissue-password`);
      setSecret(data.portalAccount);
      setConfirming(false);
      onIssued();
    } catch (err) {
      setError(err.message);
    } finally {
      setIssuing(false);
    }
  }

  const canIssue = canManage && (!portalAccount || portalAccount.active);
  const actionLabel = portalAccount ? 'Reissue password' : 'Create portal account';

  return (
    <Panel title="Student portal" actions={<Badge tone={tone}>{status}</Badge>}>
      <div className="space-y-4 p-4 sm:p-5">
        <p className="text-sm text-slate-600">
          The student sees their medication times, excuse slips and appointments. They cannot change anything.
        </p>

        {secret && (
          <OneTimeSecret value={secret.temporaryPassword} loginWith={secret.loginWith} expiresAt={formatDateTime(secret.expiresAt)} />
        )}

        <Alert>{error}</Alert>

        {canIssue && !secret && !confirming && (
          <Button variant="secondary" onClick={() => (portalAccount ? setConfirming(true) : issue())} loading={issuing}>
            <Key size={18} aria-hidden="true" />
            {actionLabel}
          </Button>
        )}

        {confirming && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <p className="text-sm text-slate-800">
              The current password stops working and the student is signed out everywhere. Only do this with the student
              in front of you.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button onClick={issue} loading={issuing}>
                Yes, reissue
              </Button>
              <Button variant="ghost" onClick={() => setConfirming(false)} disabled={issuing}>
                Keep current password
              </Button>
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
}

export default function PatientRecordPage() {
  const { id } = useParams();
  const { staff } = useStaffAuth();
  const location = useLocation();
  const [record, setRecord] = useState(null);
  const [error, setError] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [notice, setNotice] = useState(location.state?.notice ?? null);
  const [checkingIn, setCheckingIn] = useState(false);
  const [actionError, setActionError] = useState(null);

  const canFrontDesk = FRONT_DESK.includes(staff.role);
  const isClinical = CLINICAL.includes(staff.role);

  const load = useCallback(async () => {
    try {
      setRecord(await api.get(`/patients/${id}`));
      setError(null);
    } catch (err) {
      if (err.status === 404) setNotFound(true);
      else setError(err.message);
    }
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    api
      .get(`/patients/${id}`)
      .then((d) => !cancelled && setRecord(d))
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 404) setNotFound(true);
        else setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  async function checkIn() {
    setCheckingIn(true);
    setActionError(null);
    setNotice(null);
    try {
      await api.post('/visits', { patientId: Number(id) });
      setNotice(`${fullName(record.patient)} is checked in.`);
      await load();
    } catch (err) {
      setActionError(err.message);
      if (err.code === 'OPEN_VISIT_EXISTS') await load();
    } finally {
      setCheckingIn(false);
    }
  }

  if (notFound) {
    return (
      <section>
        <BackToPatients />
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
          <p className="font-medium text-slate-900">Patient not found</p>
          <p className="mt-1 text-sm text-slate-600">The link may be wrong. Search for the patient instead.</p>
        </div>
      </section>
    );
  }

  if (!record) {
    return (
      <section>
        <BackToPatients />
        {error ? <Alert>{error}</Alert> : <RecordSkeleton />}
      </section>
    );
  }

  const { patient, portalAccount, visits } = record;
  const age = ageFrom(patient.dateOfBirth);
  const openVisit = visits.find((v) => v.status === 'open');

  const checkInButton = canFrontDesk && !openVisit && (
    <Button onClick={checkIn} loading={checkingIn}>
      <SignIn size={18} aria-hidden="true" />
      Check in
    </Button>
  );

  return (
    <section className="space-y-6">
      <PageHeader
        back={<BackToPatients />}
        title={fullName(patient)}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-slate-900">{patient.clinicNumber}</span>
            <Badge tone={patient.patientType === 'staff' ? 'brand' : 'neutral'}>{TYPE_LABELS[patient.patientType]}</Badge>
            {openVisit && <Badge tone="brand">Checked in</Badge>}
          </span>
        }
        actions={checkInButton}
      />

      {notice && <Alert tone="success">{notice}</Alert>}
      <Alert>{actionError}</Alert>
      {openVisit && canFrontDesk && !notice && (
        <Alert tone="info">Checked in at {formatDateTime(openVisit.checkedInAt)}. The visit closes when the doctor completes it.</Alert>
      )}

      <Panel title="Details">
        <dl className="grid gap-x-6 gap-y-4 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-3">
          <Detail label={patient.patientType === 'staff' ? 'Staff number' : 'Matric number'} mono={Boolean(patient.staffNumber || patient.matricNumber)}>
            {patient.patientType === 'staff' ? patient.staffNumber : patient.matricNumber || 'Not yet issued'}
          </Detail>
          <Detail label="Sex">{SEX_LABELS[patient.sex]}</Detail>
          <Detail label="Date of birth">
            {formatDate(patient.dateOfBirth)}
            {age !== null && <span className="text-slate-600"> ({age} years)</span>}
          </Detail>
          <Detail label="Phone" mono>
            {patient.phone}
          </Detail>
          <Detail label="Paper file">{DIGITIZATION_LABELS[patient.digitizationStatus]}</Detail>
        </dl>
        {isClinical && (
          <div className="border-t border-slate-100 p-4 sm:p-5">
            <DigitizationControl
              key={patient.digitizationStatus}
              patient={patient}
              onSaved={(p) => setRecord((r) => ({ ...r, patient: { ...r.patient, ...p } }))}
            />
          </div>
        )}
      </Panel>

      {patient.patientType === 'student' && (
        <PortalPanel patient={patient} portalAccount={portalAccount} canManage={canFrontDesk} onIssued={load} />
      )}

      {patient.patientType === 'student' && <RegistrationPanel patientId={patient.id} role={staff.role} />}

      <Panel title="Visits">
        {visits.length === 0 ? (
          <p className="p-4 text-sm text-slate-600 sm:p-5">No visits yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {visits.map((v) => (
              <li key={v.id}>
                <Link
                  to={`/staff/visits/${v.id}`}
                  className="flex flex-col gap-1 px-4 py-3.5 transition-colors hover:bg-slate-50 sm:flex-row sm:items-start sm:justify-between sm:gap-4 sm:px-5"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900">{formatDateTime(v.checkedInAt)}</p>
                    {v.diagnosis && <p className="mt-0.5 text-sm text-slate-700">Diagnosis: {v.diagnosis}</p>}
                    {v.status === 'cancelled' && v.closeReason && (
                      <p className="mt-0.5 text-sm text-slate-600">Reason: {v.closeReason}</p>
                    )}
                    {v.closedAt && <p className="mt-0.5 text-sm text-slate-600">Closed {formatDateTime(v.closedAt)}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={VISIT_TONES[v.status]}>{VISIT_STATUS_LABELS[v.status]}</Badge>
                    <CaretRight size={16} className="text-slate-400" aria-hidden="true" />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </section>
  );
}
