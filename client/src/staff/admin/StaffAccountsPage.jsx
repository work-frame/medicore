// Staff accounts (FR-AUTH-04). Admin only.
// Add a staff member, change a role, issue a new temporary password, deactivate an account.
// The server refuses changes to your own account (SELF_CHANGE) and removing the last admin (LAST_ADMIN),
// so those buttons are not offered on your own row.

import { useCallback, useEffect, useState } from 'react';
import { Key, UserPlus } from '@phosphor-icons/react';
import { api } from '../../lib/api.js';
import { formatDateTime, ROLE_LABELS } from '../../lib/format.js';
import { useStaffAuth } from '../../auth/staffAuthContext.js';
import { Alert, Badge, Button, Field, OneTimeSecret, PageHeader, Panel, Skeleton, TextArea } from '../../components/ui.jsx';

const ROLES = ['receptionist', 'nurse', 'doctor', 'pharmacist', 'admin'];

function RoleSelect({ id, value, onChange, error }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-slate-800">
        Role
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? 'true' : undefined}
        className={`block min-h-11 w-full rounded-lg border bg-white px-3 text-base text-slate-900 shadow-sm focus:border-brand-600 focus:outline-none focus:ring-3 focus:ring-brand-600/20 ${
          error ? 'border-red-600' : 'border-slate-300'
        }`}
      >
        <option value="" disabled>
          Choose a role
        </option>
        {ROLES.map((r) => (
          <option key={r} value={r}>
            {ROLE_LABELS[r]}
          </option>
        ))}
      </select>
      {error && <p className="text-sm text-red-700">{error}</p>}
    </div>
  );
}

function accountState(s) {
  if (!s.isActive) return { label: 'Deactivated', tone: 'neutral' };
  if (s.mustChangePassword) {
    const expired = s.temporaryPasswordExpiresAt && new Date(s.temporaryPasswordExpiresAt) < new Date();
    return expired ? { label: 'Temporary password expired', tone: 'danger' } : { label: 'Waiting for first sign-in', tone: 'warning' };
  }
  return { label: 'Active', tone: 'success' };
}

function Secret({ result, onDismiss }) {
  return (
    <div className="space-y-3">
      <OneTimeSecret
        title={`Temporary password for ${result.staff.firstName} ${result.staff.surname}`}
        note="Shown once. Give it to them in person. They must choose their own password at first sign-in."
        value={result.temporaryPassword}
        loginWith={[result.staff.staffNumber]}
        expiresAt={formatDateTime(result.expiresAt)}
      />
      <Button variant="secondary" onClick={onDismiss}>
        Done, I have handed it over
      </Button>
    </div>
  );
}

// ------------------------------------------------------------------ add

const EMPTY = { staffNumber: '', surname: '', firstName: '', role: '' };

