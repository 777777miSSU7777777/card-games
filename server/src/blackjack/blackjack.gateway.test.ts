import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import type { LoggerService } from '@nestjs/common';
import type { WebSocket } from 'ws';
import type { AuthService } from '../auth/auth.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { RoomEventsService } from '../rooms/room-events.service.js';
import type { RoomsService } from '../rooms/rooms.service.js';
import type { Room } from '../rooms/rooms.types.js';
import { BLACKJACK_RULES, BlackjackEngineError } from './blackjack.engine.js';
import { dealerForbidden } from './blackjack.errors.js';
import { BlackjackGateway } from './blackjack.gateway.js';
import type { BlackjackService } from './blackjack.service.js';
import type { GameView, ServerEvent } from './blackjack.types.js';

const ROOM_ID = '5d0f0a4e-0f6e-4a3c-9a3e-2f6b8c1d7e90';
const DEALER_ID = 'e93c5b7a-2d41-4f60-8b1c-6a9d0e3f7c52';
const USER: AuthUser = {
  id: '0b6a9f0e-8a1d-4c2b-9f7e-3d5c1a2b4c6d',
  name: 'Alice',
  createdAt: '2026-01-01T00:00:00.000Z',
};
const ROOM: Room = {
  id: ROOM_ID,
  game: 'blackjack',
  inviteCode: null,
  role: 'owner',
  createdAt: '2026-01-01T00:00:00.000Z',
  members: [{ user: { id: USER.id, name: USER.name }, role: 'owner', joinedAt: USER.createdAt }],
};
const LOBBY: GameView = {
  roomId: ROOM_ID,
  round: 0,
  phase: 'lobby',
  players: [],
  dealerPlayer: null,
  dealer: { cards: [], total: 0, hidden: false },
  dealerCanDraw: false,
  currentTurnUserId: null,
  currentTurnHandIndex: null,
  scoreboard: [],
  readyUserIds: [],
  handSelections: [],
  rules: BLACKJACK_RULES,
};

class FakeSocket extends EventEmitter {
  readyState = 1;
  readonly sent: ServerEvent[] = [];
  closed: { readonly code: number; readonly reason: string } | null = null;

  send(payload: string): void {
    this.sent.push(JSON.parse(payload) as ServerEvent);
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
  async authenticate(token: string): Promise<AuthUser> {
    assert.equal(token, 'token');
    return USER;
  }
}

class FakeRoomsService {
  async get(): Promise<{ readonly room: Room }> {
    return { room: ROOM };
  }
}

class FakeBlackjackService {
  actionError: unknown = null;
  dealerUserId: string | null = null;
  dealerAction: 'dealer_hit' | 'dealer_stand' | null = null;
  ready: boolean | null = null;
  hands: number | null = null;

  async getState(): Promise<GameView> {
    return LOBBY;
  }

  async setConnected(): Promise<null> {
    return null;
  }

  async setDealer(_user: AuthUser, _roomId: string, userId: string): Promise<GameView> {
    this.dealerUserId = userId;
    if (this.actionError !== null) {
      throw this.actionError;
    }
    return { ...LOBBY, dealerPlayer: { userId, name: 'Dana', score: 0 } };
  }

  async act(): Promise<GameView> {
    if (this.actionError !== null) {
      throw this.actionError;
    }
    return LOBBY;
  }

  async setReady(_user: AuthUser, _roomId: string, ready: boolean): Promise<GameView> {
    this.ready = ready;
    if (this.actionError !== null) {
      throw this.actionError;
    }
    return { ...LOBBY, readyUserIds: ready ? [USER.id] : [] };
  }

  async setHands(_user: AuthUser, _roomId: string, hands: number): Promise<GameView> {
    this.hands = hands;
    if (this.actionError !== null) {
      throw this.actionError;
    }
    return { ...LOBBY, handSelections: [{ userId: USER.id, hands }] };
  }

