import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createRoomBodySchema,
  joinRoomBodySchema,
  roomIdParamsSchema,
  roomMemberParamsSchema,
} from './rooms.schemas.js';

const ROOM_ID = '2f1c4a4e-5b0f-4d1d-9c2a-7a9c0f5d6e11';
const USER_ID = '8b3d6f2a-1c4e-4a6b-9d8f-0e2c5a7b9d13';

test('create room accepts every supported game', () => {
  for (const game of ['blackjack', 'durak', 'texas_holdem']) {
    assert.deepEqual(createRoomBodySchema.parse({ game }), { game });
  }
});

test('create room rejects unknown games and malformed bodies', () => {
  const invalid = [
    {},
    { game: 'poker' },
    { game: 'BLACKJACK' },
    { game: '' },
    { game: 42 },
    { game: null },
    null,
    undefined,
  ];
  for (const value of invalid) {
    assert.equal(createRoomBodySchema.safeParse(value).success, false, JSON.stringify(value));
  }
});

test('join accepts and trims an invite code of 1..64 characters', () => {
  assert.deepEqual(joinRoomBodySchema.parse({ inviteCode: ' 0123-4567 ' }), {
    inviteCode: '0123-4567',
  });
  assert.deepEqual(joinRoomBodySchema.parse({ inviteCode: 'o'.repeat(64) }), {
    inviteCode: 'o'.repeat(64),
  });
});

test('join rejects missing or empty invite codes and malformed bodies', () => {
  const invalid = [
    {},
    { inviteCode: '' },
    { inviteCode: '   ' },
    { inviteCode: 'o'.repeat(65) },
    { inviteCode: 42 },
    { inviteCode: null },
    null,
    undefined,
  ];
  for (const value of invalid) {
    assert.equal(joinRoomBodySchema.safeParse(value).success, false, JSON.stringify(value));
  }
});

test('room id params require a uuid', () => {
  assert.deepEqual(roomIdParamsSchema.parse({ id: ROOM_ID }), { id: ROOM_ID });
  for (const id of ['', 'not-a-uuid', '2f1c4a4e', 42, null, undefined]) {
    assert.equal(roomIdParamsSchema.safeParse({ id }).success, false, JSON.stringify(id));
  }
});

test('member params require a uuid room and a uuid user', () => {
  assert.deepEqual(roomMemberParamsSchema.parse({ id: ROOM_ID, userId: USER_ID }), {
    id: ROOM_ID,
    userId: USER_ID,
  });

  const invalid = [
    { id: 'not-a-uuid', userId: USER_ID },
    { id: ROOM_ID, userId: 'not-a-uuid' },
    { id: ROOM_ID },
    { id: ROOM_ID, userId: 42 },
  ];
  for (const value of invalid) {
    assert.equal(roomMemberParamsSchema.safeParse(value).success, false, JSON.stringify(value));
  }
});
