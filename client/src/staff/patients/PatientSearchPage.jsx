// Find a patient (FR-PAT-03). Any staff member.
// The query lives in the URL (?q=&page=), so Back returns to the same results and a search can be shared.
// Results appear as you type, once you pause for SEARCH_PAUSE_MS. Each search is written to the
// audit log, so we wait for the pause instead of searching on every key press: typing
// "balogun temi" logs one or two searches, not twelve. Enter searches straight away.

import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { CaretLeft, CaretRight, MagnifyingGlass, UserPlus } from '@phosphor-icons/react';
import { api } from '../../lib/api.js';
import { useStaffAuth } from '../../auth/staffAuthContext.js';
import { ageFrom, filingName, FRONT_DESK, SEX_LABELS, TYPE_LABELS } from '../../lib/patients.js';
import { Alert, Badge, Button, PageHeader, Skeleton } from '../../components/ui.jsx';

const PAGE_SIZE = 20;
const SEARCH_PAUSE_MS = 350;

// Clinic registration status for students: done, part way, or not started.
function RegistrationBadge({ registration }) {
  if (!registration || registration.total === 0) return null;
  const { completed, total } = registration;
  if (completed >= total) return <Badge tone="success">Registered</Badge>;
  if (completed === 0) return <Badge tone="neutral">Not started</Badge>;
  return (
    <Badge tone="warning">
      Steps {completed} of {total}
    </Badge>
  );
}

