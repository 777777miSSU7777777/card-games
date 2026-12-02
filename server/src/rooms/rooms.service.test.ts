import assert from 'node:assert/strict';
import test from 'node:test';
import { toRoom, toRoomSummary } from './rooms.service.js';

const ROOM = {
  id: '2f1c4a4e-5b0f-4d1d-9c2a-7a9c0f5d6e11',
  game: 'blackjack',
  inviteCode: '01234567',
  createdAt: new Date('2026-01-01T10:00:00.000Z'),
} as const;

const OWNER = {
  userId: '8b3d6f2a-1c4e-4a6b-9d8f-0e2c5a7b9d13',
  name: 'Alice',
  role: 'owner',
  joinedAt: new Date('2026-01-01T10:00:00.000Z'),
} as const;

const INVITED = {
  userId: 'c4a1e9d7-3b2f-4c8a-a5d6-1f0e9b8c7d62',
  name: 'Bob',
  role: 'invited',
  joinedAt: new Date('2026-01-02T12:30:00.000Z'),
} as const;

test('the owner sees the formatted invite code and their owner role', () => {
  assert.deepEqual(toRoom(ROOM, [OWNER], 'owner'), {
    id: ROOM.id,
    game: 'blackjack',
    inviteCode: '0123-4567',
    role: 'owner',
    createdAt: '2026-01-01T10:00:00.000Z',
    members: [
      {
        user: { id: OWNER.userId, name: 'Alice' },
        role: 'owner',
        joinedAt: '2026-01-01T10:00:00.000Z',
      },
    ],
  });
});

test('an invited member never sees the invite code and gets their invited role', () => {
  const room = toRoom(ROOM, [OWNER, INVITED], 'invited');

  assert.equal(room.inviteCode, null);
  assert.equal(room.role, 'invited');
  assert.equal(room.game, 'blackjack');
  assert.equal(room.createdAt, '2026-01-01T10:00:00.000Z');
});

test('members are ordered by joinedAt ascending with the user id as tie-break', () => {
  const sameInstant = '2026-01-03T00:00:00.000Z';
  const later = {
    userId: 'b0000000-0000-4000-8000-000000000002',
    name: 'Carol',
    role: 'invited',
    joinedAt: new Date(sameInstant),
  } as const;
  const earlier = {
    userId: 'b0000000-0000-4000-8000-000000000001',
    name: 'Dave',
    role: 'invited',
    joinedAt: new Date(sameInstant),
  } as const;

  const room = toRoom(ROOM, [INVITED, later, OWNER, earlier], 'owner');

  assert.deepEqual(
    room.members.map((member) => member.user.name),
    ['Alice', 'Bob', 'Dave', 'Carol'],
  );
  assert.deepEqual(
    room.members.map((member) => member.role),
    ['owner', 'invited', 'invited', 'invited'],
  );
});

test('members mapping keeps user names and ISO joinedAt timestamps', () => {
  const room = toRoom(ROOM, [OWNER, INVITED], 'owner');

  assert.deepEqual(room.members[1], {
    user: { id: INVITED.userId, name: 'Bob' },
    role: 'invited',
    joinedAt: '2026-01-02T12:30:00.000Z',
  });
});

test('toRoom does not mutate the provided members array', () => {
  const members = [INVITED, OWNER];
  toRoom(ROOM, members, 'owner');

  assert.deepEqual(members, [INVITED, OWNER]);
});

test('toRoomSummary maps the room, viewer role, and member count', () => {
  assert.deepEqual(toRoomSummary(ROOM, 'invited', 3), {
    id: ROOM.id,
    game: 'blackjack',
    role: 'invited',
    memberCount: 3,
    createdAt: '2026-01-01T10:00:00.000Z',
  });
});
