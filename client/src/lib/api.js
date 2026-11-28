// The only place the frontend talks to the backend (docs/API_SPECIFICATION.md).
//
// - Every call goes to /api on the same origin, so the session cookie travels with it.
//   The cookie is httpOnly: this code never sees or stores it.
// - Success returns the response's `data`.
// - Failure throws an ApiError with the server's code, a message written for the person
//   at the screen, and field details for forms.
// - A 401 from any non-auth route means the session is gone (timeout, deactivation,
//   password reissued): the registered handler sends the user back to login.

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }

  // Field messages from a VALIDATION_ERROR, as { fieldName: message }.
  fieldErrors() {
    if (!Array.isArray(this.details)) return {};
    return Object.fromEntries(this.details.map((d) => [d.field, d.message]));
  }
}

// Who to tell when a request comes back 401 (session gone). The staff side and the student
// portal each register for their own API paths, so each sends people to its own sign-in page.
const unauthorizedHandlers = new Set();

export function onUnauthorized(appliesTo, handler) {
  const entry = { appliesTo, handler };
  unauthorizedHandlers.add(entry);
  return () => unauthorizedHandlers.delete(entry);
}

async function request(method, path, body) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach MediCore. Check the connection and try again.');
  }

  let json = null;
  try {
    json = await response.json();
  } catch {
    // Not JSON (for example a proxy error page). Handled below.
  }

  if (!response.ok) {
    const e = json?.error ?? {};
    const error = new ApiError(
      response.status,
      e.code ?? `HTTP_${response.status}`,
      e.message ?? 'Something went wrong. Please try again.',
      e.details
    );
    if (response.status === 401 && !path.startsWith('/auth/')) {
      for (const { appliesTo, handler } of unauthorizedHandlers) if (appliesTo(path)) handler(error);
    }
    throw error;
  }
  return json?.data;
}

export const api = {
  get: (path) => request('GET', path),
  post: (path, body = {}) => request('POST', path, body),
  put: (path, body = {}) => request('PUT', path, body),
};