  async dealerHit(): Promise<GameView> {
    if (this.actionError !== null) {
      throw this.actionError;
    }
    this.dealerAction = 'dealer_hit';
    return LOBBY;
  }

  async dealerStand(): Promise<GameView> {
    if (this.actionError !== null) {
      throw this.actionError;
    }
    this.dealerAction = 'dealer_stand';
    return LOBBY;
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
  readonly gateway: BlackjackGateway;
  readonly events: RoomEventsService;
  readonly blackjack: FakeBlackjackService;
}

function makeGateway(): TestGateway {
  const events = new RoomEventsService();
  const blackjack = new FakeBlackjackService();
  const gateway = new BlackjackGateway(
    new FakeAuthService() as unknown as AuthService,
    new FakeRoomsService() as unknown as RoomsService,
    blackjack as unknown as BlackjackService,
    events,
    makeLogger(),
  );
  gateway.onModuleInit();
  return { gateway, events, blackjack };
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await new Promise<void>((resolve) => setImmediate(resolve));
}

async function waitForFrame(
  socket: FakeSocket,
  predicate: (frame: ServerEvent) => boolean,
  label: string,
): Promise<ServerEvent> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const frame = socket.sent.find(predicate);
    if (frame) {
      return frame;
    }
    await flush();
  }
  throw new Error(`timed out waiting for ${label}`);
}

async function authenticate(gateway: BlackjackGateway, socket: FakeSocket): Promise<void> {
  gateway.handleConnection(socket as unknown as WebSocket);
  socket.emit(
    'message',
    JSON.stringify({ event: 'auth', data: { token: 'token', roomId: ROOM_ID } }),
  );
  await waitForFrame(socket, (frame) => frame.type === 'auth_ok', 'auth_ok');
  await waitForFrame(socket, (frame) => frame.type === 'state', 'state');
}

function internalsOf(gateway: BlackjackGateway): GatewayInternals {
  return gateway as unknown as GatewayInternals;
}

test('member_removed sends the terminal error and close 4401, then cleans presence', async () => {
  const { gateway, events } = makeGateway();
  const socket = new FakeSocket();
  await authenticate(gateway, socket);

  events.emit({ type: 'member_removed', roomId: ROOM_ID, userId: USER.id });

  const error = await waitForFrame(socket, (frame) => frame.type === 'error', 'revocation error');
  assert.equal(error.type, 'error');
  if (error.type === 'error') {
    assert.equal(error.data.code, 'ERR_ROOM_NOT_FOUND');
  }
  assert.deepEqual(socket.closed, { code: 4401, reason: 'Room access revoked' });

  await gateway.handleDisconnect(socket as unknown as WebSocket);
  assert.equal(internalsOf(gateway).presence.size, 0);
  assert.equal(internalsOf(gateway).contexts.size, 0);
  gateway.onModuleDestroy();
});

test('room_deleted revokes every socket in the room and cleans all presence', async () => {
  const { gateway, events } = makeGateway();
  const first = new FakeSocket();
  const second = new FakeSocket();
  await authenticate(gateway, first);
  await authenticate(gateway, second);

  events.emit({ type: 'room_deleted', roomId: ROOM_ID });

  for (const socket of [first, second]) {
    const error = await waitForFrame(socket, (frame) => frame.type === 'error', 'delete error');
    assert.equal(error.type, 'error');
    if (error.type === 'error') {
      assert.equal(error.data.code, 'ERR_ROOM_NOT_FOUND');
    }
    assert.deepEqual(socket.closed, { code: 4401, reason: 'Room was deleted' });
    await gateway.handleDisconnect(socket as unknown as WebSocket);
  }
  assert.equal(internalsOf(gateway).presence.size, 0);
  assert.equal(internalsOf(gateway).contexts.size, 0);
  gateway.onModuleDestroy();
});

