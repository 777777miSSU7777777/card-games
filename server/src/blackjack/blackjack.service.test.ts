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
  tableHandCount,
} from './blackjack.engine.js';
import { errorCodeOf } from './blackjack.errors.js';
import { BlackjackService, createLobbyState } from './blackjack.service.js';
import type { GameStore } from './blackjack.store.js';
import type {
  Card,
  GameState,
  HandState,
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
const erin: AuthUser = {
  id: '3b4c5d6e-7f80-4192-a3b4-c5d6e7f8091a',
  name: 'Erin',
  createdAt: '2026-01-01T00:00:00.000Z',
};
const frank: AuthUser = {
  id: '4c5d6e7f-8091-42a3-b4c5-d6e7f8091a2b',
  name: 'Frank',
  createdAt: '2026-01-01T00:00:00.000Z',
};
const grace: AuthUser = {
  id: '5d6e7f80-91a2-43b4-c5d6-e7f8091a2b3c',
  name: 'Grace',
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

function makeHand(cards: readonly Card[], overrides: Partial<HandState> = {}): HandState {
  const total = handTotal(cards);
  const status = total > 21 ? 'bust' : isBlackjack(cards) ? 'blackjack' : 'playing';
  return {
    cards: [...cards],
    total,
    bet: 10,
    status,
    outcome: null,
    net: 0,
    ...overrides,
  };
}

function makePlayer(
  user: AuthUser,
  cards: readonly Card[],
  overrides: Partial<HandState> = {},
): PlayerState {
  return { userId: user.id, name: user.name, hands: [makeHand(cards, overrides)] };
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

function withDealer(
  state: GameState,
  dealer: AuthUser,
  score = 0,
  overrides: Partial<GameState> = {},
): GameState {
  return {
    ...state,
    dealerPlayer: { userId: dealer.id, name: dealer.name },
    dealerScores: [{ userId: dealer.id, score }],
    ...overrides,
  };
}

function makeLobby(roomId: string, dealer: AuthUser | null = null): GameState {
  const lobby = createLobbyState(roomId);
  return dealer ? withDealer(lobby, dealer) : lobby;
}

function makeRoom(
  roomId: string,
  game: Room['game'],
  members: readonly AuthUser[],
  viewerRole: Room['role'] = 'owner',
): Room {
  return {
    id: roomId,
    game,
    inviteCode: null,
    role: viewerRole,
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
): HandState {
  const player = state.players.find((candidate) => candidate.userId === userId);
  assert.ok(player, `missing player ${userId}`);
  const hand = player.hands[0];
  assert.ok(hand, `missing first hand of ${userId}`);
  return hand;
}

function scoreboardState(entries: readonly ScoreboardEntry[]): readonly ScoreboardEntry[] {
  return [...entries];
}

test('startRound uses connected non-dealer room members in room order and seeds scoreboard entries', async () => {
  const store = new FakeStore();
  store.states.set(ROOM_ID, {
    ...makeLobby(ROOM_ID, dave),
    readyUserIds: [alice.id, carol.id],
  });
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob, carol, dave])]);
  const service = makeService(store, rooms);

  const view = await service.startRound(dave, ROOM_ID, [carol.id, alice.id]);

  assert.equal(view.roomId, ROOM_ID);
  assert.equal(view.round, 1);
  assert.equal(view.phase, 'player_turns');
  assert.deepEqual(view.dealerPlayer, { userId: dave.id, name: 'Dave', score: 0 });
  assert.deepEqual(
    view.players.map((player) => player.userId),
    [alice.id, carol.id],
  );
  assert.deepEqual(
    view.players.map((player) => player.name),
    ['Alice', 'Carol'],
  );
  for (const player of view.players) {
    assert.equal(player.hands.length, 1);
    const hand = player.hands[0];
    assert.ok(hand);
    assert.equal(hand.cards.length, 2);
    assert.equal(hand.bet, 10);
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
  assert.deepEqual(store.states.get(ROOM_ID)?.dealerPlayer, {
    userId: dave.id,
    name: 'Dave',
  });
});

test('startRound preserves the scoreboard and dealer bank, increments round, and starts from settled', async () => {
  const store = new FakeStore();
  const scoreboard = [{ userId: alice.id, name: 'Alice', score: 15 }];
  store.states.set(
    ROOM_ID,
    withDealer(
      makeState({
        round: 1,
        phase: 'settled',
        currentTurnUserId: null,
        scoreboard: scoreboardState(scoreboard),
        readyUserIds: [alice.id],
      }),
      bob,
      -15,
    ),
  );
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  const view = await service.startRound(bob, ROOM_ID, [alice.id, bob.id]);

  assert.equal(view.round, 2);
  assert.equal(view.phase, 'player_turns');
  assert.deepEqual(
    view.players.map((player) => player.userId),
    [alice.id],
  );
  assert.deepEqual(view.dealerPlayer, { userId: bob.id, name: 'Bob', score: -15 });
  assert.deepEqual(
    view.scoreboard.map((entry) => [entry.userId, entry.score]),
    [[alice.id, 15]],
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
  store.states.set(ROOM_ID, makeLobby(ROOM_ID, bob));
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  await assert.rejects(
    () => service.startRound(bob, ROOM_ID, []),
    (error: unknown) => errorCodeOf(error) === 'ERR_BLACKJACK_NO_PLAYERS',
  );
  assert.equal(store.saveCount, 0);
});

test('all-blackjack deal settles immediately, credits the scoreboard and the dealer bank', async () => {
  const store = new FakeStore();
  store.states.set(ROOM_ID, {
    ...makeLobby(ROOM_ID, bob),
    readyUserIds: [alice.id],
  });
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms, seededRandomInt(15));

  const view = await service.startRound(bob, ROOM_ID, [alice.id]);

  assert.equal(view.phase, 'settled');
  assert.equal(view.players.length, 1);
  const player = playerById(view, alice.id);
  assert.equal(player.status, 'blackjack');
  assert.equal(player.outcome, 'blackjack');
  assert.equal(player.net, 15);
  assert.deepEqual(view.scoreboard, [{ userId: alice.id, name: 'Alice', score: 15 }]);
  assert.deepEqual(view.dealerPlayer, { userId: bob.id, name: 'Bob', score: -15 });
  assert.deepEqual(store.states.get(ROOM_ID)?.dealerScores, [{ userId: bob.id, score: -15 }]);
  assert.equal(store.states.get(ROOM_ID)?.phase, 'settled');
});

test('getState returns a transient lobby without writing when Redis has no key', async () => {
  const store = new FakeStore();
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice])]);
  const service = makeService(store, rooms);

  const view = await service.getState(alice, ROOM_ID);

  assert.equal(view.phase, 'lobby');
  assert.equal(view.round, 0);
  assert.deepEqual(view.players, []);
  assert.equal(view.dealerPlayer, null);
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

