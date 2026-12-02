import assert from 'node:assert/strict';
import test from 'node:test';
import { type LoggerService, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types.js';
import type { RoomsService } from '../rooms/rooms.service.js';
import type { Room } from '../rooms/rooms.types.js';
import {
  BlackjackEngineError,
  handTotal,
  isBlackjack,
  type RandomInt,
} from './blackjack.engine.js';
import { errorCodeOf } from './blackjack.errors.js';
import { BlackjackService, createLobbyState } from './blackjack.service.js';
import type { GameStore } from './blackjack.store.js';
import type {
  Card,
  GameState,
  PlayerState,
  Rank,
  ScoreboardEntry,
  Suit,
} from './blackjack.types.js';

const ROOM_ID = '5d0f0a4e-0f6e-4a3c-9a3e-2f6b8c1d7e90';

const alice: AuthUser = {
  id: '0b6a9f0e-8a1d-4c2b-9f7e-3d5c1a2b4c6d',
  name: 'Alice',
  createdAt: '2026-01-01T00:00:00.000Z',
};
const bob: AuthUser = {
  id: '7c1e2d3f-4a5b-6c7d-8e9f-0a1b2c3d4e5f',
  name: 'Bob',
  createdAt: '2026-01-01T00:00:00.000Z',
};
const carol: AuthUser = {
  id: 'f3f4b5c6-d7e8-4f90-a1b2-c3d4e5f60718',
  name: 'Carol',
  createdAt: '2026-01-01T00:00:00.000Z',
};
const dave: AuthUser = {
  id: '2a3b4c5d-6e7f-4081-92a3-b4c5d6e7f809',
  name: 'Dave',
  createdAt: '2026-01-01T00:00:00.000Z',
};

class FakeStore implements GameStore {
  readonly states = new Map<string, GameState>();
  loadCount = 0;
  saveCount = 0;
  failLoad = false;
  failSave = false;

  async load(roomId: string): Promise<GameState | null> {
    this.loadCount += 1;
    if (this.failLoad) {
      throw new Error('Redis unavailable');
    }
    const state = this.states.get(roomId);
    return state ? structuredClone(state) : null;
  }

  async save(state: GameState): Promise<void> {
    this.saveCount += 1;
    if (this.failSave) {
      throw new Error('Redis unavailable');
    }
    this.states.set(state.roomId, structuredClone(state));
  }
}

class FakeRoomsService {
  constructor(private readonly rooms: readonly Room[]) {}

  async get(actor: AuthUser, roomId: string): Promise<{ readonly room: Room }> {
    const room = this.rooms.find((candidate) => candidate.id === roomId);
    if (!room) {
      throw new NotFoundException({ code: 'ERR_ROOM_NOT_FOUND', message: 'Room not found' });
    }
    if (!room.members.some((member) => member.user.id === actor.id)) {
      throw new NotFoundException({ code: 'ERR_ROOM_NOT_FOUND', message: 'Room not found' });
    }
    return { room };
  }
}

function makeLogger(): LoggerService {
  return { error: () => {}, warn: () => {} } as unknown as LoggerService;
}

function seededRandomInt(seed: number): RandomInt {
  let state = seed >>> 0;
  return (min, max) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return min + (state % (max - min));
  };
}

function card(rank: Rank, suit: Suit = 'spades'): Card {
  return { rank, suit };
}

function makePlayer(
  user: AuthUser,
  cards: readonly Card[],
  overrides: Partial<PlayerState> = {},
): PlayerState {
  const total = handTotal(cards);
  const status = total > 21 ? 'bust' : isBlackjack(cards) ? 'blackjack' : 'playing';
  return {
    userId: user.id,
    name: user.name,
    cards: [...cards],
    total,
    bet: 10,
    status,
    outcome: null,
    net: 0,
    ...overrides,
  };
}

function makeDealer(cards: readonly Card[]): GameState['dealer'] {
  return { cards: [...cards], total: handTotal(cards) };
}

function makeState(overrides: Partial<GameState> = {}): GameState {
  return {
    ...createLobbyState(ROOM_ID),
    round: 1,
    phase: 'player_turns',
    dealer: makeDealer([card('10'), card('7')]),
    ...overrides,
  };
}

function makeRoom(roomId: string, game: Room['game'], members: readonly AuthUser[]): Room {
  return {
    id: roomId,
    game,
    inviteCode: null,
    role: 'owner',
    createdAt: '2026-01-01T00:00:00.000Z',
    members: members.map((member, index) => ({
      user: { id: member.id, name: member.name },
      role: index === 0 ? 'owner' : 'invited',
      joinedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString(),
    })),
  };
}

