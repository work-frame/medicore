// Loads the project's .env file and gives database scripts safe access to settings.
// Uses Node's built-in process.loadEnvFile (Node 22), so no dotenv dependency.

import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const envPath = path.join(ROOT_DIR, '.env');
if (existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

// Returns a required setting, or stops the script with a clear message.
export function requireEnv(name) {
  const value = process.env[name];
  if (value === undefined || value.trim() === '') {
    throw new Error(`Missing ${name} in .env. Copy .env.example to .env and fill it in.`);
  }
  return value.trim();
}

// Database and user names cannot be sent as query parameters, so they are
// inserted into SQL text. This check makes sure they can only contain safe characters.
export function requireIdentifier(name) {
  const value = requireEnv(name);
  if (!/^[A-Za-z0-9_]{1,32}$/.test(value)) {
    throw new Error(`${name} may contain only letters, digits and underscores (max 32).`);
  }
  return value;
}

export function connectionSettings() {
  return {
    host: requireEnv('DB_HOST'),
    port: Number(requireEnv('DB_PORT')),
    database: requireIdentifier('DB_NAME'),
  };
}
