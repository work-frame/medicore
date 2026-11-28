// Frame for the signed-out screens (sign in, change password).
// Wide screens: clinic panel on the left, form on the right. Phones: form only, logo on top.

import { Logo } from './ui.jsx';

const PANEL_TEXT = {
  staff: 'Registration, consultations and prescriptions in one place, for every member of the clinic team.',
  student: 'Your medication times, excuse slips and clinic appointments, on your phone.',
};

export default function AuthShell({ title, subtitle, children, footer, audience = 'staff' }) {
  return (
    <div className="grid min-h-[100dvh] lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <aside className="relative hidden overflow-hidden bg-brand-800 text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.08]"
          style={{
            backgroundImage:
              'linear-gradient(to right, #fff 1px, transparent 1px), linear-gradient(to bottom, #fff 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />
        <Logo inverted className="relative" />
        <div className="relative max-w-md">
          <p className="text-3xl font-semibold leading-tight tracking-tight">McPherson University Clinic</p>
          <p className="mt-4 text-base leading-relaxed text-brand-100">
            {PANEL_TEXT[audience]}
          </p>
        </div>
        <p className="relative text-sm text-brand-200">Demo system. All patient records are fictional.</p>
      </aside>

      <main className="flex flex-col px-5 py-8 sm:px-8 lg:items-center lg:justify-center lg:py-12">
        <div className="w-full max-w-sm lg:mx-auto">
          <Logo className="mb-10 lg:hidden" />
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
          {subtitle && <p className="mt-2 text-[15px] leading-relaxed text-slate-600">{subtitle}</p>}
          <div className="mt-8">{children}</div>
          {footer && <div className="mt-8 text-sm text-slate-600">{footer}</div>}
        </div>
      </main>
    </div>
  );
}