function makeService(
  store: FakeStore,
  rooms: FakeRoomsService,
  randomInt: RandomInt = seededRandomInt(7),
): BlackjackService {
  return new BlackjackService(store, randomInt, rooms as unknown as RoomsService, makeLogger());
}

function playerById(
  state: { readonly players: readonly PlayerState[] },
  userId: string,
): PlayerState {
  const player = state.players.find((candidate) => candidate.userId === userId);
  assert.ok(player, `missing player ${userId}`);
  return player;
}

function scoreboardState(entries: readonly ScoreboardEntry[]): readonly ScoreboardEntry[] {
  return [...entries];
}

test('startRound uses connected room members in room order and seeds scoreboard entries', async () => {
  const store = new FakeStore();
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob, carol, dave])]);
  const service = makeService(store, rooms);

  const view = await service.startRound(alice, ROOM_ID, [carol.id, alice.id]);

  assert.equal(view.roomId, ROOM_ID);
  assert.equal(view.round, 1);
  assert.equal(view.phase, 'player_turns');
  assert.deepEqual(
    view.players.map((player) => player.userId),
    [alice.id, carol.id],
  );
  assert.deepEqual(
    view.players.map((player) => player.name),
    ['Alice', 'Carol'],
  );
  for (const player of view.players) {
    assert.equal(player.cards.length, 2);
    assert.equal(player.bet, 10);
  }
  assert.deepEqual(
    view.scoreboard.map((entry) => [entry.userId, entry.score]),
    [
      [alice.id, 0],
      [carol.id, 0],
    ],
  );
  assert.equal(store.loadCount, 1);
  assert.equal(store.saveCount, 1);
  assert.equal(store.states.get(ROOM_ID)?.phase, 'player_turns');
});

test('startRound preserves the scoreboard, increments round, and starts from settled', async () => {
  const store = new FakeStore();
  const scoreboard = [{ userId: alice.id, name: 'Alice', score: 15 }];
  store.states.set(
    ROOM_ID,
    makeState({
      round: 1,
      phase: 'settled',
      currentTurnUserId: null,
      scoreboard: scoreboardState(scoreboard),
    }),
  );
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  const view = await service.startRound(alice, ROOM_ID, [alice.id, bob.id]);

  assert.equal(view.round, 2);
  assert.equal(view.phase, 'player_turns');
  assert.deepEqual(
    view.scoreboard.map((entry) => [entry.userId, entry.score]),
    [
      [alice.id, 15],
      [bob.id, 0],
    ],
  );
});

test('startRound rejects a round in progress', async () => {
  const store = new FakeStore();
  store.states.set(ROOM_ID, makeState());
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  await assert.rejects(
    () => service.startRound(alice, ROOM_ID, [alice.id, bob.id]),
    (error: unknown) => errorCodeOf(error) === 'ERR_BLACKJACK_WRONG_PHASE',
  );
});

test('startRound rejects an empty presence snapshot', async () => {
  const store = new FakeStore();
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  await assert.rejects(
    () => service.startRound(alice, ROOM_ID, []),
    (error: unknown) => errorCodeOf(error) === 'ERR_BLACKJACK_NO_PLAYERS',
  );
  assert.equal(store.saveCount, 0);
});

test('all-blackjack deal settles immediately and credits the scoreboard', async () => {
  const store = new FakeStore();
  const roomId = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
  const rooms = new FakeRoomsService([makeRoom(roomId, 'blackjack', [alice])]);
  const service = makeService(store, rooms, seededRandomInt(15));

  const view = await service.startRound(alice, roomId, [alice.id]);

  assert.equal(view.phase, 'settled');
  assert.equal(view.players.length, 1);
  const player = playerById(view, alice.id);
  assert.equal(player.status, 'blackjack');
  assert.equal(player.outcome, 'blackjack');
  assert.equal(player.net, 15);
  assert.deepEqual(view.scoreboard, [{ userId: alice.id, name: 'Alice', score: 15 }]);
  assert.equal(store.states.get(roomId)?.phase, 'settled');
});

test('getState returns a transient lobby without writing when Redis has no key', async () => {
  const store = new FakeStore();
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice])]);
  const service = makeService(store, rooms);

  const view = await service.getState(alice, ROOM_ID);

  assert.equal(view.phase, 'lobby');
  assert.equal(view.round, 0);
  assert.deepEqual(view.players, []);
  assert.deepEqual(view.dealer, { cards: [], total: 0, hidden: false });
  assert.equal(store.saveCount, 0);
});

