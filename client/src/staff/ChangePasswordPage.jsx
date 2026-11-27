import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useStaffAuth } from '../auth/staffAuthContext.js';
import { Alert, Button, Field } from '../components/ui.jsx';
import AuthShell from '../components/AuthShell.jsx';

export default function ChangePasswordPage() {
  const { staff, mustChangePassword, changePassword, logout } = useStaffAuth();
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
    // Checked here only to save a round trip; the server enforces the real rules.
    if (form.newPassword !== form.confirmPassword) {
      setFieldErrors({ confirmPassword: 'The two new passwords do not match.' });
      return;
    }
    setSubmitting(true);
    try {
      await changePassword(form.currentPassword, form.newPassword);
      navigate('/staff', { replace: true });
    } catch (err) {
      setError(err.message);
      setFieldErrors(err.fieldErrors?.() ?? {});
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      title={mustChangePassword ? 'Choose a new password' : 'Change your password'}
      subtitle={
        mustChangePassword
          ? `Welcome, ${staff.firstName}. Replace your temporary password to continue.`
          : 'You will stay signed in on this device.'
      }
      footer={
        <p>
          Not {staff.firstName}?{' '}
          <button type="button" onClick={logout} className="font-semibold text-brand-700 underline-offset-4 hover:underline">
            Sign out
          </button>
        </p>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        <Alert>{error}</Alert>
        <Field
          label={mustChangePassword ? 'Temporary password' : 'Current password'}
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
          hint="At least 10 characters. Must not contain your staff number."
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
          Save new password
        </Button>
      </form>
    </AuthShell>
  );
}
