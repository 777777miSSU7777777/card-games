import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  computeSessionExpiresAt,
  generateSessionToken,
  hashSessionToken,
  SESSION_TTL_MS,
} from './session-token.js';

test('session TTL is 30 days in milliseconds', () => {
  assert.equal(SESSION_TTL_MS, 30 * 24 * 60 * 60 * 1_000);
  assert.equal(SESSION_TTL_MS, 2_592_000_000);
});

test('computeSessionExpiresAt adds the TTL to the given instant', () => {
  const now = new Date('2026-01-01T00:00:00.000Z');
  assert.equal(computeSessionExpiresAt(now).toISOString(), '2026-01-31T00:00:00.000Z');
  assert.equal(computeSessionExpiresAt(now).getTime() - now.getTime(), SESSION_TTL_MS);
});

test('generated session tokens are 32 random bytes as base64url', () => {
  for (let index = 0; index < 100; index += 1) {
    const token = generateSessionToken();
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(Buffer.from(token, 'base64url').length, 32);
    assert.ok(!token.includes('='));
  }
});

test('generated session tokens are unique', () => {
  const tokens = new Set(Array.from({ length: 1_000 }, () => generateSessionToken()));
  assert.equal(tokens.size, 1_000);
});

test('hashSessionToken is deterministic sha256 hex', () => {
  const token = 'token-value';
  const expected = createHash('sha256').update(token, 'utf8').digest('hex');
  assert.equal(expected, 'e6c02a5742ea9d4de588eb9b9de7bed43dc17011552186bed3e98b2c5958ff4a');
  assert.equal(hashSessionToken(token), expected);
  assert.equal(hashSessionToken(token), hashSessionToken(token));
  assert.match(expected, /^[0-9a-f]{64}$/);
});

test('hashSessionToken never equals the raw token', () => {
  const token = generateSessionToken();
  assert.notEqual(hashSessionToken(token), token);
  assert.notEqual(hashSessionToken(token), hashSessionToken(generateSessionToken()));
});
