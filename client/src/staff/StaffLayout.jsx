// The frame around every staff page. Wide screens: fixed sidebar with navigation and the
// signed-in person at the bottom. Phones: slim top bar and a slide-in drawer with the same content.

import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { Key, List, SignOut, X } from '@phosphor-icons/react';
import { useStaffAuth } from '../auth/staffAuthContext.js';
import { Logo } from '../components/ui.jsx';
import { ROLE_LABELS } from '../lib/format.js';
import { navFor } from './nav.js';

function initials(staff) {
  return `${staff.firstName?.[0] ?? ''}${staff.surname?.[0] ?? ''}`.toUpperCase();
}

function SidebarContent({ staff, logout, onNavigate }) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 shrink-0 items-center px-5">
        <Logo />
      </div>

      <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 py-4">
        <ul className="space-y-1">
          {navFor(staff.role).map(({ to, label, icon: Icon, end }) => (
            <li key={to}>
              <NavLink
                to={to}
                end={end}
                onClick={onNavigate}
                className={({ isActive }) =>
                  `group flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors ${
                    isActive ? 'bg-brand-50 text-brand-800' : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon
                      size={20}
                      weight={isActive ? 'fill' : 'regular'}
                      className={isActive ? 'text-brand-600' : 'text-slate-500 group-hover:text-slate-700'}
                      aria-hidden="true"
                    />
                    {label}
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <div className="border-t border-slate-200 p-3">
        <div className="flex items-center gap-1 px-1 py-1">
          <span
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-semibold text-brand-800"
          >
            {initials(staff)}
          </span>
          <div className="ml-2 min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-900">
              {staff.firstName} {staff.surname}
            </p>
            <p className="truncate text-xs text-slate-600">{ROLE_LABELS[staff.role]}</p>
          </div>
          <Link
            to="/staff/change-password"
            onClick={onNavigate}
            aria-label="Change password"
            title="Change password"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          >
            <Key size={20} aria-hidden="true" />
          </Link>
          <button
            type="button"
            onClick={logout}
            aria-label="Sign out"
            title="Sign out"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          >
            <SignOut size={20} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

export default function StaffLayout() {
  const { staff, logout } = useStaffAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  // While the drawer is open: Escape closes it and the page behind does not scroll.
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKey = (e) => e.key === 'Escape' && setMenuOpen(false);
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [menuOpen]);

  return (
    <div className="min-h-[100dvh]">
      {/* Wide screens: fixed sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-slate-200 bg-white lg:block">
        <SidebarContent staff={staff} logout={logout} />
      </aside>

      {/* Phones and tablets: top bar */}
      <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-slate-200 bg-white px-2 lg:hidden">
        <button
          type="button"
          className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100"
          aria-label="Open menu"
          aria-expanded={menuOpen}
          aria-controls="mobile-nav"
          onClick={() => setMenuOpen(true)}
        >
          <List size={24} aria-hidden="true" />
        </button>
        <Logo />
      </header>

      {/* Drawer: always in the page so it can slide; inert and hidden from screen readers when closed */}
      <div className={`fixed inset-0 z-40 lg:hidden ${menuOpen ? '' : 'pointer-events-none'}`} inert={!menuOpen}>
        <div
          aria-hidden="true"
          className={`absolute inset-0 bg-slate-900/40 transition-opacity duration-200 ${menuOpen ? 'opacity-100' : 'opacity-0'}`}
          onClick={() => setMenuOpen(false)}
        />
        <div
          id="mobile-nav"
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
          className={`absolute inset-y-0 left-0 w-[min(18rem,85vw)] bg-white shadow-xl shadow-slate-900/20 transition-transform duration-200 ease-out ${
            menuOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <button
            type="button"
            onClick={() => setMenuOpen(false)}
            aria-label="Close menu"
            className="absolute right-2 top-2.5 z-10 flex h-11 w-11 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
          >
            <X size={22} aria-hidden="true" />
          </button>
          <SidebarContent staff={staff} logout={logout} onNavigate={() => setMenuOpen(false)} />
        </div>
      </div>

      <main className="lg:pl-64">
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-10 lg:py-10">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
