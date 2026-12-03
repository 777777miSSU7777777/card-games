import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import type { LoggerService } from '@nestjs/common';
import { UnauthorizedException } from '@nestjs/common';
import type { WebSocket } from 'ws';
import type { AuthService } from '../auth/auth.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { RoomEventsService } from './room-events.service.js';
import type { RoomSocketServerEvent } from './room-socket.types.js';
import { RoomsGateway } from './rooms.gateway.js';
import type { RoomsService } from './rooms.service.js';
import type { Room, RoomMember } from './rooms.types.js';

const ROOM_ID = '5d0f0a4e-0f6e-4a3c-9a3e-2f6b8c1d7e90';
const OWNER: AuthUser = {
  id: '0b6a9f0e-8a1d-4c2b-9f7e-3d5c1a2b4c6d',
  name: 'Alice',
  createdAt: '2026-01-01T00:00:00.000Z',
};
const GUEST: AuthUser = {
  id: 'e93c5b7a-2d41-4f60-8b1c-6a9d0e3f7c52',
  name: 'Bob',
  createdAt: '2026-01-01T00:00:00.000Z',
};

function member(user: AuthUser, role: RoomMember['role']): RoomMember {
  return {
    user: { id: user.id, name: user.name },
    role,
    joinedAt: user.createdAt,
  };
}

const OWNER_MEMBER = member(OWNER, 'owner');
const GUEST_MEMBER = member(GUEST, 'invited');

class FakeSocket extends EventEmitter {
  readyState = 1;
  readonly sent: RoomSocketServerEvent[] = [];
  closed: { readonly code: number; readonly reason: string } | null = null;

  send(payload: string): void {
    this.sent.push(JSON.parse(payload) as RoomSocketServerEvent);
  }

  close(code: number, reason: string): void {
    this.closed = { code, reason };
    this.readyState = 3;
    this.emit('close', code, reason);
  }

  terminate(): void {
    this.readyState = 3;
  }
}

class FakeAuthService {
  fail = false;

  async authenticate(token: string): Promise<AuthUser> {
    if (this.fail) {
      throw new UnauthorizedException({
        code: 'ERR_UNAUTHORIZED',
        message: 'Invalid session token',
      });
    }
    if (token === 'token-guest') {
      return GUEST;
    }
    return OWNER;
  }
}

class FakeRoomsService {
  members: RoomMember[] = [OWNER_MEMBER];

  async get(_user: AuthUser, roomId: string): Promise<{ readonly room: Room }> {
    return {
      room: {
        id: roomId,
        game: 'durak',
        inviteCode: null,
        role: 'owner',
        createdAt: '2026-01-01T00:00:00.000Z',
        members: this.members,
      },
    };
  }

  async getMembers(): Promise<readonly RoomMember[]> {
    return this.members;
  }
}

interface GatewayInternals {
  readonly presence: Map<string, Map<string, Set<WebSocket>>>;
  readonly contexts: Map<WebSocket, unknown>;
}

function makeLogger(): LoggerService {
  return { error: () => {}, warn: () => {} } as unknown as LoggerService;
}

interface TestGateway {
  readonly gateway: RoomsGateway;
  readonly events: RoomEventsService;
  readonly rooms: FakeRoomsService;
  readonly auth: FakeAuthService;
}

function makeGateway(): TestGateway {
  const events = new RoomEventsService();
  const rooms = new FakeRoomsService();
  const auth = new FakeAuthService();
  const gateway = new RoomsGateway(
    auth as unknown as AuthService,
    rooms as unknown as RoomsService,
    events,
    makeLogger(),
  );
  gateway.onModuleInit();
  return { gateway, events, rooms, auth };
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await new Promise<void>((resolve) => setImmediate(resolve));
}

async function waitForFrame(
  socket: FakeSocket,
  predicate: (frame: RoomSocketServerEvent) => boolean,
  label: string,
): Promise<RoomSocketServerEvent> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const frame = socket.sent.find(predicate);
    if (frame) {
      return frame;
    }
    await flush();
  }
  throw new Error(`timed out waiting for ${label}`);
}

