// Shared building blocks, so every screen looks and behaves the same.
// Radius rule: controls rounded-lg, panels rounded-xl.

import { useId, useState } from 'react';
import { Eye, EyeSlash, WarningCircle, Info, CheckCircle } from '@phosphor-icons/react';

const BUTTON_STYLES = {
  primary: 'bg-brand-600 text-white shadow-sm shadow-brand-900/10 hover:bg-brand-700 disabled:bg-brand-600/50',
  secondary:
    'border border-slate-300 bg-white text-slate-800 shadow-sm shadow-slate-900/5 hover:border-slate-400 hover:bg-slate-50 disabled:text-slate-400',
  ghost: 'text-slate-700 hover:bg-slate-100 disabled:text-slate-400',
  danger: 'bg-red-700 text-white hover:bg-red-800 disabled:bg-red-700/50',
};

export function Button({ variant = 'primary', loading = false, className = '', children, disabled, ...props }) {
  return (
    <button
      className={`inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-4 text-sm font-semibold transition-[background-color,border-color,transform] duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:active:scale-100 ${BUTTON_STYLES[variant]} ${className}`}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && <Spinner small />}
      {children}
    </button>
  );
}

const INPUT_BASE =
  'block min-h-11 w-full rounded-lg border bg-white px-3 text-base text-slate-900 shadow-sm shadow-slate-900/5 transition-colors placeholder:text-slate-500 focus:outline-none focus-visible:outline-none focus:ring-3 focus:ring-brand-600/20';

// A labelled input with its hint or error underneath. `error` comes from ApiError.fieldErrors().
// type="password" gets a show/hide button, because typing a temporary password blind is error-prone.
export function Field({ label, name, error, hint, className = '', type = 'text', ...props }) {
  const id = `field-${name}`;
  const [reveal, setReveal] = useState(false);
  const isPassword = type === 'password';
  const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ') || undefined;

  return (
    <div className={`space-y-1.5 ${className}`}>
      <label htmlFor={id} className="block text-sm font-medium text-slate-800">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          name={name}
          type={isPassword && reveal ? 'text' : type}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={describedBy}
          className={`${INPUT_BASE} ${isPassword ? 'pr-12' : ''} ${
            error ? 'border-red-600 focus:border-red-600 focus:ring-red-600/20' : 'border-slate-300 focus:border-brand-600'
          }`}
          {...props}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setReveal((r) => !r)}
            aria-label={reveal ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
            aria-pressed={reveal}
            className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-slate-500 hover:text-slate-800"
          >
            {reveal ? <EyeSlash size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
          </button>
        )}
      </div>
      {hint && !error && (
        <p id={`${id}-hint`} className="text-sm text-slate-600">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="flex items-start gap-1.5 text-sm text-red-700">
          <WarningCircle size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  );
}

const ALERT_TONES = {
  error: { box: 'border-red-200 bg-red-50 text-red-900', icon: WarningCircle, iconColor: 'text-red-600' },
  info: { box: 'border-sky-200 bg-sky-50 text-sky-950', icon: Info, iconColor: 'text-sky-700' },
  success: { box: 'border-emerald-200 bg-emerald-50 text-emerald-950', icon: CheckCircle, iconColor: 'text-emerald-700' },
};

export function Alert({ tone = 'error', children }) {
  if (!children) return null;
  const { box, icon: Icon, iconColor } = ALERT_TONES[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex gap-3 rounded-lg border px-3.5 py-3 text-sm ${box}`}>
      <Icon size={20} weight="fill" className={`shrink-0 ${iconColor}`} aria-hidden="true" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function Spinner({ small = false }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block animate-spin rounded-full border-2 border-current border-t-transparent ${small ? 'h-4 w-4' : 'h-6 w-6'}`}
    />
  );
}

export function FullPageSpinner() {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4" role="status">
      <LogoMark className="h-10 w-10" />
      <span className="text-brand-600">
        <Spinner small />
      </span>
      <span className="sr-only">Loading</span>
    </div>
  );
}

// Grey block that stands in for content while it loads, sized like the real thing.
export function Skeleton({ className = '' }) {
  return <span aria-hidden="true" className={`block animate-pulse rounded-md bg-slate-200/80 ${className}`} />;
}

export function LogoMark({ className = 'h-8 w-8', inverted = false }) {
  const titleId = useId();
  return (
    <svg viewBox="0 0 32 32" className={className} role="img" aria-labelledby={titleId}>
      <title id={titleId}>MediCore</title>
      <rect width="32" height="32" rx="9" fill={inverted ? '#ffffff' : 'var(--color-brand-600)'} />
      <path d="M13 7h6v6h6v6h-6v6h-6v-6H7v-6h6z" fill={inverted ? 'var(--color-brand-700)' : '#ffffff'} />
    </svg>
  );
}

export function Logo({ className = '', inverted = false }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <LogoMark inverted={inverted} />
      <span className={`text-lg font-semibold tracking-tight ${inverted ? 'text-white' : 'text-slate-900'}`} aria-hidden="true">
        MediCore
      </span>
    </span>
  );
}
