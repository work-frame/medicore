import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { useStaffAuth } from '../auth/staffAuthContext.js';
import { Alert, Button, Field, FullPageSpinner } from '../components/ui.jsx';
import AuthShell from '../components/AuthShell.jsx';

export default function LoginPage() {
  const { status, mustChangePassword, notice, login } = useStaffAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ staffNumber: '', password: '' });
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  if (status === 'loading') return <FullPageSpinner />;
  if (status === 'signedIn') {
    return <Navigate to={mustChangePassword ? '/staff/change-password' : '/staff'} replace />;
  }

  const update = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  async function onSubmit(e) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    // Browsers often autofill an email here. Catch it before it costs a failed-login attempt.
    if (form.staffNumber.includes('@')) {
      setFieldErrors({ staffNumber: 'Use your staff number, like ADM001, not your email.' });
      return;
    }
    setSubmitting(true);
    try {
      const data = await login(form.staffNumber, form.password);
      const destination = data.mustChangePassword ? '/staff/change-password' : location.state?.from || '/staff';
      navigate(destination, { replace: true });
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
      title="Staff sign in"
      subtitle="Use the staff number on your clinic ID."
      footer={<p className="lg:hidden">Demo system. All patient records are fictional.</p>}
    >
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        <Alert tone="info">{notice}</Alert>
        <Alert>{error}</Alert>
        <Field
          label="Staff number"
          name="staffNumber"
          autoComplete="username"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="e.g. ADM001"
          className="[&_input]:font-mono [&_input]:placeholder:font-sans"
          value={form.staffNumber}
          onChange={update}
          error={fieldErrors.staffNumber}
          required
        />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          value={form.password}
          onChange={update}
          error={fieldErrors.password}
          required
        />
        <Button type="submit" loading={submitting} className="w-full">
          Sign in
        </Button>
      </form>
    </AuthShell>
  );
}
