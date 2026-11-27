// Shared safety check for scripts that must only ever touch a local development database
// (db:reset, db:seed). Exits the process if any check fails.

import { connectionSettings } from './env.js';

export function requireLocalDevelopment(scriptName) {
  const { host, database } = connectionSettings();
  const refuse = (reason) => {
    console.error(`${scriptName} refused: ${reason}`);
    process.exit(1);
  };
  if (process.env.NODE_ENV !== 'development') refuse('NODE_ENV must be exactly "development".');
  if (!['127.0.0.1', 'localhost'].includes(host)) refuse(`DB_HOST is "${host}". This only runs against this machine.`);
  if (database !== 'medicore') refuse(`DB_NAME is "${database}". This only runs against "medicore".`);
}