async function authenticate(
  gateway: RoomsGateway,
  socket: FakeSocket,
  token = 'token',
): Promise<void> {
  gateway.handleConnection(socket as unknown as WebSocket);
  socket.emit('message', JSON.stringify({ event: 'auth', data: { token, roomId: ROOM_ID } }));
  await waitForFrame(socket, (frame) => frame.type === 'auth_ok', 'auth_ok');
  await waitForFrame(socket, (frame) => frame.type === 'members', 'members');
}

function internalsOf(gateway: RoomsGateway): GatewayInternals {
  return gateway as unknown as GatewayInternals;
}

test('auth sends the member list and broadcasts presence with the new socket', async () => {
  const { gateway } = makeGateway();
  const socket = new FakeSocket();
  await authenticate(gateway, socket);

  const members = await waitForFrame(socket, (frame) => frame.type === 'members', 'members');
  assert.equal(members.type, 'members');
  if (members.type === 'members') {
    assert.equal(members.data.roomId, ROOM_ID);
    assert.deepEqual(members.data.members, [OWNER_MEMBER]);
  }

  const presence = await waitForFrame(socket, (frame) => frame.type === 'presence', 'presence');
  assert.equal(presence.type, 'presence');
  if (presence.type === 'presence') {
    assert.deepEqual(presence.data.onlineUserIds, [OWNER.id]);
  }

  await gateway.handleDisconnect(socket as unknown as WebSocket);
  gateway.onModuleDestroy();
});

test('a second member appears in presence for every socket in the room', async () => {
  const { gateway, rooms } = makeGateway();
  rooms.members = [OWNER_MEMBER, GUEST_MEMBER];
  const ownerSocket = new FakeSocket();
  await authenticate(gateway, ownerSocket);

  const guestSocket = new FakeSocket();
  await authenticate(gateway, guestSocket, 'token-guest');

  const presence = await waitForFrame(
    ownerSocket,
    (frame) => frame.type === 'presence' && frame.data.onlineUserIds.length === 2,
    'two-user presence',
  );
  if (presence.type === 'presence') {
    assert.deepEqual(presence.data.onlineUserIds, [OWNER.id, GUEST.id]);
  }

  await gateway.handleDisconnect(ownerSocket as unknown as WebSocket);
  await gateway.handleDisconnect(guestSocket as unknown as WebSocket);
  gateway.onModuleDestroy();
});

test('disconnecting the last socket removes the user from presence', async () => {
  const { gateway, rooms } = makeGateway();
  rooms.members = [OWNER_MEMBER, GUEST_MEMBER];
  const ownerSocket = new FakeSocket();
  const guestSocket = new FakeSocket();
  await authenticate(gateway, ownerSocket);
  await authenticate(gateway, guestSocket, 'token-guest');

  await gateway.handleDisconnect(guestSocket as unknown as WebSocket);

  const presence = await waitForFrame(
    ownerSocket,
    (frame) =>
      frame.type === 'presence' &&
      frame.data.onlineUserIds.length === 1 &&
      frame.data.onlineUserIds[0] === OWNER.id,
    'presence after disconnect',
  );
  if (presence.type === 'presence') {
    assert.deepEqual(presence.data.onlineUserIds, [OWNER.id]);
  }

  await gateway.handleDisconnect(ownerSocket as unknown as WebSocket);
  assert.equal(internalsOf(gateway).presence.size, 0);
  assert.equal(internalsOf(gateway).contexts.size, 0);
  gateway.onModuleDestroy();
});

test('member_joined broadcasts the refreshed member list without closing sockets', async () => {
  const { gateway, events, rooms } = makeGateway();
  const socket = new FakeSocket();
  await authenticate(gateway, socket);

  rooms.members = [OWNER_MEMBER, GUEST_MEMBER];
  events.emit({ type: 'member_joined', roomId: ROOM_ID, userId: GUEST.id });

  const members = await waitForFrame(
    socket,
    (frame) => frame.type === 'members' && frame.data.members.length === 2,
    'joined members',
  );
  if (members.type === 'members') {
    assert.deepEqual(members.data.members, [OWNER_MEMBER, GUEST_MEMBER]);
  }
  assert.equal(socket.closed, null);

  await gateway.handleDisconnect(socket as unknown as WebSocket);
  gateway.onModuleDestroy();
});