test('act split creates two hands, advances through both, and aggregates them in the scoreboard', async () => {
  const store = new FakeStore();
  store.states.set(
    ROOM_ID,
    withDealer(
      makeState({
        players: [
          makePlayer(alice, [card('10', 'clubs'), card('10', 'diamonds')]),
          makePlayer(bob, [card('9', 'clubs'), card('9', 'diamonds')]),
        ],
        dealer: makeDealer([card('10'), card('7')]), // 17
        deck: [card('K', 'hearts'), card('8', 'spades')],
        currentTurnUserId: alice.id,
        scoreboard: [
          { userId: alice.id, name: 'Alice', score: 0 },
          { userId: bob.id, name: 'Bob', score: 0 },
        ],
      }),
      carol,
      0,
    ),
  );
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  const afterSplit = await service.act(alice, ROOM_ID, 'split');
  const alicePlayer = afterSplit.players.find((player) => player.userId === alice.id);
  assert.ok(alicePlayer);
  assert.equal(alicePlayer.hands.length, 2);
  assert.equal(afterSplit.currentTurnUserId, alice.id);
  assert.equal(afterSplit.currentTurnHandIndex, 0);

  const afterFirstStand = await service.act(alice, ROOM_ID, 'stand');
  assert.equal(afterFirstStand.currentTurnUserId, alice.id);
  assert.equal(afterFirstStand.currentTurnHandIndex, 1);

  const afterSecondStand = await service.act(alice, ROOM_ID, 'stand');
  assert.equal(afterSecondStand.currentTurnUserId, bob.id);
  assert.equal(afterSecondStand.currentTurnHandIndex, 0);

  const settled = await service.act(bob, ROOM_ID, 'stand');
  assert.equal(settled.phase, 'settled');
  // Alice: 20 + 18 both beat the dealer 17, so her two hands add up to +20.
  assert.deepEqual(
    settled.scoreboard.map((entry) => [entry.userId, entry.score]),
    [
      [alice.id, 20],
      [bob.id, 10],
    ],
  );
  assert.deepEqual(settled.dealerPlayer, { userId: carol.id, name: 'Carol', score: -30 });
  assert.deepEqual(store.states.get(ROOM_ID)?.dealerScores, [{ userId: carol.id, score: -30 }]);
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

test('act double raises the stake, auto-stands, and settles the scoreboard and dealer bank', async () => {
  const store = new FakeStore();
  store.states.set(
    ROOM_ID,
    withDealer(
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
      carol,
      0,
    ),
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
  assert.deepEqual(settled.dealerPlayer, { userId: carol.id, name: 'Carol', score: -30 });
  assert.deepEqual(store.states.get(ROOM_ID)?.dealerScores, [{ userId: carol.id, score: -30 }]);
});

test('the last stand settles, accumulates net into the scoreboard, and credits the dealer bank', async () => {
  const store = new FakeStore();
  store.states.set(
    ROOM_ID,
    withDealer(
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
      carol,
      5,
    ),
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
  assert.deepEqual(view.dealerPlayer, { userId: carol.id, name: 'Carol', score: 15 });
  assert.deepEqual(
    store.states.get(ROOM_ID)?.scoreboard.map((entry) => entry.score),
    [5, -10],
  );
});

test('setConnected auto-stands the current disconnected player and advances', async () => {
  const store = new FakeStore();
  store.states.set(
    ROOM_ID,
    withDealer(
      makeState({
        players: [
          makePlayer(alice, [card('10'), card('8')]),
          makePlayer(bob, [card('10'), card('7')]),
        ],
        dealer: makeDealer([card('10'), card('8')]),
        currentTurnUserId: alice.id,
      }),
      carol,
      0,
    ),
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
  assert.deepEqual(settled.dealerPlayer, { userId: carol.id, name: 'Carol', score: 10 });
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
  store.states.set(ROOM_ID, {
    ...makeLobby(ROOM_ID, bob),
    readyUserIds: [alice.id],
  });
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const first = makeService(store, rooms);
  const started = await first.startRound(bob, ROOM_ID, [alice.id, bob.id]);

  const second = makeService(store, rooms);
  const restored = await second.getState(alice, ROOM_ID);

  assert.deepEqual(restored, started);
  assert.equal(store.states.get(ROOM_ID)?.round, started.round);
  assert.deepEqual(restored.dealerPlayer, { userId: bob.id, name: 'Bob', score: 0 });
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
  store.states.set(ROOM_ID, {
    ...makeLobby(ROOM_ID, bob),
    readyUserIds: [alice.id],
  });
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
    () => service.startRound(bob, ROOM_ID, [alice.id, bob.id]),
    (error: unknown) => error instanceof ServiceUnavailableException,
  );
});

test('startRound rejects a table with seven connected non-dealer players', async () => {
  const manyUsers: AuthUser[] = Array.from({ length: 8 }, (_, index) => ({
    id: `user-${index}`,
    name: `Player ${index}`,
    createdAt: '2026-01-01T00:00:00.000Z',
  }));
  const dealer = manyUsers[0] as AuthUser;
  const store = new FakeStore();
  store.states.set(ROOM_ID, {
    ...makeLobby(ROOM_ID, dealer),
    readyUserIds: manyUsers.slice(1).map((user) => user.id),
  });
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', manyUsers)]);
  const service = makeService(store, rooms);

  await assert.rejects(
    () =>
      service.startRound(
        dealer,
        ROOM_ID,
        manyUsers.slice(1).map((user) => user.id),
      ),
    (error: unknown) =>
      error instanceof BlackjackEngineError && error.code === 'ERR_BLACKJACK_TABLE_FULL',
  );
  assert.equal(store.saveCount, 0);
});

test('setHands clamps a chosen count to the current table limit and accepts zero', async () => {
  const members = [alice, bob, carol, dave, erin, frank, grace];
  const store = new FakeStore();
  store.states.set(ROOM_ID, makeLobby(ROOM_ID, dave));
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', members)]);
  const service = makeService(store, rooms);
  const connected = members.map((member) => member.id);

  const clamped = await service.setHands(alice, ROOM_ID, 5, connected);
  // Six connected non-dealers -> the per-player limit is floor(12 / 6) = 2.
  assert.deepEqual(clamped.handSelections, [{ userId: alice.id, hands: 2 }]);

  const skipped = await service.setHands(alice, ROOM_ID, 0, connected);
  assert.deepEqual(skipped.handSelections, [{ userId: alice.id, hands: 0 }]);
  assert.equal(store.states.get(ROOM_ID)?.phase, 'lobby');
});

test('setHands allows six hands for a lone player and rejects the selected dealer', async () => {
  const store = new FakeStore();
  store.states.set(ROOM_ID, makeLobby(ROOM_ID, dave));
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, dave])]);
  const service = makeService(store, rooms);

  const view = await service.setHands(alice, ROOM_ID, 6, [alice.id, dave.id]);
  assert.deepEqual(view.handSelections, [{ userId: alice.id, hands: 6 }]);

  await assert.rejects(
    () => service.setHands(dave, ROOM_ID, 2, [alice.id, dave.id]),
    (error: unknown) =>
      error instanceof BlackjackEngineError && error.code === 'ERR_BLACKJACK_INVALID_ACTION',
  );
});