test('an unrelated room or user event does not revoke a socket', async () => {
  const { gateway, events } = makeGateway();
  const socket = new FakeSocket();
  await authenticate(gateway, socket);

  events.emit({ type: 'member_joined', roomId: ROOM_ID, userId: 'other-user' });
  events.emit({ type: 'member_removed', roomId: ROOM_ID, userId: 'other-user' });
  events.emit({ type: 'room_deleted', roomId: 'other-room' });
  await flush();

  assert.equal(socket.closed, null);
  assert.equal(
    socket.sent.some((frame) => frame.type === 'error'),
    false,
  );
  await gateway.handleDisconnect(socket as unknown as WebSocket);
  gateway.onModuleDestroy();
});

test('deck exhaustion is surfaced as a game error without a 1011 close', async () => {
  const { gateway, blackjack } = makeGateway();
  const socket = new FakeSocket();
  await authenticate(gateway, socket);
  blackjack.actionError = new BlackjackEngineError(
    'ERR_BLACKJACK_DECK_EXHAUSTED',
    'The blackjack deck is exhausted',
  );

  socket.emit('message', JSON.stringify({ event: 'hit', data: {} }));

  const error = await waitForFrame(socket, (frame) => frame.type === 'error', 'deck error');
  assert.equal(error.type, 'error');
  if (error.type === 'error') {
    assert.equal(error.data.code, 'ERR_BLACKJACK_DECK_EXHAUSTED');
  }
  assert.equal(socket.closed, null);
  await gateway.handleDisconnect(socket as unknown as WebSocket);
  gateway.onModuleDestroy();
});

test('set_dealer calls the service and broadcasts the updated dealer state', async () => {
  const { gateway, blackjack } = makeGateway();
  const socket = new FakeSocket();
  await authenticate(gateway, socket);

  socket.emit('message', JSON.stringify({ event: 'set_dealer', data: { userId: DEALER_ID } }));

  const frame = await waitForFrame(
    socket,
    (candidate) => candidate.type === 'state' && candidate.data.dealerPlayer?.userId === DEALER_ID,
    'dealer state',
  );
  assert.equal(frame.type, 'state');
  assert.equal(blackjack.dealerUserId, DEALER_ID);
  await gateway.handleDisconnect(socket as unknown as WebSocket);
  gateway.onModuleDestroy();
});

test('set_dealer rejects a malformed payload without calling the service', async () => {
  const { gateway, blackjack } = makeGateway();
  const socket = new FakeSocket();
  await authenticate(gateway, socket);

  socket.emit('message', JSON.stringify({ event: 'set_dealer', data: { userId: 'not-a-uuid' } }));

  const error = await waitForFrame(socket, (frame) => frame.type === 'error', 'dealer error');
  assert.equal(error.type, 'error');
  if (error.type === 'error') {
    assert.equal(error.data.code, 'ERR_BLACKJACK_INVALID_ACTION');
  }
  assert.equal(blackjack.dealerUserId, null);
  assert.equal(socket.closed, null);
  await gateway.handleDisconnect(socket as unknown as WebSocket);
  gateway.onModuleDestroy();
});

test('set_dealer surfaces dealer errors as recoverable error frames', async () => {
  const { gateway, blackjack } = makeGateway();
  const socket = new FakeSocket();
  await authenticate(gateway, socket);
  blackjack.actionError = dealerForbidden();

  socket.emit('message', JSON.stringify({ event: 'set_dealer', data: { userId: DEALER_ID } }));

  const error = await waitForFrame(socket, (frame) => frame.type === 'error', 'forbidden error');
  assert.equal(error.type, 'error');
  if (error.type === 'error') {
    assert.equal(error.data.code, 'ERR_BLACKJACK_DEALER_FORBIDDEN');
  }
  assert.equal(socket.closed, null);
  await gateway.handleDisconnect(socket as unknown as WebSocket);
  gateway.onModuleDestroy();
});

test('split is accepted as a player action', async () => {
  const { gateway } = makeGateway();
  const socket = new FakeSocket();
  await authenticate(gateway, socket);

  socket.emit('message', JSON.stringify({ event: 'split', data: {} }));

  const state = await waitForFrame(socket, (frame) => frame.type === 'state', 'split state');
  assert.equal(state.type, 'state');
  await gateway.handleDisconnect(socket as unknown as WebSocket);
  gateway.onModuleDestroy();
});

