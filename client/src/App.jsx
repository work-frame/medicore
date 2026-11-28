// All routes. Staff pages live under /staff, the student portal under /portal. Each side has its
// own auth provider, so a student page never asks the staff session and the other way round.
// Guards decide what to SHOW; the backend still checks every request.

import { Link, Outlet, Route, Routes } from 'react-router';
import { GraduationCap, Stethoscope } from '@phosphor-icons/react';
import { RequireRole, RequireStaff, StaffAuthProvider } from './auth/StaffAuth.jsx';
import { PatientAuthProvider, RequirePatient } from './auth/PatientAuth.jsx';
import { Logo } from './components/ui.jsx';
import PortalLoginPage from './portal/PortalLoginPage.jsx';
import PortalChangePasswordPage from './portal/PortalChangePasswordPage.jsx';
import PortalLayout from './portal/PortalLayout.jsx';
import PortalHomePage from './portal/PortalHomePage.jsx';
import PortalMedicationsPage from './portal/PortalMedicationsPage.jsx';
import PortalSlipsPage from './portal/PortalSlipsPage.jsx';
import PortalAppointmentsPage from './portal/PortalAppointmentsPage.jsx';
import PortalRegistrationPage from './portal/PortalRegistrationPage.jsx';
import LoginPage from './staff/LoginPage.jsx';
import ChangePasswordPage from './staff/ChangePasswordPage.jsx';
import StaffLayout from './staff/StaffLayout.jsx';
import DashboardPage from './staff/DashboardPage.jsx';
import PatientSearchPage from './staff/patients/PatientSearchPage.jsx';
import RegisterPatientPage from './staff/patients/RegisterPatientPage.jsx';
import PatientRecordPage from './staff/patients/PatientRecordPage.jsx';
import VisitQueuePage from './staff/visits/VisitQueuePage.jsx';
import VisitPage from './staff/visits/VisitPage.jsx';
import PharmacyPage from './staff/pharmacy/PharmacyPage.jsx';
import PrescriptionPage from './staff/pharmacy/PrescriptionPage.jsx';
import StaffAccountsPage from './staff/admin/StaffAccountsPage.jsx';

function NotFound() {
  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 px-4 text-center">
      <p className="font-mono text-sm font-semibold text-brand-600">404</p>
      <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
      <p className="max-w-sm text-slate-600">The link may be wrong, or the page has moved.</p>
      <Link
        to="/"
        className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700"
      >
        Go to MediCore
      </Link>
    </main>
  );
}

function StaffRoot() {
  return (
    <StaffAuthProvider>
      <Outlet />
    </StaffAuthProvider>
  );
}

// The front door: students and staff sign in in different places.
function Welcome() {
  const choices = [
    {
      to: '/portal/login',
      icon: GraduationCap,
      title: 'I am a student',
      text: 'See your medicine times, excuse slips and appointments.',
    },
    {
      to: '/staff/login',
      icon: Stethoscope,
      title: 'I work at the clinic',
      text: 'Reception, nurses, doctors, pharmacy and admin.',
    },
  ];
  return (
    <main className="mx-auto flex min-h-[100dvh] max-w-lg flex-col justify-center px-5 py-10">
      <Logo />
      <h1 className="mt-8 text-2xl font-semibold tracking-tight text-slate-900">McPherson University Clinic</h1>
      <p className="mt-2 text-slate-600">How are you signing in?</p>
      <div className="mt-6 space-y-3">
        {choices.map(({ to, icon: Icon, title, text }) => (
          <Link
            key={to}
            to={to}
            className="flex items-center gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-900/5 hover:border-brand-600"
          >
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
              <Icon size={26} weight="duotone" aria-hidden="true" />
            </span>
            <span>
              <span className="block font-semibold text-slate-900">{title}</span>
              <span className="block text-sm text-slate-600">{text}</span>
            </span>
          </Link>
        ))}
      </div>
      <p className="mt-8 text-sm text-slate-600">Demo system. All patient records are fictional.</p>
    </main>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Welcome />} />

      <Route element={<PatientAuthProvider />}>
        <Route path="/portal/login" element={<PortalLoginPage />} />
        <Route element={<RequirePatient allowTemporaryPassword />}>
          <Route path="/portal/change-password" element={<PortalChangePasswordPage />} />
        </Route>
        <Route element={<RequirePatient />}>
          <Route path="/portal" element={<PortalLayout />}>
            <Route index element={<PortalHomePage />} />
            <Route path="medications" element={<PortalMedicationsPage />} />
            <Route path="slips" element={<PortalSlipsPage />} />
            <Route path="appointments" element={<PortalAppointmentsPage />} />
            <Route path="registration" element={<PortalRegistrationPage />} />
          </Route>
        </Route>
      </Route>

      <Route element={<StaffRoot />}>
        <Route path="/staff/login" element={<LoginPage />} />

        <Route element={<RequireStaff allowTemporaryPassword />}>
          <Route path="/staff/change-password" element={<ChangePasswordPage />} />
        </Route>

        <Route element={<RequireStaff />}>
          <Route path="/staff" element={<StaffLayout />}>
            <Route index element={<DashboardPage />} />
            <Route path="visits" element={<VisitQueuePage />} />
            <Route path="visits/:id" element={<VisitPage />} />
            <Route element={<RequireRole roles={['pharmacist']} />}>
              <Route path="pharmacy" element={<PharmacyPage />} />
            </Route>
            <Route element={<RequireRole roles={['pharmacist', 'doctor', 'nurse']} />}>
              <Route path="prescriptions/:id" element={<PrescriptionPage />} />
            </Route>
            <Route element={<RequireRole roles={['admin']} />}>
              <Route path="accounts" element={<StaffAccountsPage />} />
            </Route>
            <Route path="patients" element={<PatientSearchPage />} />
            <Route element={<RequireRole roles={['receptionist', 'admin']} />}>
              <Route path="patients/new" element={<RegisterPatientPage />} />
            </Route>
            <Route path="patients/:id" element={<PatientRecordPage />} />
          </Route>
        </Route>
      </Route>

      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