function AddStaff({ onCreated, onCancel }) {
  const [form, setForm] = useState(EMPTY);
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const set = (name, value) => {
    setForm((f) => ({ ...f, [name]: value }));
    setFieldErrors((fe) => ({ ...fe, [name]: undefined }));
  };

  async function submit(e) {
    e.preventDefault();
    setError(null);
    const local = {};
    if (!form.staffNumber.trim()) local.staffNumber = 'Staff number is required.';
    if (!form.surname.trim()) local.surname = 'Surname is required.';
    if (!form.firstName.trim()) local.firstName = 'First name is required.';
    if (!form.role) local.role = 'Choose a role.';
    if (Object.keys(local).length) {
      setFieldErrors(local);
      return;
    }
    setBusy(true);
    try {
      onCreated(await api.post('/staff', form));
    } catch (err) {
      const fe = err.fieldErrors();
      if (err.code === 'STAFF_NUMBER_EXISTS') fe.staffNumber = err.message;
      setFieldErrors(fe);
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Panel title="Add a staff member">
      <form onSubmit={submit} noValidate className="space-y-4 p-4 sm:p-5">
        <Alert>{error}</Alert>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Staff number"
            name="staffNumber"
            autoComplete="off"
            spellCheck={false}
            placeholder="e.g. PHA002"
            className="[&_input]:font-mono [&_input]:placeholder:font-sans"
            value={form.staffNumber}
            onChange={(e) => set('staffNumber', e.target.value)}
            error={fieldErrors.staffNumber}
          />
          <RoleSelect id="field-role" value={form.role} onChange={(v) => set('role', v)} error={fieldErrors.role} />
          <Field label="Surname" name="surname" autoComplete="off" value={form.surname} onChange={(e) => set('surname', e.target.value)} error={fieldErrors.surname} />
          <Field label="First name" name="firstName" autoComplete="off" value={form.firstName} onChange={(e) => set('firstName', e.target.value)} error={fieldErrors.firstName} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" loading={busy}>
            Create account
          </Button>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
        </div>
      </form>
    </Panel>
  );
}

// ------------------------------------------------------------------ one row

function StaffRow({ member, isSelf, onChanged, onSecret }) {
  const [mode, setMode] = useState(null); // 'role' | 'deactivate' | 'reissue'
  const [role, setRole] = useState(member.role);
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const state = accountState(member);

  const close = () => {
    setMode(null);
    setError(null);
  };

  async function run(fn) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      close();
    } catch (err) {
      const fe = err.fieldErrors();
      setError(fe.reason ?? fe.role ?? err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="px-4 py-3.5 sm:px-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="font-semibold text-slate-900">
            {member.firstName} {member.surname}
            {isSelf && <span className="ml-2 text-sm font-normal text-slate-600">(you)</span>}
          </p>
          <p className="text-sm text-slate-600">
            <span className="font-mono text-slate-800">{member.staffNumber}</span>, {ROLE_LABELS[member.role]}
          </p>
        </div>
        <Badge tone={state.tone}>{state.label}</Badge>
      </div>

      {!isSelf && member.isActive && !mode && (
        <div className="mt-1 flex flex-wrap gap-x-4">
          <button type="button" onClick={() => setMode('reissue')} className="min-h-9 text-sm font-medium text-brand-700 hover:underline hover:underline-offset-4">
            New password
          </button>
          <button type="button" onClick={() => setMode('role')} className="min-h-9 text-sm font-medium text-brand-700 hover:underline hover:underline-offset-4">
            Change role
          </button>
          <button type="button" onClick={() => setMode('deactivate')} className="min-h-9 text-sm font-medium text-red-700 hover:underline hover:underline-offset-4">
            Deactivate
          </button>
        </div>
      )}

      {mode && (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (mode === 'reissue') {
              run(async () => {
                onSecret(await api.post(`/staff/${member.id}/reissue-password`));
                await onChanged();
              });
            } else if (mode === 'role') {
              if (role === member.role) return close();
              run(async () => {
                await api.put(`/staff/${member.id}/role`, { role });
                await onChanged(`${member.firstName} ${member.surname} is now ${ROLE_LABELS[role].toLowerCase()}.`);
              });
            } else if (reason.trim().length < 3) {
              setError('Give a reason of at least 3 characters.');
            } else {
              run(async () => {
                await api.post(`/staff/${member.id}/deactivate`, { reason });
                await onChanged(`${member.firstName} ${member.surname} can no longer sign in.`);
              });
            }
            return undefined;
          }}
          className="mt-3 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3"
        >
          {mode === 'reissue' && (
            <p className="text-sm text-slate-800">
              Their current password stops working and they are signed out everywhere. They choose a new one at their next sign-in.
            </p>
          )}
          {mode === 'role' && (
            <div className="sm:max-w-xs">
              <RoleSelect id={`role-${member.id}`} value={role} onChange={setRole} />
            </div>
          )}
          {mode === 'deactivate' && (
            <>
              <TextArea
                label="Reason"
                name={`deactivate-${member.id}`}
                rows={2}
                maxLength={255}
                placeholder="e.g. Left the clinic"
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  setError(null);
                }}
              />
              <p className="text-sm text-slate-700">They are signed out at once. Their records stay. An account cannot be reactivated here yet.</p>
            </>
          )}
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant={mode === 'deactivate' ? 'danger' : 'primary'} loading={busy}>
              {mode === 'reissue' && (
                <>
                  <Key size={16} aria-hidden="true" />
                  Issue new password
                </>
              )}
              {mode === 'role' && 'Save role'}
              {mode === 'deactivate' && 'Deactivate account'}
            </Button>
            <Button variant="ghost" onClick={close} disabled={busy}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </li>
  );
}

// ------------------------------------------------------------------ page

export default function StaffAccountsPage() {
  const { staff: me } = useStaffAuth();
  const [list, setList] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get('/staff')
      .then((d) => !cancelled && setList(d.staff))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, []);

  const reload = useCallback(async (message) => {
    if (message) setNotice(message);
    try {
      setList((await api.get('/staff')).staff);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  const showSecret = (result) => {
    setNotice(null);
    setSecret(result);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const active = list?.filter((s) => s.isActive) ?? [];
  const inactive = list?.filter((s) => !s.isActive) ?? [];

  return (
    <section className="space-y-6">
      <PageHeader
        title="Staff accounts"
        description="Who can sign in to MediCore, and as what."
        actions={
          !adding &&
          !secret && (
            <Button onClick={() => setAdding(true)}>
              <UserPlus size={18} aria-hidden="true" />
              Add staff
            </Button>
          )
        }
      />

      {secret && <Secret result={secret} onDismiss={() => setSecret(null)} />}
      {notice && <Alert tone="success">{notice}</Alert>}
      {error && <Alert>{error}</Alert>}

      {adding && (
        <AddStaff
          onCreated={async (result) => {
            setAdding(false);
            showSecret(result);
            await reload();
          }}
          onCancel={() => setAdding(false)}
        />
      )}

      {!list && !error ? (
        <div aria-hidden="true" className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
          <Skeleton className="h-4 w-52" />
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-4 w-48" />
        </div>
      ) : (
        list && (
          <>
            <Panel title={`Active (${active.length})`}>
              <ul className="divide-y divide-slate-100">
                {active.map((s) => (
                  <StaffRow key={`${s.id}-${s.role}`} member={s} isSelf={s.id === me.id} onChanged={reload} onSecret={showSecret} />
                ))}
              </ul>
            </Panel>
            {inactive.length > 0 && (
              <Panel title={`Deactivated (${inactive.length})`}>
                <ul className="divide-y divide-slate-100">
                  {inactive.map((s) => (
                    <StaffRow key={s.id} member={s} isSelf={false} onChanged={reload} onSecret={showSecret} />
                  ))}
                </ul>
              </Panel>
            )}
          </>
        )
      )}
    </section>
  );
}