test('dealer_hit and dealer_stand are dispatched to the service', async () => {
  const { gateway, blackjack } = makeGateway();
  const socket = new FakeSocket();
  await authenticate(gateway, socket);

  socket.emit('message', JSON.stringify({ event: 'dealer_stand', data: {} }));
  await waitForFrame(socket, (frame) => frame.type === 'state', 'dealer stand state');
  assert.equal(blackjack.dealerAction, 'dealer_stand');

  socket.emit('message', JSON.stringify({ event: 'dealer_hit', data: {} }));
  for (
    let attempt = 0;
    attempt < 20 && (blackjack.dealerAction as string) !== 'dealer_hit';
    attempt += 1
  ) {
    await flush();
  }
  assert.equal(blackjack.dealerAction as string, 'dealer_hit');

  await gateway.handleDisconnect(socket as unknown as WebSocket);
  gateway.onModuleDestroy();
});

test('set_ready calls the service and broadcasts the updated readiness', async () => {
  const { gateway, blackjack } = makeGateway();
  const socket = new FakeSocket();
  await authenticate(gateway, socket);

  socket.emit('message', JSON.stringify({ event: 'set_ready', data: { ready: true } }));

  const frame = await waitForFrame(
    socket,
    (candidate) => candidate.type === 'state' && candidate.data.readyUserIds.includes(USER.id),
    'readiness state',
  );
  assert.equal(frame.type, 'state');
  assert.equal(blackjack.ready, true);
  await gateway.handleDisconnect(socket as unknown as WebSocket);
  gateway.onModuleDestroy();
});

test('set_hands calls the service and broadcasts the updated selection', async () => {
  const { gateway, blackjack } = makeGateway();
  const socket = new FakeSocket();
  await authenticate(gateway, socket);

  socket.emit('message', JSON.stringify({ event: 'set_hands', data: { hands: 0 } }));

  await waitForFrame(
    socket,
    (candidate) =>
      candidate.type === 'state' &&
      candidate.data.handSelections.some((entry) => entry.userId === USER.id && entry.hands === 0),
    'hand selection state',
  );
  assert.equal(blackjack.hands, 0);
  await gateway.handleDisconnect(socket as unknown as WebSocket);
  gateway.onModuleDestroy();
});

test('set_hands rejects a malformed payload without calling the service', async () => {
  const { gateway, blackjack } = makeGateway();
  const socket = new FakeSocket();
  await authenticate(gateway, socket);

  socket.emit('message', JSON.stringify({ event: 'set_hands', data: { hands: 'many' } }));

  const error = await waitForFrame(socket, (frame) => frame.type === 'error', 'hands error');
  assert.equal(error.type, 'error');
  if (error.type === 'error') {
    assert.equal(error.data.code, 'ERR_BLACKJACK_INVALID_ACTION');
  }
  assert.equal(blackjack.hands, null);
  await gateway.handleDisconnect(socket as unknown as WebSocket);
  gateway.onModuleDestroy();
});

test('set_ready rejects a malformed payload without calling the service', async () => {
  const { gateway, blackjack } = makeGateway();
  const socket = new FakeSocket();
  await authenticate(gateway, socket);

  socket.emit('message', JSON.stringify({ event: 'set_ready', data: { ready: 'yes' } }));

  const error = await waitForFrame(socket, (frame) => frame.type === 'error', 'ready error');
  assert.equal(error.type, 'error');
  if (error.type === 'error') {
    assert.equal(error.data.code, 'ERR_BLACKJACK_INVALID_ACTION');
  }
  assert.equal(blackjack.ready, null);
  assert.equal(socket.closed, null);
  await gateway.handleDisconnect(socket as unknown as WebSocket);
  gateway.onModuleDestroy();
});