test('getState and startRound reject a non-blackjack room', async () => {
  const store = new FakeStore();
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'durak', [alice])]);
  const service = makeService(store, rooms);

  await assert.rejects(
    () => service.getState(alice, ROOM_ID),
    (error: unknown) => errorCodeOf(error) === 'ERR_BLACKJACK_NOT_BLACKJACK',
  );
  await assert.rejects(
    () => service.startRound(alice, ROOM_ID, [alice.id]),
    (error: unknown) => errorCodeOf(error) === 'ERR_BLACKJACK_NOT_BLACKJACK',
  );
});

test('rooms the actor is not a member of are reported as not found', async () => {
  const store = new FakeStore();
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice])]);
  const service = makeService(store, rooms);

  await assert.rejects(
    () => service.getState(bob, ROOM_ID),
    (error: unknown) => errorCodeOf(error) === 'ERR_ROOM_NOT_FOUND',
  );
  await assert.rejects(
    () => service.act(bob, ROOM_ID, 'stand'),
    (error: unknown) => errorCodeOf(error) === 'ERR_ROOM_NOT_FOUND',
  );
});

test('act hit draws a card, keeps the turn, and persists the updated state', async () => {
  const store = new FakeStore();
  store.states.set(
    ROOM_ID,
    makeState({
      players: [
        makePlayer(alice, [card('5', 'clubs'), card('6', 'diamonds')]),
        makePlayer(bob, [card('10', 'clubs'), card('8', 'diamonds')]),
      ],
      dealer: makeDealer([card('10'), card('7')]),
      deck: [card('4', 'hearts')],
      currentTurnUserId: alice.id,
    }),
  );
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  const view = await service.act(alice, ROOM_ID, 'hit');

  assert.equal(view.phase, 'player_turns');
  assert.equal(playerById(view, alice.id).total, 15);
  assert.equal(playerById(view, alice.id).status, 'playing');
  assert.equal(view.currentTurnUserId, alice.id);
  assert.equal(store.saveCount, 1);
  assert.equal(store.states.get(ROOM_ID)?.phase, 'player_turns');
});

test('act rejects a player who is not on turn', async () => {
  const store = new FakeStore();
  store.states.set(
    ROOM_ID,
    makeState({
      players: [
        makePlayer(alice, [card('10'), card('7')]),
        makePlayer(bob, [card('10'), card('8')]),
      ],
      dealer: makeDealer([card('10'), card('7')]),
      currentTurnUserId: alice.id,
    }),
  );
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  await assert.rejects(
    () => service.act(bob, ROOM_ID, 'hit'),
    (error: unknown) =>
      error instanceof BlackjackEngineError && error.code === 'ERR_BLACKJACK_NOT_YOUR_TURN',
  );
  assert.equal(store.saveCount, 0);
});

test('act double raises the stake, auto-stands, and settles the scoreboard', async () => {
  const store = new FakeStore();
  store.states.set(
    ROOM_ID,
    makeState({
      players: [
        makePlayer(alice, [card('5', 'clubs'), card('5', 'diamonds')]),
        makePlayer(bob, [card('10', 'clubs'), card('8', 'diamonds')]),
      ],
      dealer: makeDealer([card('10'), card('7')]),
      deck: [card('10', 'hearts')],
      currentTurnUserId: alice.id,
      scoreboard: [
        { userId: alice.id, name: 'Alice', score: 0 },
        { userId: bob.id, name: 'Bob', score: 0 },
      ],
    }),
  );
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  const afterDouble = await service.act(alice, ROOM_ID, 'double');
  assert.equal(playerById(afterDouble, alice.id).bet, 20);
  assert.equal(playerById(afterDouble, alice.id).status, 'stood');
  assert.equal(afterDouble.currentTurnUserId, bob.id);

  const settled = await service.act(bob, ROOM_ID, 'stand');
  assert.equal(settled.phase, 'settled');
  assert.deepEqual(
    settled.scoreboard.map((entry) => [entry.userId, entry.score]),
    [
      [alice.id, 20],
      [bob.id, 10],
    ],
  );
});

