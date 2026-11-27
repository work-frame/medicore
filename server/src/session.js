// Server-side sessions stored in MySQL (NFR-SEC-06, NFR-SEC-07).
// The browser only holds a random session ID in an httpOnly cookie; who you are lives
// in the sessions table. The table comes from migration 018, so the store must not
// create it (createDatabaseTable: false) and the app user never needs CREATE.

import session from 'express-session';
import MySQLStoreFactory from 'express-mysql-session';
import { config } from './config.js';
import { pool } from './db/pool.js';

const MySQLStore = MySQLStoreFactory(session);

export const sessionStore = new MySQLStore(
  {
    createDatabaseTable: false,
    clearExpired: true,
    checkExpirationInterval: 15 * 60 * 1000,
    expiration: config.staffIdleMs,
    endConnectionOnClose: false, // the pool is shared with the app and closed by it
  },
  pool
);

// With HTTPS the __Host- prefix makes the browser refuse the cookie unless it is
// Secure, has Path=/ and no Domain, which blocks cookie injection from subdomains.
const cookieName = config.cookieSecure ? '__Host-medicore.sid' : 'medicore.sid';

export const sessionMiddleware = session({
  name: cookieName,
  secret: config.sessionSecret,
  store: sessionStore,
  resave: false,
  saveUninitialized: false, // no session row until someone actually logs in
  rolling: true, // every request pushes expiry forward: an idle timeout, not a fixed one
  cookie: {
    httpOnly: true, // JavaScript in the page cannot read it
    secure: config.cookieSecure,
    sameSite: 'strict', // CSRF protection, part 1 of 2
    path: '/',
    maxAge: config.staffIdleMs,
  },
});

export const SESSION_COOKIE_NAME = cookieName;

// express-session uses callbacks; these wrap them in promises for async routes.
export function regenerateSession(req) {
  return new Promise((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));
}

export function saveSession(req) {
  return new Promise((resolve, reject) => req.session.save((err) => (err ? reject(err) : resolve())));
}

export function destroySession(req) {
  return new Promise((resolve) => {
    if (!req.session) return resolve();
    req.session.destroy(() => resolve());
  });
}
