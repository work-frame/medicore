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

// Page title row: title (and optional line under it) on the left, actions on the right.
export function PageHeader({ title, description, actions, back }) {
  return (
    <header className="mb-6 sm:mb-8">
      {back}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">{title}</h1>
          {description && <p className="mt-1.5 text-[15px] text-slate-600">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}

const BADGE_TONES = {
  neutral: 'bg-slate-100 text-slate-700 ring-slate-200',
  brand: 'bg-brand-50 text-brand-800 ring-brand-200',
  success: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  warning: 'bg-amber-50 text-amber-900 ring-amber-200',
  danger: 'bg-red-50 text-red-800 ring-red-200',
};

export function Badge({ tone = 'neutral', children }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${BADGE_TONES[tone]}`}>
      {children}
    </span>
  );
}

// White panel for grouped content. Optional title row.
export function Panel({ title, actions, children, className = '' }) {
  return (
    <section className={`rounded-xl border border-slate-200 bg-white shadow-sm shadow-slate-900/5 ${className}`}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
          {title && <h2 className="text-sm font-semibold text-slate-900">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

// Choice between a few options, as large tappable cards (radio group under the hood).
export function ChoiceCards({ legend, name, value, onChange, options, error, columns = 2 }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-slate-800">{legend}</legend>
      <div className={`grid gap-2 ${columns === 'always-2' ? 'grid-cols-2' : 'sm:grid-cols-2'}`}>
        {options.map((o) => {
          const checked = value === o.value;
          return (
            <label
              key={o.value}
              className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border bg-white px-3.5 py-3 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-600 ${
                checked ? 'border-brand-600 bg-brand-50/60 ring-1 ring-brand-600' : 'border-slate-300 hover:border-slate-400'
              }`}
            >
              <input
                type="radio"
                name={name}
                value={o.value}
                checked={checked}
                onChange={() => onChange(o.value)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-brand-600"
              />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-slate-900">{o.label}</span>
                {o.description && <span className="mt-0.5 block text-sm text-slate-600">{o.description}</span>}
              </span>
            </label>
          );
        })}
      </div>
      {error && (
        <p className="mt-1.5 flex items-start gap-1.5 text-sm text-red-700">
          <WarningCircle size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
    </fieldset>
  );
}

// A temporary password shown exactly once. Copy button; the value is never stored anywhere.
export function OneTimeSecret({
  value,
  expiresAt,
  loginWith,
  title = 'Portal password for the student',
  note = "Shown once. Write it on the student's slip or read it to them now. It cannot be shown again.",
}) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked (plain http on a phone, for example). The value is still on screen.
    }
  }
  return (
    <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 sm:p-5">
      <p className="text-sm font-semibold text-amber-950">{title}</p>
      <p className="mt-1 text-sm text-amber-900">{note}</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <code className="rounded-lg bg-white px-3 py-2 font-mono text-xl font-semibold tracking-wider text-slate-900 ring-1 ring-amber-300 select-all">
          {value}
        </code>
        <Button variant="secondary" onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <dl className="mt-4 grid gap-x-6 gap-y-1 text-sm text-amber-950 sm:grid-cols-2">
        <div>
          <dt className="inline text-amber-900">Signs in with: </dt>
          <dd className="inline font-mono font-medium">{loginWith.join(' or ')}</dd>
        </div>
        <div>
          <dt className="inline text-amber-900">Expires: </dt>
          <dd className="inline font-medium">{expiresAt}</dd>
        </div>
      </dl>
    </div>
  );
}

// Multi-line text with the same label, hint and error layout as Field.
export function TextArea({ label, name, error, hint, className = '', rows = 3, ...props }) {
  const id = `field-${name}`;
  const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ') || undefined;
  return (
    <div className={`space-y-1.5 ${className}`}>
      <label htmlFor={id} className="block text-sm font-medium text-slate-800">
        {label}
      </label>
      <textarea
        id={id}
        name={name}
        rows={rows}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
        className={`block w-full rounded-lg border bg-white px-3 py-2.5 text-base leading-relaxed text-slate-900 shadow-sm shadow-slate-900/5 placeholder:text-slate-500 focus:outline-none focus:ring-3 focus:ring-brand-600/20 read-only:bg-slate-50 ${
          error ? 'border-red-600 focus:border-red-600' : 'border-slate-300 focus:border-brand-600'
        }`}
        {...props}
      />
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