test('setHands is rejected during an active round', async () => {
  const store = new FakeStore();
  store.states.set(ROOM_ID, makeState());
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  await assert.rejects(
    () => service.setHands(alice, ROOM_ID, 2, [alice.id, bob.id]),
    (error: unknown) => errorCodeOf(error) === 'ERR_BLACKJACK_WRONG_PHASE',
  );
  assert.equal(store.saveCount, 0);
});

test('startRound deals the chosen number of hands and lets a zero-hand player sit out', async () => {
  const store = new FakeStore();
  store.states.set(ROOM_ID, {
    ...makeLobby(ROOM_ID, dave),
    readyUserIds: [bob.id],
    handSelections: [
      { userId: alice.id, hands: 0 },
      { userId: bob.id, hands: 3 },
    ],
  });
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob, dave])]);
  const service = makeService(store, rooms);

  const view = await service.startRound(dave, ROOM_ID, [alice.id, bob.id, dave.id]);

  // Alice chose zero hands, so she neither plays nor needs to be ready.
  assert.deepEqual(
    view.players.map((player) => player.userId),
    [bob.id],
  );
  assert.equal(view.players[0]?.hands.length, 3);
  assert.deepEqual(view.scoreboard, [{ userId: bob.id, name: 'Bob', score: 0 }]);
  assert.deepEqual(view.handSelections, [
    { userId: alice.id, hands: 0 },
    { userId: bob.id, hands: 3 },
  ]);
});

