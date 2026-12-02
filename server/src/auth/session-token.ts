import { createHash, randomBytes } from 'node:crypto';

/** Session lifetime: 30 days. */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const SESSION_TOKEN_BYTES = 32;

/**
 * Generates an opaque session token: 32 CSPRNG bytes encoded as base64url (43 characters).
 *
 * The raw token is returned to the client once; only its sha256 digest is persisted.
 */
export function generateSessionToken(): string {
  return randomBytes(SESSION_TOKEN_BYTES).toString('base64url');
}

/**
 * Hashes a session token with sha256 (hex).
 *
 * The token is a high-entropy random value, not a user secret, so a fast deterministic hash
 * is appropriate and supports the unique-index lookup. A password KDF is unnecessary and
 * would make every request side expensive.
 */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Returns the expiry timestamp (`now` + 30 days) for a session created at `now`. */
export function computeSessionExpiresAt(now: Date): Date {
  return new Date(now.getTime() + SESSION_TTL_MS);
}
