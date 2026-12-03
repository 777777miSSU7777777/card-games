import assert from 'node:assert/strict';
import test from 'node:test';
import type { LoggerService } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { BLACKJACK_RULES } from './blackjack.engine.js';
import { gameStateKey, RedisGameStore } from './blackjack.store.js';
import {
  GAME_STATE_KEY_PREFIX,
  GAME_STATE_TTL_SECONDS,
  type GameState,
} from './blackjack.types.js';

const ROOM_ID = '5d0f0a4e-0f6e-4a3c-9a3e-2f6b8c1d7e90';

interface SetCall {
  readonly key: string;
  readonly value: string;
  readonly ttl: number;
}

class FakeRedis {
  readonly values = new Map<string, string>();
  readonly setCalls: SetCall[] = [];

  async get(key: string): Promise<string | null> {
    return this.values.get(key) ?? null;
  }

  async set(key: string, value: string, _mode: 'EX', ttl: number): Promise<'OK'> {
    this.values.set(key, value);
    this.setCalls.push({ key, value, ttl });
    return 'OK';
  }
}

interface WarnCall {
  readonly message: unknown;
  readonly context: unknown;
}

function makeLogger(warnings: WarnCall[]): LoggerService {
  return {
    warn: (message: unknown, ...params: unknown[]) => {
      warnings.push({ message, context: params.at(-1) });
    },
  } as unknown as LoggerService;
}

function makeState(): GameState {
  return {
    roomId: ROOM_ID,
    round: 2,
    phase: 'player_turns',
    deck: [{ suit: 'clubs', rank: '4' }],
    players: [
      {
        userId: 'user-1',
        name: 'Alice',
        hands: [
          {
            cards: [
              { suit: 'hearts', rank: 'A' },
              { suit: 'spades', rank: 'K' },
            ],
            total: 21,
            bet: 10,
            status: 'blackjack',
            outcome: null,
            net: 0,
          },
        ],
      },
    ],
    dealerPlayer: { userId: 'user-2', name: 'Dana' },
    dealerScores: [{ userId: 'user-2', score: -15 }],
    dealer: {
      cards: [
        { suit: 'spades', rank: '9' },
        { suit: 'hearts', rank: '7' },
      ],
      total: 16,
    },
    currentTurnUserId: 'user-1',
    currentTurnHandIndex: 0,
    scoreboard: [{ userId: 'user-1', name: 'Alice', score: 0 }],
    readyUserIds: ['user-1'],
    handSelections: [],
    rules: BLACKJACK_RULES,
  };
}

test('RedisGameStore saves the full state as JSON under the prefixed key with TTL', async () => {
  const redis = new FakeRedis();
  const warnings: WarnCall[] = [];
  const store = new RedisGameStore(redis as unknown as Redis, makeLogger(warnings));
  const state = makeState();

  await store.save(state);

  assert.equal(redis.setCalls.length, 1);
  const call = redis.setCalls[0];
  assert.ok(call);
  assert.equal(call.key, `${GAME_STATE_KEY_PREFIX}${ROOM_ID}`);
  assert.equal(call.key, gameStateKey(ROOM_ID));
  assert.equal(call.ttl, GAME_STATE_TTL_SECONDS);
  assert.equal(call.ttl, 86400);
  const parsed = JSON.parse(call.value) as GameState;
  assert.deepEqual(parsed, state);
  assert.deepEqual(parsed.deck, state.deck);
  assert.deepEqual(parsed.dealer.cards, state.dealer.cards);
  assert.equal(warnings.length, 0);
});

test('RedisGameStore refreshes the TTL on every save and loads the round-trip state', async () => {
  const redis = new FakeRedis();
  const store = new RedisGameStore(redis as unknown as Redis, makeLogger([]));
  const state = makeState();

  await store.save(state);
  await store.save({ ...state, round: 3 });

  assert.equal(redis.setCalls.length, 2);
  assert.equal(redis.setCalls[0]?.ttl, GAME_STATE_TTL_SECONDS);
  assert.equal(redis.setCalls[1]?.ttl, GAME_STATE_TTL_SECONDS);
  assert.deepEqual(await store.load(ROOM_ID), { ...state, round: 3 });
});

