// All routes. Staff pages live under /staff; the patient portal will live under /portal.
// Guards decide what to SHOW; the backend still checks every request.

import { Navigate, Route, Routes } from 'react-router';
import { RequireRole, RequireStaff } from './auth/StaffAuth.jsx';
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
      <a
        href="/staff"
        className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700"
      >
        Go to the dashboard
      </a>
    </main>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/staff" replace />} />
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

      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