test('startRound clamps selected hands to the limit of the actual six-player table', async () => {
  const players = [alice, bob, carol, erin, frank, grace];
  const store = new FakeStore();
  store.states.set(ROOM_ID, {
    ...makeLobby(ROOM_ID, dave),
    readyUserIds: players.map((player) => player.id),
    handSelections: players.map((player) => ({ userId: player.id, hands: 6 })),
  });
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [...players, dave])]);
  const service = makeService(store, rooms);

  const view = await service.startRound(
    dave,
    ROOM_ID,
    [...players, dave].map((member) => member.id),
  );

  // Six players share the 12-hand ceiling: every one of them gets two hands.
  assert.equal(tableHandCount(view.players), 12);
  for (const player of view.players) {
    assert.equal(player.hands.length, 2);
  }
  assert.deepEqual(
    view.handSelections.map((entry) => [entry.userId, entry.hands]),
    players.map((player) => [player.id, 2]),
  );
});

test('startRound reports no players when every connected player chose zero hands', async () => {
  const store = new FakeStore();
  store.states.set(ROOM_ID, {
    ...makeLobby(ROOM_ID, dave),
    handSelections: [{ userId: alice.id, hands: 0 }],
  });
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, dave])]);
  const service = makeService(store, rooms);

  await assert.rejects(
    () => service.startRound(dave, ROOM_ID, [alice.id, dave.id]),
    (error: unknown) => errorCodeOf(error) === 'ERR_BLACKJACK_NO_PLAYERS',
  );
  assert.equal(store.saveCount, 0);
});

