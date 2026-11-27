// CSRF protection, part 2 of 2 (NFR-SEC-08). Part 1 is the sameSite=strict cookie.
// Every request that can change data must carry an Origin header from our own frontend.
// Browsers set Origin themselves and pages cannot fake it, so a form on another
// website cannot submit requests here using a logged-in user's cookie.

import { config } from '../config.js';
import { AppError } from '../errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function originCheck(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();
  const origin = req.get('origin');
  if (!origin || !config.appOrigins.includes(origin)) {
    return next(new AppError(403, 'ORIGIN_REJECTED', 'This request did not come from MediCore.'));
  }
  return next();
}
