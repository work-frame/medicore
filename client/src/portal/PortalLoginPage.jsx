// Student portal sign-in (FR-AUTH-05). Matric number or clinic number, plus password.

import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { usePatientAuth } from '../auth/patientAuthContext.js';
import { Alert, Button, Field, FullPageSpinner } from '../components/ui.jsx';
import AuthShell from '../components/AuthShell.jsx';

export default function PortalLoginPage() {
  const { status, mustChangePassword, notice, login } = usePatientAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ identifier: '', password: '' });
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  if (status === 'loading') return <FullPageSpinner />;
  if (status === 'signedIn') return <Navigate to={mustChangePassword ? '/portal/change-password' : '/portal'} replace />;

  const update = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  async function onSubmit(e) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    if (form.identifier.includes('@')) {
      setFieldErrors({ identifier: 'Use your matric number or clinic number, not your email.' });
      return;
    }
    setSubmitting(true);
    try {
      const data = await login(form.identifier, form.password);
      navigate(data.mustChangePassword ? '/portal/change-password' : location.state?.from || '/portal', { replace: true });
    } catch (err) {
      setError(err.message);
      setFieldErrors(err.fieldErrors?.() ?? {});
      setForm((f) => ({ ...f, password: '' }));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      audience="student"
      title="Student sign in"
      subtitle="Use your matric number or the clinic number on your clinic card."
      footer={
        <div className="space-y-3">
          <p>Forgot your password? Ask at the clinic reception. They will give you a new one.</p>
          <p>
            Clinic staff?{' '}
            <Link to="/staff/login" className="font-semibold text-brand-700 underline-offset-4 hover:underline">
              Staff sign in
            </Link>
          </p>
        </div>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        <Alert tone="info">{notice}</Alert>
        <Alert>{error}</Alert>
        <Field
          label="Matric or clinic number"
          name="identifier"
          autoComplete="username"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="e.g. MCU/23/CSC/1043"
          className="[&_input]:font-mono [&_input]:placeholder:font-sans"
          value={form.identifier}
          onChange={update}
          error={fieldErrors.identifier}
        />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          value={form.password}
          onChange={update}
          error={fieldErrors.password}
        />
        <Button type="submit" loading={submitting} className="w-full">
          Sign in
        </Button>
      </form>
    </AuthShell>
  );
}
