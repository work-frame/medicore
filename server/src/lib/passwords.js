// Password hashing and temporary password generation.
// Used by the create-admin script now, and by login and account creation from Sunday.

import { randomInt } from 'node:crypto';
import argon2 from 'argon2';

// How long a temporary password stays valid (docs/database-design.md 4.1).
export const TEMP_PASSWORD_TTL_HOURS = 72;

// Shortest password a person may choose for themselves (staff and students alike).
// Guessing is slowed by the login throttle and Argon2id hashing.
export const MIN_PASSWORD_LENGTH = 8;

// No look-alike characters (0/O, 1/l/I), because staff read these aloud or copy them
// from a printed slip.
const TEMP_PASSWORD_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
const TEMP_PASSWORD_LENGTH = 10;

// Argon2id with the library's defaults (64 MiB memory, 3 passes), which exceed
// OWASP's minimum recommendation. The salt is random per hash and stored inside it.
export function hashPassword(plainText) {
  return argon2.hash(plainText, { type: argon2.argon2id });
}

// Returns true or false. Never throws on a wrong password.
export async function verifyPassword(storedHash, plainText) {
  try {
    return await argon2.verify(storedHash, plainText);
  } catch {
    return false;
  }
}

// crypto.randomInt is cryptographically secure and unbiased, unlike Math.random.
export function generateTemporaryPassword() {
  let result = '';
  for (let i = 0; i < TEMP_PASSWORD_LENGTH; i += 1) {
    result += TEMP_PASSWORD_ALPHABET[randomInt(TEMP_PASSWORD_ALPHABET.length)];
  }
  return result;
}