test('member_removed closes the removed user and broadcasts the updated list', async () => {
  const { gateway, events, rooms } = makeGateway();
  rooms.members = [OWNER_MEMBER, GUEST_MEMBER];
  const ownerSocket = new FakeSocket();
  const guestSocket = new FakeSocket();
  await authenticate(gateway, ownerSocket);
  await authenticate(gateway, guestSocket, 'token-guest');

  rooms.members = [OWNER_MEMBER];
  events.emit({ type: 'member_removed', roomId: ROOM_ID, userId: GUEST.id });

  const error = await waitForFrame(guestSocket, (frame) => frame.type === 'error', 'revoke error');
  if (error.type === 'error') {
    assert.equal(error.data.code, 'ERR_ROOM_NOT_FOUND');
  }
  assert.deepEqual(guestSocket.closed, { code: 4401, reason: 'Room access revoked' });

  const members = await waitForFrame(
    ownerSocket,
    (frame) => frame.type === 'members' && frame.data.members.length === 1,
    'members after removal',
  );
  if (members.type === 'members') {
    assert.deepEqual(members.data.members, [OWNER_MEMBER]);
  }

  const presence = await waitForFrame(
    ownerSocket,
    (frame) =>
      frame.type === 'presence' &&
      frame.data.onlineUserIds.length === 1 &&
      frame.data.onlineUserIds[0] === OWNER.id,
    'presence after removal',
  );
  if (presence.type === 'presence') {
    assert.deepEqual(presence.data.onlineUserIds, [OWNER.id]);
  }

  await gateway.handleDisconnect(ownerSocket as unknown as WebSocket);
  await gateway.handleDisconnect(guestSocket as unknown as WebSocket);
  gateway.onModuleDestroy();
});

test('room_deleted closes every socket in the room', async () => {
  const { gateway, events, rooms } = makeGateway();
  rooms.members = [OWNER_MEMBER, GUEST_MEMBER];
  const ownerSocket = new FakeSocket();
  const guestSocket = new FakeSocket();
  await authenticate(gateway, ownerSocket);
  await authenticate(gateway, guestSocket, 'token-guest');

  events.emit({ type: 'room_deleted', roomId: ROOM_ID });

  for (const socket of [ownerSocket, guestSocket]) {
    const error = await waitForFrame(socket, (frame) => frame.type === 'error', 'delete error');
    if (error.type === 'error') {
      assert.equal(error.data.code, 'ERR_ROOM_NOT_FOUND');
    }
    assert.deepEqual(socket.closed, { code: 4401, reason: 'Room was deleted' });
    await gateway.handleDisconnect(socket as unknown as WebSocket);
  }
  assert.equal(internalsOf(gateway).presence.size, 0);
  gateway.onModuleDestroy();
});

test('an invalid token closes the socket with 4401 and ERR_UNAUTHORIZED', async () => {
  const { gateway, auth } = makeGateway();
  auth.fail = true;
  const socket = new FakeSocket();
  gateway.handleConnection(socket as unknown as WebSocket);
  socket.emit(
    'message',
    JSON.stringify({ event: 'auth', data: { token: 'bad', roomId: ROOM_ID } }),
  );

  const error = await waitForFrame(socket, (frame) => frame.type === 'error', 'auth error');
  if (error.type === 'error') {
    assert.equal(error.data.code, 'ERR_UNAUTHORIZED');
  }
  assert.deepEqual(socket.closed, { code: 4401, reason: 'Authentication failed' });

  await gateway.handleDisconnect(socket as unknown as WebSocket);
  gateway.onModuleDestroy();
});

test('an unknown event after auth is a recoverable error', async () => {
  const { gateway } = makeGateway();
  const socket = new FakeSocket();
  await authenticate(gateway, socket);

  socket.emit('message', JSON.stringify({ event: 'set_dealer', data: {} }));

  const error = await waitForFrame(socket, (frame) => frame.type === 'error', 'unknown event');
  if (error.type === 'error') {
    assert.equal(error.data.code, 'ERR_ROOM_INVALID_ACTION');
  }
  assert.equal(socket.closed, null);

  await gateway.handleDisconnect(socket as unknown as WebSocket);
  gateway.onModuleDestroy();
});