test('RedisGameStore round-trips hand selections', async () => {
  const redis = new FakeRedis();
  const store = new RedisGameStore(redis as unknown as Redis, makeLogger([]));
  const state: GameState = {
    ...makeState(),
    handSelections: [
      { userId: 'user-1', hands: 0 },
      { userId: 'user-2', hands: 6 },
    ],
  };

  await store.save(state);

  assert.deepEqual(await store.load(ROOM_ID), state);
});

test('RedisGameStore treats a missing key as no state', async () => {
  const store = new RedisGameStore(new FakeRedis() as unknown as Redis, makeLogger([]));
  assert.equal(await store.load(ROOM_ID), null);
});

test('RedisGameStore normalizes a legacy snapshot without dealer and readiness fields', async () => {
  const redis = new FakeRedis();
  const warnings: WarnCall[] = [];
  const store = new RedisGameStore(redis as unknown as Redis, makeLogger(warnings));
  const legacy: Record<string, unknown> = { ...makeState() };
  delete legacy.dealerPlayer;
  delete legacy.dealerScores;
  delete legacy.readyUserIds;
  delete legacy.handSelections;

  redis.values.set(gameStateKey(ROOM_ID), JSON.stringify(legacy));

  const loaded = await store.load(ROOM_ID);
  assert.ok(loaded);
  assert.equal(loaded.dealerPlayer, null);
  assert.deepEqual(loaded.dealerScores, []);
  assert.deepEqual(loaded.readyUserIds, []);
  assert.deepEqual(loaded.handSelections, []);
  assert.equal(warnings.length, 0);
});

test('RedisGameStore wraps a pre-split single-hand player and upgrades old rules', async () => {
  const redis = new FakeRedis();
  const warnings: WarnCall[] = [];
  const store = new RedisGameStore(redis as unknown as Redis, makeLogger(warnings));
  const legacy: Record<string, unknown> = {
    ...makeState(),
    players: [
      {
        userId: 'user-1',
        name: 'Alice',
        cards: [
          { suit: 'hearts', rank: 'A' },
          { suit: 'spades', rank: 'K' },
        ],
        total: 21,
        bet: 10,
        status: 'blackjack',
        outcome: null,
        net: 0,
      },
    ],
    rules: {
      bet: 10,
      doubleBet: 20,
      dealerStandsOn: 17,
      blackjackPayout: { numerator: 3, denominator: 2 },
      splitAllowed: false,
      insuranceAllowed: false,
      surrenderAllowed: false,
    },
  };
  delete legacy.currentTurnHandIndex;

  redis.values.set(gameStateKey(ROOM_ID), JSON.stringify(legacy));

  const loaded = await store.load(ROOM_ID);
  assert.ok(loaded);
  assert.equal(warnings.length, 0);
  assert.deepEqual(loaded.players[0]?.hands, [
    {
      cards: [
        { suit: 'hearts', rank: 'A' },
        { suit: 'spades', rank: 'K' },
      ],
      total: 21,
      bet: 10,
      status: 'blackjack',
      outcome: null,
      net: 0,
    },
  ]);
  assert.equal(loaded.currentTurnHandIndex, 0);
  assert.deepEqual(loaded.rules, BLACKJACK_RULES);
});

test('RedisGameStore upgrades a snapshot with the previous 12-hand table cap', async () => {
  const redis = new FakeRedis();
  const warnings: WarnCall[] = [];
  const store = new RedisGameStore(redis as unknown as Redis, makeLogger(warnings));
  const state = makeState();
  const legacy = {
    ...state,
    rules: { ...state.rules, maxHandsPerTable: 12 },
  };

  redis.values.set(gameStateKey(ROOM_ID), JSON.stringify(legacy));

  const loaded = await store.load(ROOM_ID);
  assert.ok(loaded);
  assert.equal(warnings.length, 0);
  assert.deepEqual(loaded.rules, BLACKJACK_RULES);
  assert.equal(loaded.rules.maxHandsPerTable, 6);
});