function ResultRow({ patient }) {
  const age = ageFrom(patient.dateOfBirth);
  const secondId = patient.matricNumber || patient.staffNumber;
  return (
    <li>
      <Link
        to={`/staff/patients/${patient.id}`}
        className="flex flex-col gap-1.5 px-4 py-3.5 transition-colors hover:bg-slate-50 focus-visible:bg-slate-50 sm:grid sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] sm:items-center sm:gap-4 sm:px-5"
      >
        <div className="min-w-0">
          <p className="truncate font-semibold text-slate-900">{filingName(patient)}</p>
          <p className="text-sm text-slate-600">
            {SEX_LABELS[patient.sex]}
            {age !== null && `, ${age} years`}
          </p>
        </div>
        <div className="min-w-0 font-mono text-sm">
          <p className="truncate text-slate-900">{patient.clinicNumber}</p>
          {secondId && <p className="truncate text-slate-600">{secondId}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
          <Badge tone={patient.patientType === 'staff' ? 'brand' : 'neutral'}>{TYPE_LABELS[patient.patientType]}</Badge>
          <RegistrationBadge registration={patient.registration} />
        </div>
      </Link>
    </li>
  );
}

function ResultsSkeleton() {
  return (
    <ul aria-hidden="true" className="divide-y divide-slate-100">
      {[0, 1, 2, 3].map((i) => (
        <li key={i} className="flex items-center gap-4 px-4 py-4 sm:px-5">
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-3.5 w-24" />
          </div>
          <Skeleton className="hidden h-4 w-36 sm:block" />
        </li>
      ))}
    </ul>
  );
}

export default function PatientSearchPage() {
  const { staff } = useStaffAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [input, setInput] = useState(q);
  // The last answer, tagged with the query it belongs to. Anything else on screen is derived from it.
  const [answer, setAnswer] = useState({ key: null, result: null, error: null });
  const [localError, setLocalError] = useState(null);
  const inputRef = useRef(null);
  const canRegister = FRONT_DESK.includes(staff.role);

  // Keep the box in step with the URL when Back/Forward changes it. Leave it alone when the
  // URL only caught up with what is being typed (a trailing space must not be swallowed).
  const [lastQ, setLastQ] = useState(q);
  if (lastQ !== q) {
    setLastQ(q);
    if (input.trim() !== q) setInput(q);
  }

  // Search once typing pauses. replace: true, so Back is not filled with half-typed names.
  useEffect(() => {
    const value = input.trim();
    if (value === q) return undefined;
    if (value.length === 1) return undefined;
    const timer = setTimeout(() => setParams(value ? { q: value } : {}, { replace: true }), SEARCH_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [input, q, setParams]);

  const key = q.trim().length >= 2 ? `${q}|${page}` : null;
  const current = answer.key === key;
  const loading = key !== null && !current;
  // While new results load, keep the previous ones on screen (dimmed) instead of flashing.
  const result = key === null ? null : answer.result;
  const error = localError ?? (current ? answer.error : null);

  useEffect(() => {
    if (key === null) return undefined;
    let cancelled = false;
    api
      .get(`/patients/search?q=${encodeURIComponent(q)}&page=${page}&pageSize=${PAGE_SIZE}`)
      .then((d) => !cancelled && setAnswer({ key, result: d, error: null }))
      .catch((err) => !cancelled && setAnswer({ key, result: null, error: err.fieldErrors().q ?? err.message }));
    return () => {
      cancelled = true;
    };
  }, [key, q, page]);

  function onSubmit(e) {
    e.preventDefault();
    const value = input.trim();
    setLocalError(null);
    if (value.length < 2) {
      setLocalError('Type at least 2 characters.');
      inputRef.current?.focus();
      return;
    }
    setParams({ q: value });
  }

  function goToPage(n) {
    setParams({ q, page: String(n) });
    window.scrollTo({ top: 0 });
  }

  const registerLink = canRegister && (
    <Button onClick={() => navigate('/staff/patients/new')}>
      <UserPlus size={18} aria-hidden="true" />
      Register patient
    </Button>
  );

  return (
    <section>
      <PageHeader title="Patients" description="Search by clinic number, matric number, staff number or name." actions={registerLink} />

      <form onSubmit={onSubmit} role="search" className="flex gap-2">
        <label htmlFor="patient-search" className="sr-only">
          Search patients
        </label>
        <div className="relative min-w-0 flex-1">
          <MagnifyingGlass
            size={20}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            id="patient-search"
            type="search"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="MCU/2026/2027/0001 or Okafor Adaeze"
            autoComplete="off"
            spellCheck={false}
            autoFocus
            className="block min-h-12 w-full rounded-lg border border-slate-300 bg-white pl-10 pr-3 text-base text-slate-900 shadow-sm shadow-slate-900/5 placeholder:text-slate-500 focus:border-brand-600 focus:outline-none focus:ring-3 focus:ring-brand-600/20"
          />
        </div>
        <Button type="submit" className="min-h-12 px-5" loading={loading}>
          Search
        </Button>
      </form>

      <div className="mt-6">
        {error && <Alert>{error}</Alert>}

        {!q && !error && (
          <div className="rounded-xl border border-dashed border-slate-300 px-6 py-12 text-center">
            <MagnifyingGlass size={32} className="mx-auto text-slate-400" aria-hidden="true" />
            <p className="mt-3 font-medium text-slate-900">Search before registering</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">
              Most students already have a clinic card. Search for them first so nobody gets two records.
            </p>
          </div>
        )}

        {q && loading && !result && (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <ResultsSkeleton />
          </div>
        )}

        {result && result.total === 0 && !loading && (
          <div className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center">
            <p className="font-medium text-slate-900">No patient matches "{q}"</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">
              Check the spelling, or try the surname alone. A clinic number like MCU/2026/2027/17 also finds 0017.
            </p>
            {canRegister && (
              <div className="mt-5 flex justify-center">
                <Button variant="secondary" onClick={() => navigate('/staff/patients/new')}>
                  <UserPlus size={18} aria-hidden="true" />
                  Register a new patient
                </Button>
              </div>
            )}
          </div>
        )}

        {result && result.total > 0 && (
          <>
            <p className="mb-2 text-sm text-slate-600" aria-live="polite">
              {result.matchType === 'identifier'
                ? 'Exact number match'
                : `${result.total.toLocaleString('en-GB')} ${result.total === 1 ? 'patient' : 'patients'} found`}
            </p>
            <div className={`overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm shadow-slate-900/5 ${loading ? 'opacity-60' : ''}`}>
              <div className="hidden grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] gap-4 border-b border-slate-100 bg-slate-50 px-5 py-2.5 text-xs font-medium text-slate-600 sm:grid">
                <span>Name</span>
                <span>Clinic and matric or staff number</span>
                <span className="text-right">Type and clinic registration</span>
              </div>
              <ul className="divide-y divide-slate-100">
                {result.results.map((p) => (
                  <ResultRow key={p.id} patient={p} />
                ))}
              </ul>
            </div>

            {result.totalPages > 1 && (
              <nav aria-label="Result pages" className="mt-4 flex items-center justify-between gap-3">
                <Button variant="secondary" disabled={page <= 1 || loading} onClick={() => goToPage(page - 1)}>
                  <CaretLeft size={16} aria-hidden="true" />
                  Previous
                </Button>
                <p className="text-sm text-slate-600">
                  Page {result.page} of {result.totalPages}
                </p>
                <Button variant="secondary" disabled={page >= result.totalPages || loading} onClick={() => goToPage(page + 1)}>
                  Next
                  <CaretRight size={16} aria-hidden="true" />
                </Button>
              </nav>
            )}
          </>
        )}
      </div>
    </section>
  );
}