test('the last stand settles and accumulates net into the scoreboard', async () => {
  const store = new FakeStore();
  store.states.set(
    ROOM_ID,
    makeState({
      players: [
        makePlayer(alice, [card('10'), card('8')], { status: 'stood' }), // 18
        makePlayer(bob, [card('10'), card('7')], { status: 'playing' }), // 17
      ],
      dealer: makeDealer([card('10'), card('8')]), // 18
      currentTurnUserId: bob.id,
      scoreboard: [
        { userId: alice.id, name: 'Alice', score: 5 },
        { userId: bob.id, name: 'Bob', score: 0 },
      ],
    }),
  );
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  const view = await service.act(bob, ROOM_ID, 'stand');

  assert.equal(view.phase, 'settled');
  assert.deepEqual(
    view.scoreboard.map((entry) => [entry.userId, entry.score]),
    [
      [alice.id, 5],
      [bob.id, -10],
    ],
  );
  assert.deepEqual(
    store.states.get(ROOM_ID)?.scoreboard.map((entry) => entry.score),
    [5, -10],
  );
});

test('setConnected auto-stands the current disconnected player and advances', async () => {
  const store = new FakeStore();
  store.states.set(
    ROOM_ID,
    makeState({
      players: [
        makePlayer(alice, [card('10'), card('8')]),
        makePlayer(bob, [card('10'), card('7')]),
      ],
      dealer: makeDealer([card('10'), card('8')]),
      currentTurnUserId: alice.id,
    }),
  );
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  const afterDisconnect = await service.setConnected(ROOM_ID, alice.id, false);
  assert.ok(afterDisconnect);
  assert.equal(playerById(afterDisconnect, alice.id).status, 'stood');
  assert.equal(afterDisconnect.currentTurnUserId, bob.id);
  assert.equal(store.saveCount, 1);

  const settled = await service.setConnected(ROOM_ID, bob.id, false);
  assert.ok(settled);
  assert.equal(settled.phase, 'settled');
  assert.equal(playerById(settled, bob.id).outcome, 'lose');
});

test('setConnected ignores non-current players and connect notifications', async () => {
  const store = new FakeStore();
  store.states.set(
    ROOM_ID,
    makeState({
      players: [
        makePlayer(alice, [card('10'), card('7')]),
        makePlayer(bob, [card('10'), card('8')]),
      ],
      dealer: makeDealer([card('10'), card('7')]),
      currentTurnUserId: alice.id,
    }),
  );
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  assert.equal(await service.setConnected(ROOM_ID, bob.id, false), null);
  assert.equal(await service.setConnected(ROOM_ID, alice.id, true), null);
  assert.equal(store.saveCount, 0);
});

test('state persists across service instances through the store', async () => {
  const store = new FakeStore();
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const first = makeService(store, rooms);
  const started = await first.startRound(alice, ROOM_ID, [alice.id, bob.id]);

  const second = makeService(store, rooms);
  const restored = await second.getState(alice, ROOM_ID);

  assert.deepEqual(restored, started);
  assert.equal(store.states.get(ROOM_ID)?.round, started.round);
});

test('act on a missing state is rejected as a wrong phase', async () => {
  const store = new FakeStore();
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice])]);
  const service = makeService(store, rooms);

  await assert.rejects(
    () => service.act(alice, ROOM_ID, 'hit'),
    (error: unknown) =>
      error instanceof BlackjackEngineError && error.code === 'ERR_BLACKJACK_WRONG_PHASE',
  );
  assert.equal(store.saveCount, 0);
});

test('Redis failures surface as 503 without crashing the service', async () => {
  const store = new FakeStore();
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  store.failLoad = true;
  await assert.rejects(
    () => service.getState(alice, ROOM_ID),
    (error: unknown) => error instanceof ServiceUnavailableException,
  );

  store.failLoad = false;
  store.failSave = true;
  await assert.rejects(
    () => service.startRound(alice, ROOM_ID, [alice.id, bob.id]),
    (error: unknown) => error instanceof ServiceUnavailableException,
  );
});

test('startRound rejects a table with 13 connected players', async () => {
  const manyUsers: AuthUser[] = Array.from({ length: 13 }, (_, index) => ({
    id: `user-${index}`,
    name: `Player ${index}`,
    createdAt: '2026-01-01T00:00:00.000Z',
  }));
  const store = new FakeStore();
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', manyUsers)]);
  const service = makeService(store, rooms);

  await assert.rejects(
    () =>
      service.startRound(
        manyUsers[0] as AuthUser,
        ROOM_ID,
        manyUsers.map((user) => user.id),
      ),
    (error: unknown) =>
      error instanceof BlackjackEngineError && error.code === 'ERR_BLACKJACK_TABLE_FULL',
  );
  assert.equal(store.saveCount, 0);
});
