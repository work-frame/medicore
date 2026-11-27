// All server settings, read once from the environment and checked at startup.
// A missing or unsafe setting stops the server before it accepts any request.

import { connectionSettings, requireEnv, requireIdentifier } from '../../database/lib/env.js';

const ENVIRONMENTS = ['development', 'production', 'test'];

function parseBoolean(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw new Error(`${name} must be "true" or "false".`);
}

function loadConfig() {
  const nodeEnv = process.env.NODE_ENV ?? 'development';
  if (!ENVIRONMENTS.includes(nodeEnv)) throw new Error(`NODE_ENV must be one of: ${ENVIRONMENTS.join(', ')}.`);

  const sessionSecret = requireEnv('SESSION_SECRET');
  if (sessionSecret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters.');

  // Secure cookies are only sent over HTTPS. Plain-HTTP localhost development needs them
  // off; the tunnel and any deployment are HTTPS and must have them on.
  const cookieSecure = parseBoolean('COOKIE_SECURE', nodeEnv === 'production');
  if (nodeEnv === 'production' && !cookieSecure) throw new Error('COOKIE_SECURE must be true in production.');

  // Behind the Cloudflare tunnel, requests arrive from cloudflared on this machine.
  // "loopback" trusts only that local proxy, so req.ip and req.secure reflect the real
  // client. Never trust all proxies: anyone could then fake their IP and dodge rate limits.
  const trustProxy = process.env.TRUST_PROXY?.trim() || 'false';
  if (!['false', 'loopback'].includes(trustProxy)) throw new Error('TRUST_PROXY must be "false" or "loopback".');

  const appOrigins = (process.env.APP_ORIGINS ?? 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  return Object.freeze({
    nodeEnv,
    port: Number(process.env.PORT ?? 4000),
    db: Object.freeze({
      ...connectionSettings(),
      user: requireIdentifier('DB_APP_USER'),
      password: requireEnv('DB_APP_PASSWORD'),
    }),
    sessionSecret,
    cookieSecure,
    trustProxy: trustProxy === 'loopback' ? 'loopback' : false,
    appOrigins,
    // Idle timeouts from the requirements (NFR-SEC-07).
    staffIdleMs: 30 * 60 * 1000,
    patientIdleMs: 15 * 60 * 1000,
  });
}

export const config = loadConfig();
