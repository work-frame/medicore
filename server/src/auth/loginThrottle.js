// Growing delay for repeated failed logins on ONE identifier (business rule "Patient
// login 3", applied to staff too). There is deliberately no hard lockout: a lockout
// would let anyone lock a colleague out by typing their staff number wrongly 5 times.
//
// After 3 failures: 1 s, then 2 s, 4 s, capped at 8 s. Reset by a successful login,
// or 15 minutes after the last failure.
//
// Kept in memory: fine for one server process. If MediCore ever runs several
// processes, this moves to the database.

const WINDOW_MS = 15 * 60 * 1000;
const FREE_ATTEMPTS = 3;
const MAX_DELAY_MS = 8000;
const failures = new Map();

function current(key) {
  const entry = failures.get(key);
  if (entry && Date.now() - entry.lastAt > WINDOW_MS) {
    failures.delete(key);
    return null;
  }
  return entry ?? null;
}

export function delayFor(key) {
  const entry = current(key);
  if (!entry || entry.count < FREE_ATTEMPTS) return 0;
  return Math.min(1000 * 2 ** (entry.count - FREE_ATTEMPTS), MAX_DELAY_MS);
}

export async function waitBeforeAttempt(key) {
  const ms = delayFor(key);
  if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
}

export function recordFailure(key) {
  const entry = current(key) ?? { count: 0, lastAt: 0 };
  failures.set(key, { count: entry.count + 1, lastAt: Date.now() });
}

export function clearFailures(key) {
  failures.delete(key);
}
