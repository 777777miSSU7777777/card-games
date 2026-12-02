import { randomInt } from 'node:crypto';

/**
 * Crockford Base32 alphabet: no I, L, O, U, so visually similar characters cannot collide
 * in a hand-copied invite code.
 */
export const INVITE_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Number of canonical characters in an invite code (40 bits of entropy). */
export const INVITE_CODE_LENGTH = 8;

/** Number of characters in one display group of a formatted invite code. */
export const INVITE_CODE_GROUP_SIZE = 4;

/** Candidate limit used when generation retries codes the caller reports as taken. */
export const INVITE_CODE_MAX_ATTEMPTS = 5;

const ALPHABET_CHARS = new Set(INVITE_CODE_ALPHABET);

/** Returns an index in `[0, maxExclusive)`; injectable so tests do not depend on CSPRNG. */
export type InviteCodeRandomIndex = (maxExclusive: number) => number;

export interface InviteCodeOptions {
  /** Randomness source; `crypto.randomInt` by default. */
  readonly randomIndex?: InviteCodeRandomIndex;
  /** Reports codes that are already in use; generation retries while it returns true. */
  readonly isTaken?: (code: string) => boolean;
  /** Number of candidates tried while `isTaken` reports collisions. */
  readonly maxAttempts?: number;
}

const secureRandomIndex: InviteCodeRandomIndex = (maxExclusive) => randomInt(0, maxExclusive);

/**
 * Generates a canonical (unformatted) invite code.
 *
 * Every character comes from `crypto.randomInt` by default, so production codes are
 * CSPRNG-generated rather than derived from time or a predictable counter. `isTaken` lets a
 * caller with a synchronous uniqueness check retry collisions; when every candidate is
 * taken, generation fails instead of returning a duplicate.
 *
 * @throws {Error} When all `maxAttempts` candidates are reported as taken.
 */
export function generateInviteCode(options: InviteCodeOptions = {}): string {
  const randomIndex = options.randomIndex ?? secureRandomIndex;
  const isTaken = options.isTaken ?? (() => false);
  const maxAttempts = options.maxAttempts ?? INVITE_CODE_MAX_ATTEMPTS;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const code = generateCandidate(randomIndex);
    if (!isTaken(code)) {
      return code;
    }
  }

  throw new Error(`Could not generate a unique invite code after ${maxAttempts} attempts`);
}

/**
 * Formats a canonical invite code as `XXXX-XXXX` for display.
 *
 * @throws {Error} When the input is not a canonical invite code.
 */
export function formatInviteCode(code: string): string {
  if (!isCanonicalInviteCode(code)) {
    throw new Error('Cannot format an invalid invite code');
  }

  const groups: string[] = [];
  for (let offset = 0; offset < code.length; offset += INVITE_CODE_GROUP_SIZE) {
    groups.push(code.slice(offset, offset + INVITE_CODE_GROUP_SIZE));
  }

  return groups.join('-');
}

/**
 * Converts user input into the canonical invite code used for lookup.
 *
 * Case, spaces, and hyphens are ignored; Crockford aliases are folded (`O`→`0`, `I`/`L`→`1`).
 * Returns `null` when the input cannot be an invite code, which lets join answer with the
 * same 404 for malformed and unknown codes.
 */
export function normalizeInviteCode(input: string): string | null {
  const normalized = input
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');

  return isCanonicalInviteCode(normalized) ? normalized : null;
}

function generateCandidate(randomIndex: InviteCodeRandomIndex): string {
  let code = '';
  for (let index = 0; index < INVITE_CODE_LENGTH; index += 1) {
    code += INVITE_CODE_ALPHABET.charAt(randomIndex(INVITE_CODE_ALPHABET.length));
  }

  return code;
}

function isCanonicalInviteCode(value: string): boolean {
  return (
    value.length === INVITE_CODE_LENGTH && [...value].every((char) => ALPHABET_CHARS.has(char))
  );
}
