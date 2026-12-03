import assert from 'node:assert/strict';
import test from 'node:test';
import type { AuthUser } from '../auth/auth.types.js';
import type { Database } from '../infra/db/db.module.js';
import { type RoomEvent, RoomEventsService } from './room-events.service.js';
import { RoomsService } from './rooms.service.js';
import type { RoomRole } from './rooms.types.js';

const ROOM_ID = '2f1c4a4e-5b0f-4d1d-9c2a-7a9c0f5d6e11';
const OWNER: AuthUser = {
  id: '8b3d6f2a-1c4e-4a6b-9d8f-0e2c5a7b9d13',
  name: 'Alice',
  createdAt: '2026-01-01T00:00:00.000Z',
};
const INVITED: AuthUser = {
  id: 'c4a1e9d7-3b2f-4c8a-a5d6-1f0e9b8c7d62',
  name: 'Bob',
  createdAt: '2026-01-01T00:00:00.000Z',
};

function makeDb(roles: readonly (RoomRole | null)[]): Database {
  let index = 0;
  return {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => {
            const role = roles[index];
            index += 1;
            return role ? [{ role }] : [];
          },
        }),
      }),
    }),
    delete: () => ({
      where: async () => ({}),
    }),
  } as unknown as Database;
}

function makeService(roles: readonly (RoomRole | null)[]): {
  service: RoomsService;
  events: RoomEvent[];
} {
  const roomEvents = new RoomEventsService();
  const events: RoomEvent[] = [];
  roomEvents.subscribe((event) => events.push(event));
  const service = new RoomsService(makeDb(roles) as Database, roomEvents);
  return { service, events };
}

/**
 * Fake database for a successful join: it answers the four selects of `join` in order —
 * room lookup, membership lookup, the refreshed room, and its members — and accepts an insert.
 */
function makeJoinDb(): Database {
  let selectCall = 0;
  const roomRow = {
    id: ROOM_ID,
    game: 'blackjack',
    inviteCode: '01234567',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  };
  const memberRows = [
    {
      userId: INVITED.id,
      name: INVITED.name,
      role: 'invited',
      joinedAt: new Date('2026-01-02T12:30:00.000Z'),
    },
  ];

  return {
    select: () => {
      selectCall += 1;
      const rows =
        selectCall === 1
          ? [{ id: ROOM_ID }]
          : selectCall === 2
            ? []
            : selectCall === 3
              ? [{ room: roomRow, role: 'invited' }]
              : memberRows;
      const query = {
        from: () => query,
        innerJoin: () => query,
        where: () => (selectCall === 4 ? Promise.resolve(rows) : query),
        limit: async () => rows,
      };
      return query;
    },
    insert: () => ({ values: async () => ({}) }),
  } as unknown as Database;
}

test('join emits member_joined after the membership is inserted', async () => {
  const roomEvents = new RoomEventsService();
  const events: RoomEvent[] = [];
  roomEvents.subscribe((event) => events.push(event));
  const service = new RoomsService(makeJoinDb(), roomEvents);

  const result = await service.join(INVITED, { inviteCode: '0123-4567' });

  assert.equal(result.room.role, 'invited');
  assert.deepEqual(events, [{ type: 'member_joined', roomId: ROOM_ID, userId: INVITED.id }]);
});

test('leave emits member_removed only after a successful delete', async () => {
  const { service, events } = makeService(['invited']);
  await service.leave(INVITED, ROOM_ID);
  assert.deepEqual(events, [{ type: 'member_removed', roomId: ROOM_ID, userId: INVITED.id }]);
});

test('a failed leave does not emit a room event', async () => {
  const { service, events } = makeService(['owner']);
  await assert.rejects(() => service.leave(OWNER, ROOM_ID));
  assert.deepEqual(events, []);
});

test('a denied kick does not emit a room event', async () => {
  const { service, events } = makeService(['invited', 'invited']);
  await assert.rejects(() => service.kickMember(INVITED, ROOM_ID, OWNER.id));
  assert.deepEqual(events, []);
});

test('a successful kick emits member_removed', async () => {
  const { service, events } = makeService(['owner', 'invited']);
  await service.kickMember(OWNER, ROOM_ID, INVITED.id);
  assert.deepEqual(events, [{ type: 'member_removed', roomId: ROOM_ID, userId: INVITED.id }]);
});

test('a failed delete does not emit room_deleted', async () => {
  const { service, events } = makeService(['invited']);
  await assert.rejects(() => service.deleteRoom(INVITED, ROOM_ID));
  assert.deepEqual(events, []);
});

test('a successful delete emits room_deleted', async () => {
  const { service, events } = makeService(['owner']);
  await service.deleteRoom(OWNER, ROOM_ID);
  assert.deepEqual(events, [{ type: 'room_deleted', roomId: ROOM_ID }]);
});