test('setDealer creates and saves a lobby, selects an offline member, and initializes the bank', async () => {
  const store = new FakeStore();
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  const view = await service.setDealer(alice, ROOM_ID, bob.id);

  assert.equal(view.phase, 'lobby');
  assert.deepEqual(view.dealerPlayer, { userId: bob.id, name: 'Bob', score: 0 });
  assert.equal(store.saveCount, 1);
  const saved = store.states.get(ROOM_ID);
  assert.ok(saved);
  assert.equal(saved.round, 0);
  assert.deepEqual(saved.dealerPlayer, { userId: bob.id, name: 'Bob' });
  assert.deepEqual(saved.dealerScores, [{ userId: bob.id, score: 0 }]);

  const restored = await makeService(store, rooms).getState(alice, ROOM_ID);
  assert.deepEqual(restored.dealerPlayer, { userId: bob.id, name: 'Bob', score: 0 });
});

test('setDealer rejects a non-owner', async () => {
  const store = new FakeStore();
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob], 'invited')]);
  const service = makeService(store, rooms);

  await assert.rejects(
    () => service.setDealer(alice, ROOM_ID, bob.id),
    (error: unknown) => errorCodeOf(error) === 'ERR_BLACKJACK_DEALER_FORBIDDEN',
  );
  assert.equal(store.saveCount, 0);
});

test('setDealer is rejected during player turns', async () => {
  const store = new FakeStore();
  store.states.set(ROOM_ID, makeState());
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  await assert.rejects(
    () => service.setDealer(alice, ROOM_ID, bob.id),
    (error: unknown) => errorCodeOf(error) === 'ERR_BLACKJACK_WRONG_PHASE',
  );
  assert.equal(store.saveCount, 0);
});

test('setDealer rejects a target who is not a room member', async () => {
  const store = new FakeStore();
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  await assert.rejects(
    () => service.setDealer(alice, ROOM_ID, dave.id),
    (error: unknown) => errorCodeOf(error) === 'ERR_BLACKJACK_INVALID_DEALER',
  );
  assert.equal(store.saveCount, 0);
});

test('setDealer keeps the settled view when the same dealer is re-selected', async () => {
  const store = new FakeStore();
  store.states.set(
    ROOM_ID,
    withDealer(
      makeState({
        round: 3,
        phase: 'settled',
        currentTurnUserId: null,
        players: [
          makePlayer(alice, [card('10'), card('8')], {
            status: 'stood',
            outcome: 'push',
            net: 0,
          }),
        ],
        dealer: makeDealer([card('10'), card('8')]),
        scoreboard: [{ userId: alice.id, name: 'Alice', score: 10 }],
      }),
      bob,
      -10,
    ),
  );
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  const view = await service.setDealer(alice, ROOM_ID, bob.id);

  assert.equal(view.phase, 'settled');
  assert.equal(view.round, 3);
  assert.deepEqual(
    view.players.map((player) => player.userId),
    [alice.id],
  );
  assert.deepEqual(view.dealer.cards, [card('10'), card('8')]);
  assert.deepEqual(view.scoreboard, [{ userId: alice.id, name: 'Alice', score: 10 }]);
  assert.deepEqual(view.dealerPlayer, { userId: bob.id, name: 'Bob', score: -10 });
});

