// First sign-in: the student replaces the temporary password from reception.

import { useState } from 'react';
import { useNavigate } from 'react-router';
import { usePatientAuth } from '../auth/patientAuthContext.js';
import { Alert, Button, Field } from '../components/ui.jsx';
import AuthShell from '../components/AuthShell.jsx';

export default function PortalChangePasswordPage() {
  const { patient, mustChangePassword, changePassword, logout } = usePatientAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  const update = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  async function onSubmit(e) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    if (form.newPassword !== form.confirmPassword) {
      setFieldErrors({ confirmPassword: 'The two new passwords do not match.' });
      return;
    }
    setSubmitting(true);
    try {
      await changePassword(form.currentPassword, form.newPassword);
      navigate('/portal', { replace: true });
    } catch (err) {
      setError(err.message);
      setFieldErrors(err.fieldErrors?.() ?? {});
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      audience="student"
      title={mustChangePassword ? 'Choose your password' : 'Change your password'}
      subtitle={
        mustChangePassword
          ? `Welcome, ${patient.firstName}. Replace the password reception gave you with one only you know.`
          : 'You will stay signed in on this device.'
      }
      footer={
        <p>
          Not {patient.firstName}?{' '}
          <button type="button" onClick={logout} className="font-semibold text-brand-700 underline-offset-4 hover:underline">
            Sign out
          </button>
        </p>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        <Alert>{error}</Alert>
        <Field
          label={mustChangePassword ? 'Password from reception' : 'Current password'}
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          value={form.currentPassword}
          onChange={update}
          error={fieldErrors.currentPassword}
        />
        <Field
          label="New password"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          hint="At least 10 characters. Must not contain your matric or clinic number."
          value={form.newPassword}
          onChange={update}
          error={fieldErrors.newPassword}
        />
        <Field
          label="Confirm new password"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          value={form.confirmPassword}
          onChange={update}
          error={fieldErrors.confirmPassword}
        />
        <Button type="submit" loading={submitting} className="w-full">
          Save password
        </Button>
      </form>
    </AuthShell>
  );
}
