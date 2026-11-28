// Who is logged in on the staff side, and the guards that protect staff pages.
//
// The server is the authority: on page load we ask GET /auth/staff/me. These guards
// only decide which screen to SHOW. Every request is still checked by the backend,
// so hiding a page here is a convenience, never the security.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { api, onUnauthorized } from '../lib/api.js';
import { FullPageSpinner } from '../components/ui.jsx';
import { StaffAuthContext, useStaffAuth } from './staffAuthContext.js';

const SIGNED_OUT = { status: 'signedOut', staff: null, mustChangePassword: false };

export function StaffAuthProvider({ children }) {
  const [state, setState] = useState({ status: 'loading', staff: null, mustChangePassword: false });
  // Shown once on the login page, e.g. after a timeout or deactivation.
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    api
      .get('/auth/staff/me')
      .then((data) => setState({ status: 'signedIn', ...data }))
      .catch(() => setState(SIGNED_OUT));
  }, []);

  useEffect(() => {
    return onUnauthorized(
      (path) => !path.startsWith('/patient/'),
      (error) => {
        setNotice(error.code === 'SESSION_ENDED' ? error.message : 'Your session has ended. Please log in again.');
        setState(SIGNED_OUT);
      }
    );
  }, []);

  const login = useCallback(async (staffNumber, password) => {
    const data = await api.post('/auth/staff/login', { staffNumber, password });
    setNotice(null);
    setState({ status: 'signedIn', ...data });
    return data;
  }, []);

  const changePassword = useCallback(async (currentPassword, newPassword) => {
    await api.post('/auth/staff/change-password', { currentPassword, newPassword });
    setState((s) => ({ ...s, mustChangePassword: false }));
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/staff/logout');
    } finally {
      setNotice(null);
      setState(SIGNED_OUT);
    }
  }, []);

  const value = useMemo(
    () => ({ ...state, notice, login, changePassword, logout }),
    [state, notice, login, changePassword, logout]
  );
  return <StaffAuthContext.Provider value={value}>{children}</StaffAuthContext.Provider>;
}

// Wraps staff pages. Signed out: go to login, remembering where they were going.
// Still on a temporary password: go to change-password (unless this IS that page).
export function RequireStaff({ allowTemporaryPassword = false }) {
  const { status, mustChangePassword } = useStaffAuth();
  const location = useLocation();
  if (status === 'loading') return <FullPageSpinner />;
  if (status !== 'signedIn') return <Navigate to="/staff/login" replace state={{ from: location.pathname }} />;
  if (mustChangePassword && !allowTemporaryPassword) return <Navigate to="/staff/change-password" replace />;
  return <Outlet />;
}

// Page-level role check, for showing a clear message instead of a broken screen.
export function RequireRole({ roles }) {
  const { staff } = useStaffAuth();
  if (!roles.includes(staff.role)) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-900">
        This page is not available for your role.
      </div>
    );
  }
  return <Outlet />;
}