test('setDealer switching the dealer in settled resets the round view to lobby', async () => {
  const store = new FakeStore();
  store.states.set(
    ROOM_ID,
    withDealer(
      makeState({
        round: 4,
        phase: 'settled',
        currentTurnUserId: null,
        deck: [card('4')],
        players: [
          makePlayer(alice, [card('10'), card('8')], {
            status: 'stood',
            outcome: 'win',
            net: 10,
          }),
        ],
        dealer: makeDealer([card('10', 'spades'), card('6', 'hearts')]),
        scoreboard: [{ userId: alice.id, name: 'Alice', score: 10 }],
      }),
      bob,
      -10,
    ),
  );
  const current = store.states.get(ROOM_ID);
  assert.ok(current);
  store.states.set(ROOM_ID, {
    ...current,
    dealerScores: [
      { userId: bob.id, score: -10 },
      { userId: dave.id, score: 5 },
    ],
  });
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob, carol, dave])]);
  const service = makeService(store, rooms);

  const view = await service.setDealer(alice, ROOM_ID, carol.id);

  assert.equal(view.phase, 'lobby');
  assert.equal(view.round, 4);
  assert.deepEqual(view.players, []);
  assert.deepEqual(view.dealer, { cards: [], total: 0, hidden: false });
  assert.equal(view.currentTurnUserId, null);
  assert.deepEqual(view.scoreboard, [{ userId: alice.id, name: 'Alice', score: 10 }]);
  assert.deepEqual(view.dealerPlayer, { userId: carol.id, name: 'Carol', score: 0 });
  const saved = store.states.get(ROOM_ID);
  assert.ok(saved);
  assert.deepEqual(saved.dealerScores, [
    { userId: bob.id, score: -10 },
    { userId: dave.id, score: 5 },
    { userId: carol.id, score: 0 },
  ]);
  assert.deepEqual(saved.deck, []);
});

test('startRound requires a selected dealer', async () => {
  const store = new FakeStore();
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  await assert.rejects(
    () => service.startRound(alice, ROOM_ID, [alice.id, bob.id]),
    (error: unknown) => errorCodeOf(error) === 'ERR_BLACKJACK_DEALER_REQUIRED',
  );
  assert.equal(store.saveCount, 0);
});

test('startRound requires the selected dealer to remain a room member', async () => {
  const store = new FakeStore();
  store.states.set(ROOM_ID, makeLobby(ROOM_ID, dave));
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  await assert.rejects(
    () => service.startRound(alice, ROOM_ID, [alice.id, bob.id]),
    (error: unknown) => errorCodeOf(error) === 'ERR_BLACKJACK_DEALER_REQUIRED',
  );
  assert.equal(store.saveCount, 0);
});

test('dealer bank accumulates per user and survives dealer changes', async () => {
  const store = new FakeStore();
  const lobby = makeLobby(ROOM_ID, bob);
  store.states.set(ROOM_ID, { ...lobby, dealerScores: [], readyUserIds: [alice.id] });
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob, carol])]);
  const service = makeService(store, rooms, seededRandomInt(21));

  let view = await service.startRound(bob, ROOM_ID, [alice.id]);
  let guard = 0;
  while (view.phase === 'player_turns') {
    guard += 1;
    assert.ok(guard <= 8);
    view = await service.act(alice, ROOM_ID, 'stand');
  }
  assert.equal(view.phase, 'settled');
  const firstNet = view.players.reduce(
    (sum, player) => sum + player.hands.reduce((handSum, hand) => handSum + hand.net, 0),
    0,
  );
  assert.deepEqual(view.dealerPlayer, {
    userId: bob.id,
    name: 'Bob',
    score: -firstNet,
  });
  assert.deepEqual(store.states.get(ROOM_ID)?.dealerScores, [{ userId: bob.id, score: -firstNet }]);

  const afterSwitch = await service.setDealer(alice, ROOM_ID, carol.id);
  assert.equal(afterSwitch.phase, 'lobby');
  assert.deepEqual(afterSwitch.dealerPlayer, { userId: carol.id, name: 'Carol', score: 0 });
  assert.deepEqual(store.states.get(ROOM_ID)?.dealerScores, [
    { userId: bob.id, score: -firstNet },
    { userId: carol.id, score: 0 },
  ]);

  view = await service.startRound(carol, ROOM_ID, [alice.id]);
  guard = 0;
  while (view.phase === 'player_turns') {
    guard += 1;
    assert.ok(guard <= 8);
    view = await service.act(alice, ROOM_ID, 'stand');
  }
  const secondNet = view.players.reduce(
    (sum, player) => sum + player.hands.reduce((handSum, hand) => handSum + hand.net, 0),
    0,
  );
  assert.deepEqual(store.states.get(ROOM_ID)?.dealerScores, [
    { userId: bob.id, score: -firstNet },
    { userId: carol.id, score: -secondNet },
  ]);
});

