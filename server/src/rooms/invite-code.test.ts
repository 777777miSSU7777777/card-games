import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatInviteCode,
  generateInviteCode,
  INVITE_CODE_ALPHABET,
  INVITE_CODE_LENGTH,
  INVITE_CODE_MAX_ATTEMPTS,
  type InviteCodeRandomIndex,
  normalizeInviteCode,
} from './invite-code.js';

const CANONICAL = '01234567';

/**
 * Builds a deterministic randomness source that returns the given indices in order.
 *
 * Returning `calls` lets every test assert exactly how many candidates were generated.
 */
function deterministicRandomIndex(values: readonly number[]): {
  readonly randomIndex: InviteCodeRandomIndex;
  readonly calls: () => number;
} {
  let cursor = 0;

  return {
    randomIndex: (maxExclusive) => {
      assert.equal(maxExclusive, INVITE_CODE_ALPHABET.length);
      const value = values[cursor];
      assert.ok(value !== undefined, `random source exhausted at call ${cursor + 1}`);
      assert.ok(value >= 0 && value < maxExclusive, `index ${value} is out of range`);
      cursor += 1;
      return value;
    },
    calls: () => cursor,
  };
}

function repeatedIndices(value: number, count: number): number[] {
  return Array.from({ length: count }, () => value);
}

test('alphabet is Crockford Base32 without I, L, O, U', () => {
  assert.equal(INVITE_CODE_ALPHABET, '0123456789ABCDEFGHJKMNPQRSTVWXYZ');
  assert.equal(INVITE_CODE_ALPHABET.length, 32);
  for (const char of 'ILOU') {
    assert.ok(!INVITE_CODE_ALPHABET.includes(char));
  }
  assert.equal(INVITE_CODE_LENGTH, 8);
});

test('generated codes have 8 Crockford characters and round-trip through normalize', () => {
  for (let index = 0; index < 50; index += 1) {
    const code = generateInviteCode();
    assert.equal(code.length, INVITE_CODE_LENGTH);
    assert.match(code, /^[0-9ABCDEFGHJKMNPQRSTVWXYZ]{8}$/);
    assert.equal(normalizeInviteCode(code), code);
  }
});

test('generateInviteCode uses the injected randomness source', () => {
  const random = deterministicRandomIndex([0, 1, 2, 3, 4, 5, 6, 7]);

  assert.equal(generateInviteCode({ randomIndex: random.randomIndex }), CANONICAL);
  assert.equal(random.calls(), INVITE_CODE_LENGTH);

  const lastIndex = deterministicRandomIndex(
    repeatedIndices(INVITE_CODE_ALPHABET.length - 1, INVITE_CODE_LENGTH),
  );
  assert.equal(
    generateInviteCode({ randomIndex: lastIndex.randomIndex }),
    'Z'.repeat(INVITE_CODE_LENGTH),
  );
});

test('generateInviteCode retries deterministically while a code is taken', () => {
  const random = deterministicRandomIndex([
    ...repeatedIndices(0, INVITE_CODE_LENGTH),
    ...repeatedIndices(1, INVITE_CODE_LENGTH),
  ]);
  const taken = new Set(['00000000']);

  const code = generateInviteCode({
    randomIndex: random.randomIndex,
    isTaken: (candidate) => taken.has(candidate),
  });

  assert.equal(code, '11111111');
  assert.equal(random.calls(), INVITE_CODE_LENGTH * 2);
});

test('generateInviteCode fails after the default attempt limit when every code is taken', () => {
  const random = deterministicRandomIndex(
    repeatedIndices(0, INVITE_CODE_LENGTH * INVITE_CODE_MAX_ATTEMPTS),
  );

  assert.throws(
    () => generateInviteCode({ randomIndex: random.randomIndex, isTaken: () => true }),
    new RegExp(`after ${INVITE_CODE_MAX_ATTEMPTS} attempts`),
  );
  assert.equal(random.calls(), INVITE_CODE_LENGTH * INVITE_CODE_MAX_ATTEMPTS);
});

test('generateInviteCode honours an explicit attempt limit', () => {
  const random = deterministicRandomIndex(repeatedIndices(0, INVITE_CODE_LENGTH * 2));

  assert.throws(
    () =>
      generateInviteCode({
        randomIndex: random.randomIndex,
        isTaken: () => true,
        maxAttempts: 2,
      }),
    /after 2 attempts/,
  );
  assert.equal(random.calls(), INVITE_CODE_LENGTH * 2);
});

test('formatInviteCode groups characters in two blocks of four', () => {
  assert.equal(formatInviteCode(CANONICAL), '0123-4567');
});

test('formatInviteCode rejects non-canonical input', () => {
  assert.throws(() => formatInviteCode('0123456'), /invalid invite code/);
  assert.throws(() => formatInviteCode('012345678'), /invalid invite code/);
  assert.throws(() => formatInviteCode('0123-4567'), /invalid invite code/);
  assert.throws(() => formatInviteCode('0123456U'), /invalid invite code/);
});

test('normalizeInviteCode ignores case, spaces, and hyphens', () => {
  assert.equal(normalizeInviteCode('0123-4567'), CANONICAL);
  assert.equal(normalizeInviteCode(' 0123 4567 '), CANONICAL);
  assert.equal(normalizeInviteCode('0123 - 4567'), CANONICAL);
  assert.equal(normalizeInviteCode('abcdefgh'), 'ABCDEFGH');
});

test('normalizeInviteCode folds Crockford aliases O to 0 and I/L to 1', () => {
  assert.equal(normalizeInviteCode('OI234567'), CANONICAL);
  assert.equal(normalizeInviteCode('oL234567'), CANONICAL);
  assert.equal(normalizeInviteCode('OOOOOOOO'), '00000000');
  assert.equal(normalizeInviteCode('I'.repeat(8)), '1'.repeat(8));
  assert.equal(normalizeInviteCode('l'.repeat(8)), '1'.repeat(8));
});

test('normalizeInviteCode rejects values that cannot be invite codes', () => {
  const invalid = [
    '',
    '   ',
    '0123456',
    '012345678',
    '0123456U',
    '0123456!',
    '0123456Я',
    '0123-456',
  ];
  for (const value of invalid) {
    assert.equal(normalizeInviteCode(value), null, `expected null for ${JSON.stringify(value)}`);
  }
});
