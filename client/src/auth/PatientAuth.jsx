// Who is signed in to the student portal, and the guard for portal pages.
// Same rules as the staff side: the server decides; these only choose which screen to show.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { api, onUnauthorized } from '../lib/api.js';
import { FullPageSpinner } from '../components/ui.jsx';
import { PatientAuthContext, usePatientAuth } from './patientAuthContext.js';

const SIGNED_OUT = { status: 'signedOut', patient: null, mustChangePassword: false };

export function PatientAuthProvider() {
  const [state, setState] = useState({ status: 'loading', patient: null, mustChangePassword: false });
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    api
      .get('/auth/patient/me')
      .then((data) => setState({ status: 'signedIn', ...data }))
      .catch(() => setState(SIGNED_OUT));
  }, []);

  useEffect(
    () =>
      onUnauthorized(
        (path) => path.startsWith('/patient/'),
        () => {
          setNotice('You were signed out. Please sign in again.');
          setState(SIGNED_OUT);
        }
      ),
    []
  );

  const login = useCallback(async (identifier, password) => {
    const data = await api.post('/auth/patient/login', { identifier, password });
    setNotice(null);
    setState({ status: 'signedIn', ...data });
    return data;
  }, []);

  const changePassword = useCallback(async (currentPassword, newPassword) => {
    await api.post('/auth/patient/change-password', { currentPassword, newPassword });
    setState((s) => ({ ...s, mustChangePassword: false }));
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/patient/logout');
    } finally {
      setNotice(null);
      setState(SIGNED_OUT);
    }
  }, []);

  const value = useMemo(() => ({ ...state, notice, login, changePassword, logout }), [state, notice, login, changePassword, logout]);
  return (
    <PatientAuthContext.Provider value={value}>
      <Outlet />
    </PatientAuthContext.Provider>
  );
}

export function RequirePatient({ allowTemporaryPassword = false }) {
  const { status, mustChangePassword } = usePatientAuth();
  const location = useLocation();
  if (status === 'loading') return <FullPageSpinner />;
  if (status !== 'signedIn') return <Navigate to="/portal/login" replace state={{ from: location.pathname }} />;
  if (mustChangePassword && !allowTemporaryPassword) return <Navigate to="/portal/change-password" replace />;
  return <Outlet />;
}
