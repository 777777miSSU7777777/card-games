import assert from 'node:assert/strict';
import test from 'node:test';
import { loginBodySchema, registerBodySchema } from './auth.schemas.js';

test('register accepts and trims a name of 1..32 characters', () => {
  assert.deepEqual(registerBodySchema.parse({ name: '  Alice  ' }), { name: 'Alice' });
  assert.deepEqual(registerBodySchema.parse({ name: 'A' }), { name: 'A' });
  assert.deepEqual(registerBodySchema.parse({ name: 'a'.repeat(32) }), { name: 'a'.repeat(32) });
  assert.deepEqual(registerBodySchema.parse({ name: `  ${'a'.repeat(32)}  ` }), {
    name: 'a'.repeat(32),
  });
});

test('register rejects invalid names', () => {
  const invalid = [
    {},
    { name: '' },
    { name: '   ' },
    { name: 'a'.repeat(33) },
    { name: 42 },
    { name: null },
    null,
    undefined,
  ];
  for (const value of invalid) {
    assert.equal(registerBodySchema.safeParse(value).success, false, JSON.stringify(value));
  }
});

test('login accepts and trims a recovery code of 1..64 characters', () => {
  assert.deepEqual(loginBodySchema.parse({ recoveryCode: ' 0123-4567 89AB  ' }), {
    recoveryCode: '0123-4567 89AB',
  });
  assert.deepEqual(loginBodySchema.parse({ recoveryCode: 'a'.repeat(64) }), {
    recoveryCode: 'a'.repeat(64),
  });
});

test('login rejects invalid recovery codes', () => {
  const invalid = [
    {},
    { recoveryCode: '' },
    { recoveryCode: '   ' },
    { recoveryCode: 'a'.repeat(65) },
    { recoveryCode: 123 },
    { recoveryCode: null },
    null,
    undefined,
  ];
  for (const value of invalid) {
    assert.equal(loginBodySchema.safeParse(value).success, false, JSON.stringify(value));
  }
});
