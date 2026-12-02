import assert from 'node:assert/strict';
import test from 'node:test';
import { extractBearerToken } from './bearer-token.js';

test('extracts the token from a well-formed Bearer header', () => {
  assert.equal(extractBearerToken('Bearer session-token'), 'session-token');
  assert.equal(extractBearerToken('bearer session-token'), 'session-token');
  assert.equal(extractBearerToken('  BEARER   session-token  '), 'session-token');
});

test('rejects malformed or non-Bearer authorization headers', () => {
  const invalid = [
    undefined,
    '',
    '   ',
    'Bearer',
    'Bearer   ',
    'Basic session-token',
    'Bearer a b',
  ];
  for (const value of invalid) {
    assert.equal(extractBearerToken(value), undefined, JSON.stringify(value));
  }
});
