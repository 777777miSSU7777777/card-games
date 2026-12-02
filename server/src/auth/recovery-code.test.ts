import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatRecoveryCode,
  generateRecoveryCode,
  hashRecoveryCode,
  normalizeRecoveryCode,
  RECOVERY_CODE_ALPHABET,
  RECOVERY_CODE_LENGTH,
} from './recovery-code.js';

const CANONICAL = '0123456789ABCDEFGHJKMNPQ';
const CANONICAL_HASH = '29ccd886d929fe050396086d70689724e32c8f9ace972d0f1419883adc9e0ee2';

test('alphabet is Crockford Base32 without I, L, O, U', () => {
  assert.equal(RECOVERY_CODE_ALPHABET, '0123456789ABCDEFGHJKMNPQRSTVWXYZ');
  assert.equal(RECOVERY_CODE_ALPHABET.length, 32);
  for (const char of 'ILOU') {
    assert.ok(!RECOVERY_CODE_ALPHABET.includes(char));
  }
  assert.equal(RECOVERY_CODE_LENGTH, 24);
});

test('generated codes have 24 Crockford characters and round-trip through normalize', () => {
  for (let index = 0; index < 200; index += 1) {
    const code = generateRecoveryCode();
    assert.equal(code.length, 24);
    assert.match(code, /^[0-9ABCDEFGHJKMNPQRSTVWXYZ]{24}$/);
    assert.equal(normalizeRecoveryCode(code), code);
  }
});

test('generated codes are unique', () => {
  const codes = new Set(Array.from({ length: 1_000 }, () => generateRecoveryCode()));
  assert.equal(codes.size, 1_000);
});

test('formatRecoveryCode groups characters in six blocks of four', () => {
  assert.equal(formatRecoveryCode(CANONICAL), '0123-4567-89AB-CDEF-GHJK-MNPQ');
});

test('formatRecoveryCode rejects non-canonical input', () => {
  assert.throws(() => formatRecoveryCode('0123456789abcdefghjkmnpq'), /invalid recovery code/);
  assert.throws(() => formatRecoveryCode('0123-4567-89AB-CDEF-GHJK-MNPQ'), /invalid recovery code/);
  assert.throws(() => formatRecoveryCode('0123'), /invalid recovery code/);
});

test('normalizeRecoveryCode ignores case, spaces, and hyphens', () => {
  assert.equal(normalizeRecoveryCode('0123-4567 89ab cdef ghjk mnpq'), CANONICAL);
  assert.equal(normalizeRecoveryCode('  0123456789abcdefghjkmnpq  '), CANONICAL);
  assert.equal(normalizeRecoveryCode('0123 - 4567 - 89AB - CDEF - GHJK - MNPQ'), CANONICAL);
});

test('normalizeRecoveryCode folds Crockford aliases O to 0 and I/L to 1', () => {
  assert.equal(normalizeRecoveryCode('OI23456789ABCDEFGHJKMNPQ'), CANONICAL);
  assert.equal(normalizeRecoveryCode('oL23456789abcdefghjkmnpq'), CANONICAL);
  assert.equal(normalizeRecoveryCode('O'.repeat(24)), '0'.repeat(24));
  assert.equal(normalizeRecoveryCode('I'.repeat(24)), '1'.repeat(24));
  assert.equal(normalizeRecoveryCode('l'.repeat(24)), '1'.repeat(24));
});

test('normalizeRecoveryCode rejects values that cannot be recovery codes', () => {
  const invalid = [
    '',
    '   ',
    '0123456789ABCDEFGHJKMNP',
    '0123456789ABCDEFGHJKMNPQQ',
    '0123456789ABCDEFGHJKMNPU',
    '0123456789ABCDEFGHJKMNP!',
    '0123456789ABCDEFGHJKMNPЯ',
  ];
  for (const value of invalid) {
    assert.equal(normalizeRecoveryCode(value), null, `expected null for ${JSON.stringify(value)}`);
  }
});

test('hashRecoveryCode is deterministic sha256 hex', () => {
  assert.equal(hashRecoveryCode(CANONICAL), CANONICAL_HASH);
  assert.equal(hashRecoveryCode(CANONICAL), hashRecoveryCode(CANONICAL));
  assert.match(CANONICAL_HASH, /^[0-9a-f]{64}$/);
});

test('hashRecoveryCode differs for different codes', () => {
  const other = 'MNPQGHJKCDEF89AB45670123';
  assert.notEqual(hashRecoveryCode(CANONICAL), hashRecoveryCode(other));
});

test('normalized input hashes to the same digest as the canonical code', () => {
  const normalized = normalizeRecoveryCode('oi23-4567 89ab cdef ghjk mnpq');
  assert.equal(normalized, CANONICAL);
  assert.equal(hashRecoveryCode(normalized), CANONICAL_HASH);
});