test('RedisGameStore ignores corrupt JSON, malformed states, and a different room id', async () => {
  const redis = new FakeRedis();
  const warnings: WarnCall[] = [];
  const store = new RedisGameStore(redis as unknown as Redis, makeLogger(warnings));

  redis.values.set(gameStateKey(ROOM_ID), '{not-json');
  assert.equal(await store.load(ROOM_ID), null);
  assert.equal(warnings.length, 1);

  redis.values.set(gameStateKey(ROOM_ID), JSON.stringify({ roomId: ROOM_ID }));
  assert.equal(await store.load(ROOM_ID), null);
  assert.equal(warnings.length, 2);

  redis.values.set(
    gameStateKey(ROOM_ID),
    JSON.stringify({ ...makeState(), roomId: '0b6a9f0e-8a1d-4c2b-9f7e-3d5c1a2b4c6d' }),
  );
  assert.equal(await store.load(ROOM_ID), null);
  assert.equal(warnings.length, 3);
});

test('RedisGameStore rejects nested corruption in players, cards, dealer, scoreboard and rules', async () => {
  const redis = new FakeRedis();
  const warnings: WarnCall[] = [];
  const store = new RedisGameStore(redis as unknown as Redis, makeLogger(warnings));
  const valid = makeState();
  const player = valid.players[0];
  assert.ok(player);
  const hand = player.hands[0];
  assert.ok(hand);
  const card = hand.cards[0];
  assert.ok(card);

  const corruptions: readonly unknown[] = [
    { ...valid, players: [null] },
    { ...valid, players: [{ ...player, hands: 'not-an-array' }] },
    { ...valid, players: [{ ...player, hands: [] }] },
    {
      ...valid,
      players: [{ ...player, hands: [{ ...hand, cards: 'not-an-array' }] }],
    },
    {
      ...valid,
      players: [{ ...player, hands: [{ ...hand, cards: [{ ...card, suit: 'stars' }] }] }],
    },
    {
      ...valid,
      players: [{ ...player, hands: [{ ...hand, cards: [{ ...card, rank: '1' }] }] }],
    },
    { ...valid, players: [{ ...player, hands: [{ ...hand, total: 20 }] }] },
    { ...valid, players: [{ ...player, hands: [{ ...hand, bet: 0 }] }] },
    { ...valid, currentTurnHandIndex: 2 },
    { ...valid, currentTurnHandIndex: null },
    { ...valid, dealer: { cards: 'not-an-array', total: 16 } },
    { ...valid, dealer: { cards: valid.dealer.cards, total: 15 } },
    { ...valid, dealerPlayer: 'Dana' },
    { ...valid, dealerPlayer: { userId: 'user-2' } },
    { ...valid, dealerScores: 'not-an-array' },
    { ...valid, dealerScores: [null] },
    { ...valid, dealerScores: [{ userId: 'user-2', score: 'zero' }] },
    { ...valid, scoreboard: [null] },
    { ...valid, scoreboard: [{ userId: player.userId, name: player.name, score: 'zero' }] },
    { ...valid, readyUserIds: 'not-an-array' },
    { ...valid, readyUserIds: [null] },
    { ...valid, readyUserIds: [42] },
    { ...valid, handSelections: 'not-an-array' },
    { ...valid, handSelections: [null] },
    { ...valid, handSelections: [{ userId: player.userId, hands: -1 }] },
    { ...valid, handSelections: [{ userId: player.userId, hands: 7 }] },
    { ...valid, handSelections: [{ userId: player.userId, hands: 'two' }] },
    { ...valid, rules: { ...valid.rules, maxPlayers: 0 } },
    { ...valid, rules: { ...valid.rules, splitAllowed: null } },
    { ...valid, rules: null },
    { ...valid, roomId: '0b6a9f0e-8a1d-4c2b-9f7e-3d5c1a2b4c6d' },
  ];

  for (const corruption of corruptions) {
    redis.values.set(gameStateKey(ROOM_ID), JSON.stringify(corruption));
    assert.equal(await store.load(ROOM_ID), null);
  }
  assert.equal(warnings.length, corruptions.length);
});
