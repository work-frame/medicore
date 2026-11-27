// Creates .env from .env.example and fills every blank *_PASSWORD and *_SECRET with a random value.
// Works the same on Linux, macOS and Windows.
//
//   npm run env:init
//
// Refuses if .env already exists, so it can never overwrite your real passwords.

import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const examplePath = path.join(root, '.env.example');
const envPath = path.join(root, '.env');

if (existsSync(envPath)) {
  console.error('.env already exists. Not touching it. Delete it first only if you mean to start over.');
  process.exit(1);
}

let filled = 0;
const output = readFileSync(examplePath, 'utf8')
  .split(/\r?\n/)
  .map((line) => {
    if (/^[A-Z_]*(PASSWORD|SECRET)=$/.test(line)) {
      filled += 1;
      return line + randomBytes(24).toString('base64url');
    }
    return line;
  })
  .join('\n');

writeFileSync(envPath, output, { mode: 0o600 });
console.log(`Created .env with ${filled} generated passwords and secrets. Never commit this file.`);