test('settlement credits the bank of a dealer who has already left the room', async () => {
  const store = new FakeStore();
  store.states.set(
    ROOM_ID,
    withDealer(
      makeState({
        players: [
          makePlayer(alice, [card('10'), card('8')], { status: 'stood' }), // 18
          makePlayer(bob, [card('10'), card('7')], { status: 'playing' }), // 17
        ],
        dealer: makeDealer([card('10'), card('8')]), // 18
        currentTurnUserId: bob.id,
      }),
      dave,
      5,
    ),
  );
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  const view = await service.act(bob, ROOM_ID, 'stand');

  assert.equal(view.phase, 'settled');
  // Alice pushes, Bob loses 10: the bank of the departed dealer grows by 10.
  assert.deepEqual(view.dealerPlayer, { userId: dave.id, name: 'Dave', score: 15 });
});

test('the dealer turn pauses on soft 17 and dealerStand settles with a bank delta', async () => {
  const store = new FakeStore();
  store.states.set(
    ROOM_ID,
    withDealer(
      makeState({
        players: [makePlayer(alice, [card('10'), card('8')])], // 18
        dealer: makeDealer([card('A'), card('6')]), // soft 17
        currentTurnUserId: alice.id,
      }),
      bob,
    ),
  );
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  const paused = await service.act(alice, ROOM_ID, 'stand');
  assert.equal(paused.phase, 'dealer_turn');
  assert.equal(paused.dealerCanDraw, true);
  assert.equal(paused.dealer.hidden, false);
  assert.equal(paused.dealerPlayer?.userId, bob.id);

  const settled = await service.dealerStand(bob, ROOM_ID);
  assert.equal(settled.phase, 'settled');
  assert.equal(settled.dealer.total, 17);
  assert.equal(playerById(settled, alice.id).outcome, 'win');
  assert.deepEqual(settled.dealerPlayer, { userId: bob.id, name: 'Bob', score: -10 });
  assert.deepEqual(store.states.get(ROOM_ID)?.dealerScores, [{ userId: bob.id, score: -10 }]);
});

test('dealerHit draws exactly one card, settles, and rejects non-dealers', async () => {
  const store = new FakeStore();
  store.states.set(
    ROOM_ID,
    withDealer(
      makeState({
        players: [makePlayer(alice, [card('10'), card('8')])], // 18
        dealer: makeDealer([card('A'), card('6')]), // soft 17
        deck: [card('6')], // A+6+6 = 13
        currentTurnUserId: alice.id,
      }),
      bob,
    ),
  );
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  await service.act(alice, ROOM_ID, 'stand');
  await assert.rejects(
    () => service.dealerHit(alice, ROOM_ID),
    (error: unknown) =>
      error instanceof BlackjackEngineError && error.code === 'ERR_BLACKJACK_NOT_YOUR_TURN',
  );

  const settled = await service.dealerHit(bob, ROOM_ID);
  assert.equal(settled.phase, 'settled');
  assert.equal(settled.dealer.total, 13);
  assert.equal(settled.dealer.cards.length, 3);
  assert.equal(playerById(settled, alice.id).outcome, 'win');
  assert.deepEqual(settled.dealerPlayer, { userId: bob.id, name: 'Bob', score: -10 });
});

test('dealer actions and round transitions are rejected outside dealer_turn', async () => {
  const store = new FakeStore();
  store.states.set(ROOM_ID, withDealer(makeState(), bob));
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  await assert.rejects(
    () => service.dealerStand(bob, ROOM_ID),
    (error: unknown) => errorCodeOf(error) === 'ERR_BLACKJACK_WRONG_PHASE',
  );
  await assert.rejects(
    () => service.startRound(alice, ROOM_ID, [alice.id]),
    (error: unknown) => errorCodeOf(error) === 'ERR_BLACKJACK_WRONG_PHASE',
  );
  await assert.rejects(
    () => service.setDealer(alice, ROOM_ID, bob.id),
    (error: unknown) => errorCodeOf(error) === 'ERR_BLACKJACK_WRONG_PHASE',
  );
});

