// Frame for the student portal. Phones (most students): top bar plus a bottom tab bar within
// thumb reach. Wider screens: the same tabs sit under the header.

import { Link, NavLink, Outlet } from 'react-router';
import { CalendarBlank, FileText, House, Key, Pill, SignOut } from '@phosphor-icons/react';
import { usePatientAuth } from '../auth/patientAuthContext.js';
import { Logo } from '../components/ui.jsx';

const PORTAL_TABS = [
  { to: '/portal', label: 'Home', icon: House, end: true },
  { to: '/portal/medications', label: 'Medicines', icon: Pill },
  { to: '/portal/slips', label: 'Excuse slips', icon: FileText },
  { to: '/portal/appointments', label: 'Appointments', icon: CalendarBlank },
];

export default function PortalLayout() {
  const { patient, logout } = usePatientAuth();

  return (
    <div className="min-h-[100dvh] pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between gap-3 px-4 sm:px-6">
          <Logo />
          <div className="flex min-w-0 items-center gap-1">
            <span className="hidden truncate text-sm text-slate-700 sm:inline">
              {patient.firstName} {patient.surname}
            </span>
            <Link
              to="/portal/change-password"
              aria-label="Change password"
              title="Change password"
              className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100"
            >
              <Key size={20} aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={logout}
              className="flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              <SignOut size={18} aria-hidden="true" />
              Sign out
            </button>
          </div>
        </div>
        <nav aria-label="Portal" className="mx-auto hidden max-w-3xl gap-1 px-4 sm:px-6 md:flex">
          {PORTAL_TABS.map(({ to, label, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `-mb-px flex min-h-11 items-center border-b-2 px-3 text-sm font-medium ${
                  isActive ? 'border-brand-600 text-brand-800' : 'border-transparent text-slate-600 hover:text-slate-900'
                }`
              }
            >
              {label}
            </NavLink>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-8">
        <Outlet />
      </main>

      <nav
        aria-label="Portal"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <ul className="grid grid-cols-4">
          {PORTAL_TABS.map(({ to, label, icon: Icon, end }) => (
            <li key={to}>
              <NavLink
                to={to}
                end={end}
                className={({ isActive }) =>
                  `flex min-h-16 flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium leading-tight ${
                    isActive ? 'text-brand-700' : 'text-slate-600'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon size={24} weight={isActive ? 'fill' : 'regular'} aria-hidden="true" />
                    <span className="text-center">{label}</span>
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
