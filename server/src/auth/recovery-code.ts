import { createHash, randomInt } from 'node:crypto';

/**
 * Crockford Base32 alphabet: no I, L, O, U, so visually similar characters cannot collide
 * in a hand-copied recovery code.
 */
export const RECOVERY_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Number of canonical characters in a recovery code (120 bits of entropy). */
export const RECOVERY_CODE_LENGTH = 24;

/** Number of characters in one display group of a formatted recovery code. */
export const RECOVERY_CODE_GROUP_SIZE = 4;

const ALPHABET_CHARS = new Set(RECOVERY_CODE_ALPHABET);

/**
 * Generates a canonical (unformatted) recovery code.
 *
 * Every character comes from `crypto.randomInt`, giving 120 bits of CSPRNG entropy.
 */
export function generateRecoveryCode(): string {
  let code = '';
  for (let index = 0; index < RECOVERY_CODE_LENGTH; index += 1) {
    code += RECOVERY_CODE_ALPHABET.charAt(randomInt(0, RECOVERY_CODE_ALPHABET.length));
  }

  return code;
}

/**
 * Formats a canonical recovery code as `XXXX-XXXX-XXXX-XXXX-XXXX-XXXX` for display.
 *
 * @throws {Error} When the input is not a canonical recovery code.
 */
export function formatRecoveryCode(code: string): string {
  if (!isCanonicalRecoveryCode(code)) {
    throw new Error('Cannot format an invalid recovery code');
  }

  const groups: string[] = [];
  for (let offset = 0; offset < code.length; offset += RECOVERY_CODE_GROUP_SIZE) {
    groups.push(code.slice(offset, offset + RECOVERY_CODE_GROUP_SIZE));
  }

  return groups.join('-');
}

/**
 * Converts user input into the canonical recovery code used for hashing and lookup.
 *
 * Case, spaces, and hyphens are ignored; Crockford aliases are folded (`O`→`0`, `I`/`L`→`1`).
 * Returns `null` when the input cannot be a recovery code, which lets login answer with the
 * same 401 for malformed and unknown codes.
 */
export function normalizeRecoveryCode(input: string): string | null {
  const normalized = input
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');

  return isCanonicalRecoveryCode(normalized) ? normalized : null;
}

/**
 * Hashes a canonical recovery code with sha256 (hex).
 *
 * The code is generated from a CSPRNG with 120 bits of entropy and is never chosen by a
 * user, so a fast hash is the standard practice for high-entropy API keys (the same reason
 * OWASP allows fast hashing for random tokens). A password KDF such as scrypt would also be
 * incompatible with indexed lookup: the server stores only the deterministic digest and
 * finds the user by that unique index.
 */
export function hashRecoveryCode(canonicalCode: string): string {
  return createHash('sha256').update(canonicalCode, 'utf8').digest('hex');
}

function isCanonicalRecoveryCode(value: string): boolean {
  return (
    value.length === RECOVERY_CODE_LENGTH && [...value].every((char) => ALPHABET_CHARS.has(char))
  );
}