test('setConnected auto-stands the dealer when the dealer is offline in dealer_turn', async () => {
  const store = new FakeStore();
  store.states.set(
    ROOM_ID,
    withDealer(
      makeState({
        phase: 'dealer_turn',
        players: [makePlayer(alice, [card('10'), card('8')], { status: 'stood' })],
        dealer: makeDealer([card('A'), card('6')]), // soft 17
        currentTurnUserId: null,
      }),
      bob,
    ),
  );
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  const settled = await service.setConnected(ROOM_ID, bob.id, false);
  assert.ok(settled);
  assert.equal(settled.phase, 'settled');
  assert.equal(settled.dealer.total, 17);
  assert.deepEqual(settled.dealerPlayer, { userId: bob.id, name: 'Bob', score: -10 });
});

test('setReady marks and clears the caller, creates a lobby, and persists the flag', async () => {
  const store = new FakeStore();
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  const marked = await service.setReady(alice, ROOM_ID, true);
  assert.equal(marked.phase, 'lobby');
  assert.deepEqual(marked.readyUserIds, [alice.id]);
  assert.equal(store.saveCount, 1);
  assert.deepEqual(store.states.get(ROOM_ID)?.readyUserIds, [alice.id]);

  const second = await service.setReady(bob, ROOM_ID, true);
  assert.deepEqual(second.readyUserIds, [alice.id, bob.id]);

  const cleared = await service.setReady(alice, ROOM_ID, false);
  assert.deepEqual(cleared.readyUserIds, [bob.id]);
  assert.deepEqual(store.states.get(ROOM_ID)?.readyUserIds, [bob.id]);
});

test('setReady is rejected during an active round', async () => {
  const store = new FakeStore();
  store.states.set(ROOM_ID, withDealer(makeState(), bob));
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  await assert.rejects(
    () => service.setReady(alice, ROOM_ID, true),
    (error: unknown) => errorCodeOf(error) === 'ERR_BLACKJACK_WRONG_PHASE',
  );
  assert.equal(store.saveCount, 0);
});

test('startRound is rejected when the actor is not the selected dealer', async () => {
  const store = new FakeStore();
  store.states.set(ROOM_ID, {
    ...makeLobby(ROOM_ID, bob),
    readyUserIds: [alice.id],
  });
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  await assert.rejects(
    () => service.startRound(alice, ROOM_ID, [alice.id, bob.id]),
    (error: unknown) => errorCodeOf(error) === 'ERR_BLACKJACK_NOT_DEALER',
  );
  assert.equal(store.saveCount, 0);
});

test('startRound is rejected until every connected non-dealer is ready', async () => {
  const store = new FakeStore();
  store.states.set(ROOM_ID, makeLobby(ROOM_ID, bob));
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob])]);
  const service = makeService(store, rooms);

  await assert.rejects(
    () => service.startRound(bob, ROOM_ID, [alice.id, bob.id]),
    (error: unknown) => errorCodeOf(error) === 'ERR_BLACKJACK_PLAYERS_NOT_READY',
  );
  assert.equal(store.saveCount, 0);
});

test('readiness is not required from the dealer, persists across rounds, and keeps offline members', async () => {
  const store = new FakeStore();
  store.states.set(ROOM_ID, {
    ...makeLobby(ROOM_ID, bob),
    readyUserIds: [alice.id, carol.id],
  });
  const rooms = new FakeRoomsService([makeRoom(ROOM_ID, 'blackjack', [alice, bob, carol])]);
  const service = makeService(store, rooms, seededRandomInt(31));

  let view = await service.startRound(bob, ROOM_ID, [alice.id]);
  assert.equal(view.phase === 'player_turns' || view.phase === 'settled', true);
  assert.deepEqual(view.readyUserIds, [alice.id, carol.id]);

  let guard = 0;
  while (view.phase === 'player_turns') {
    guard += 1;
    assert.ok(guard <= 8);
    view = await service.act(alice, ROOM_ID, 'stand');
  }
  assert.equal(view.phase, 'settled');
  assert.deepEqual(view.readyUserIds, [alice.id, carol.id]);

  const next = await service.startRound(bob, ROOM_ID, [alice.id]);
  assert.equal(next.round, 2);
});
