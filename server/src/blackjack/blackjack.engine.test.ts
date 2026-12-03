import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyAction,
  BLACKJACK_RULES,
  BlackjackEngineError,
  cardValue,
  createDeck,
  type DealRoundContext,
  dealerHit,
  dealerScoreOf,
  dealerStand,
  dealRound,
  finishPlayerTurns,
  finishRound,
  handTotal,
  isBlackjack,
  isSoft17,
  maxHandsForPlayerCount,
  type RandomInt,
  type RoundPlayerInput,
  shuffleDeck,
  tableHandCount,
  toView,
} from './blackjack.engine.js';
import {
  BET,
  type BlackjackAction,
  type Card,
  DEALER_STANDS_ON,
  type DealerPlayer,
  type ErrorCode,
  type GameState,
  type HandState,
  MAX_ROUND_PLAYERS,
  type PlayerState,
  RANKS,
  type Rank,
  SUITS,
  type Suit,
} from './blackjack.types.js';

const ROOM_ID = '5d0f0a4e-0f6e-4a3c-9a3e-2f6b8c1d7e90';
const PLAYERS: readonly RoundPlayerInput[] = [
  { userId: 'user-1', name: 'Alice' },
  { userId: 'user-2', name: 'Bob' },
  { userId: 'user-3', name: 'Carol' },
];
const DEALER: DealerPlayer = { userId: 'dealer-1', name: 'Dana' };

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
    bet: BET,
    status,
    outcome: null,
    net: 0,
    ...overrides,
  };
}

function makePlayer(
  userId: string,
  cards: readonly Card[],
  overrides: Partial<HandState> = {},
): PlayerState {
  return { userId, name: userId, hands: [makeHand(cards, overrides)] };
}
function makeMultiPlayer(userId: string, hands: readonly HandState[]): PlayerState {
  return { userId, name: userId, hands };
}

function makeDealer(cards: readonly Card[]): GameState['dealer'] {
  return { cards: [...cards], total: handTotal(cards) };
}

function makeState(overrides: Partial<GameState> = {}): GameState {
  const currentTurnUserId = overrides.currentTurnUserId ?? null;
  return {
    roomId: ROOM_ID,
    round: 1,
    phase: 'player_turns',
    deck: [],
    players: [],
    dealerPlayer: null,
    dealerScores: [],
    dealer: { cards: [], total: 0 },
    currentTurnUserId,
    currentTurnHandIndex: currentTurnUserId === null ? null : 0,
    scoreboard: [],
    readyUserIds: [],
    handSelections: [],
    rules: BLACKJACK_RULES,
    ...overrides,
  };
}

function playerById(state: GameState, userId: string): HandState {
  const player = state.players.find((candidate) => candidate.userId === userId);
  assert.ok(player, `missing player ${userId}`);
  const hand = player.hands[0];
  assert.ok(hand, `missing first hand of ${userId}`);
  return hand;
}

function handsOf(state: GameState, userId: string): readonly HandState[] {
  const player = state.players.find((candidate) => candidate.userId === userId);
  assert.ok(player, `missing player ${userId}`);
  return player.hands;
}

function expectEngineError(code: ErrorCode, action: () => unknown): void {
  assert.throws(
    action,
    (error: unknown) => error instanceof BlackjackEngineError && error.code === code,
  );
}

function dealContext(round = 1, overrides: Partial<DealRoundContext> = {}): DealRoundContext {
  return {
    roomId: ROOM_ID,
    round,
    scoreboard: [],
    rules: BLACKJACK_RULES,
    dealerPlayer: null,
    dealerScores: [],
    readyUserIds: [],
    handSelections: [],
    ...overrides,
  };
}

test('createDeck builds one canonical 52-card deck', () => {
  const deck = createDeck();
  assert.equal(deck.length, 52);
  assert.equal(new Set(deck.map((item) => `${item.suit}:${item.rank}`)).size, 52);
  assert.deepEqual(
    deck.map((item) => item.suit),
    SUITS.flatMap((suit) => RANKS.map(() => suit)),
  );
  assert.deepEqual(
    deck.map((item) => item.rank),
    SUITS.flatMap(() => RANKS),
  );
});

test('cardValue handles numbers, face cards, and aces', () => {
  assert.equal(cardValue(card('2')), 2);
  assert.equal(cardValue(card('9')), 9);
  assert.equal(cardValue(card('10')), 10);
  assert.equal(cardValue(card('J')), 10);
  assert.equal(cardValue(card('Q')), 10);
  assert.equal(cardValue(card('K')), 10);
  assert.equal(cardValue(card('A')), 11);
});

test('handTotal lowers aces only as far as needed to stay at or below 21', () => {
  assert.equal(handTotal([]), 0);
  assert.equal(handTotal([card('A'), card('K')]), 21);
  assert.equal(handTotal([card('A'), card('A'), card('9')]), 21);
  assert.equal(handTotal([card('A'), card('A'), card('A'), card('9')]), 12);
  assert.equal(handTotal([card('A'), card('A')]), 12);
  assert.equal(handTotal([card('K'), card('Q'), card('J')]), 30);
  assert.equal(handTotal([card('A'), card('K'), card('Q')]), 21);
});

test('isBlackjack requires exactly two cards totaling 21', () => {
  assert.equal(isBlackjack([card('A'), card('K')]), true);
  assert.equal(isBlackjack([card('10'), card('A')]), true);
  assert.equal(isBlackjack([card('7'), card('7'), card('7')]), false);
  assert.equal(isBlackjack([card('K'), card('Q')]), false);
});

test('dealerScoreOf returns the per-user dealer bank and defaults to zero', () => {
  const dealerScores = [
    { userId: DEALER.userId, score: -15 },
    { userId: 'dealer-2', score: 4 },
  ];

  assert.equal(dealerScoreOf(dealerScores, DEALER.userId), -15);
  assert.equal(dealerScoreOf(dealerScores, 'dealer-2'), 4);
  assert.equal(dealerScoreOf(dealerScores, 'unknown'), 0);
  assert.equal(dealerScoreOf([], 'unknown'), 0);
  assert.equal(dealerScoreOf(undefined, 'unknown'), 0);
});

test('shuffleDeck is deterministic for a seed and does not mutate its input', () => {
  const deck = createDeck();
  const original = [...deck];
  const first = shuffleDeck(deck, seededRandomInt(42));
  const second = shuffleDeck(deck, seededRandomInt(42));

  assert.deepEqual(first, second);
  assert.deepEqual(deck, original);
  assert.notDeepEqual(first, deck);
  assert.equal(first.length, 52);
  assert.equal(new Set(first.map((item) => `${item.suit}:${item.rank}`)).size, 52);
});

test('dealRound deals two cards to every player and two to the dealer', () => {
  const state = dealRound(PLAYERS, seededRandomInt(7), dealContext());
  const firstPlaying = state.players.find((player) =>
    player.hands.some((hand) => hand.status === 'playing'),
  );

  assert.equal(state.roomId, ROOM_ID);
  assert.equal(state.round, 1);
  assert.equal(state.dealerPlayer, null);
  assert.deepEqual(state.dealerScores, []);
  assert.deepEqual(
    state.players.map((player) => player.userId),
    PLAYERS.map((player) => player.userId),
  );
  assert.equal(state.players.length, 3);
  for (const player of state.players) {
    assert.equal(player.hands.length, 1);
    const hand = player.hands[0];
    assert.ok(hand);
    assert.equal(hand.cards.length, 2);
    assert.equal(hand.total, handTotal(hand.cards));
    assert.equal(hand.bet, BET);
    assert.equal(hand.outcome, null);
    assert.equal(hand.net, 0);
  }
  assert.equal(state.dealer.cards.length, 2);
  assert.equal(state.dealer.total, handTotal(state.dealer.cards));
  assert.equal(state.currentTurnUserId, firstPlaying?.userId ?? null);
  if (state.currentTurnUserId !== null) {
    assert.equal(state.phase, 'player_turns');
    assert.equal(state.deck.length, 52 - 3 * 2 - 2);
    assert.equal(state.currentTurnHandIndex, 0);
  } else {
    // Every player had a natural blackjack, so the dealer already played and settled.
    assert.equal(state.phase, 'settled');
    assert.equal(state.currentTurnUserId, null);
    assert.equal(state.currentTurnHandIndex, null);
  }
});

test('dealRound is deterministic and preserves the scoreboard and rules', () => {
  const scoreboard = [{ userId: 'user-1', name: 'Alice', score: 7 }];
  const first = dealRound(PLAYERS, seededRandomInt(123), {
    ...dealContext(4),
    scoreboard,
  });
  const second = dealRound(PLAYERS, seededRandomInt(123), {
    ...dealContext(4),
    scoreboard,
  });

  assert.deepEqual(first, second);
  assert.equal(first.round, 4);
  assert.deepEqual(first.scoreboard, scoreboard);
  assert.equal(first.rules, BLACKJACK_RULES);
});

test('dealRound rejects an empty player list', () => {
  expectEngineError('ERR_BLACKJACK_NO_PLAYERS', () =>
    dealRound([], seededRandomInt(1), dealContext()),
  );
});

test('dealRound accepts six players with a reserve and rejects seven with a table-full error', () => {
  const players6 = Array.from({ length: MAX_ROUND_PLAYERS }, (_, index) => ({
    userId: `user-${index}`,
    name: `Player ${index}`,
  }));
  const state = dealRound(players6, seededRandomInt(7), dealContext());
  assert.equal(state.players.length, MAX_ROUND_PLAYERS);
  assert.equal(MAX_ROUND_PLAYERS, 6);
  assert.equal(state.dealer.cards.length, 2);
  assert.equal(state.deck.length, 52 - MAX_ROUND_PLAYERS * 2 - 2);
  assert.ok(state.deck.length >= 26);

  const players7 = Array.from({ length: MAX_ROUND_PLAYERS + 1 }, (_, index) => ({
    userId: `user-${index}`,
    name: `Player ${index}`,
  }));
  expectEngineError('ERR_BLACKJACK_TABLE_FULL', () =>
    dealRound(players7, seededRandomInt(7), dealContext()),
  );
});

test('dealRound deals the requested number of hands to every player', () => {
  const players = [
    { userId: 'multi-1', name: 'Multi One', hands: 2 },
    { userId: 'multi-2', name: 'Multi Two', hands: 1 },
  ];
  const state = dealRound(players, seededRandomInt(5), dealContext());

  assert.equal(state.players.length, 2);
  assert.equal(state.players[0]?.hands.length, 2);
  assert.equal(state.players[1]?.hands.length, 1);
  assert.equal(tableHandCount(state.players), 3);
  for (const player of state.players) {
    for (const hand of player.hands) {
      assert.equal(hand.cards.length, 2);
      assert.equal(hand.total, handTotal(hand.cards));
      assert.equal(hand.bet, BET);
    }
  }
  const activePlayer = state.players.find((player) =>
    player.hands.some((hand) => hand.status === 'playing'),
  );
  if (activePlayer) {
    assert.equal(state.currentTurnUserId, activePlayer.userId);
    assert.equal(activePlayer.hands[state.currentTurnHandIndex ?? -1]?.status, 'playing');
  }
});

test('dealRound rejects a table that requests more than 12 hands', () => {
  const players = [
    { userId: 'many-1', name: 'Many One', hands: 4 },
    { userId: 'many-2', name: 'Many Two', hands: 4 },
    { userId: 'many-3', name: 'Many Three', hands: 5 },
  ];
  expectEngineError('ERR_BLACKJACK_HAND_LIMIT_REACHED', () =>
    dealRound(players, seededRandomInt(5), dealContext()),
  );
});

test('dealRound keeps the selected dealer out of players and copies the dealer scores', () => {
  const dealerScores = [{ userId: DEALER.userId, score: -15 }];
  const state = dealRound(
    [...PLAYERS, DEALER],
    seededRandomInt(7),
    dealContext(3, { dealerPlayer: DEALER, dealerScores }),
  );

  assert.equal(state.round, 3);
  assert.deepEqual(state.dealerPlayer, DEALER);
  assert.deepEqual(state.dealerScores, dealerScores);
  assert.notEqual(state.dealerScores, dealerScores);
  assert.deepEqual(
    state.players.map((player) => player.userId),
    PLAYERS.map((player) => player.userId),
  );
  assert.ok(state.players.every((player) => player.userId !== DEALER.userId));
  assert.equal(state.dealer.cards.length >= 2, true);
});

test('dealRound rejects a list that consists only of the selected dealer', () => {
  expectEngineError('ERR_BLACKJACK_NO_PLAYERS', () =>
    dealRound([DEALER], seededRandomInt(1), dealContext(1, { dealerPlayer: DEALER })),
  );
});

test('a six-player round can complete when every player stands', () => {
  const players = Array.from({ length: MAX_ROUND_PLAYERS }, (_, index) => ({
    userId: `stander-${index}`,
    name: `Stander ${index}`,
  }));
  let state = dealRound(players, seededRandomInt(11), dealContext());
  let guard = 0;
  while (state.phase === 'player_turns') {
    guard += 1;
    assert.ok(guard <= MAX_ROUND_PLAYERS);
    assert.ok(state.currentTurnUserId);
    state = applyAction(state, state.currentTurnUserId, 'stand');
  }
  assert.equal(state.phase, 'settled');
  assert.equal(state.players.length, MAX_ROUND_PLAYERS);
  assert.equal(state.dealer.cards.length >= 2, true);
});

test('an exhausted deck raises a stable engine error', () => {
  const state = makeState({
    players: [makePlayer('user-1', [card('10'), card('7')])],
    dealer: makeDealer([card('10'), card('7')]),
    deck: [],
    currentTurnUserId: 'user-1',
  });
  expectEngineError('ERR_BLACKJACK_DECK_EXHAUSTED', () => applyAction(state, 'user-1', 'hit'));
});

test('finishRound reports deck exhaustion while drawing for the dealer', () => {
  const state = makeState({
    players: [makePlayer('user-1', [card('10'), card('8')], { status: 'stood' })],
    dealer: makeDealer([card('10'), card('6')]),
    deck: [],
    currentTurnUserId: null,
  });
  expectEngineError('ERR_BLACKJACK_DECK_EXHAUSTED', () => finishRound(state));
});

test('toView hides the dealer hole card during player turns and never exposes the deck', () => {
  const state = makeState({
    players: [makePlayer('user-1', [card('10', 'clubs'), card('7', 'diamonds')])],
    dealer: makeDealer([card('9', 'spades'), card('Q', 'hearts')]),
    currentTurnUserId: 'user-1',
    deck: [card('4')],
  });
  const view = toView(state);

  assert.equal(view.phase, 'player_turns');
  assert.equal(view.dealerPlayer, null);
  assert.deepEqual(view.dealer, { cards: [card('9', 'spades')], total: 9, hidden: true });
  assert.deepEqual(view.players, state.players);
  assert.equal(view.currentTurnUserId, 'user-1');
  assert.equal('deck' in view, false);
  assert.ok(!JSON.stringify(view.dealer).includes('Q'));
});

test('toView reveals the full dealer hand after settlement and empties lobby hands', () => {
  const settled = makeState({
    phase: 'settled',
    players: [
      makePlayer('user-1', [card('10', 'clubs'), card('7', 'diamonds')], {
        status: 'stood',
        outcome: 'win',
        net: 10,
      }),
    ],
    dealer: makeDealer([card('9', 'spades'), card('Q', 'hearts')]),
    currentTurnUserId: null,
  });
  const settledView = toView(settled);
  assert.deepEqual(settledView.dealer, {
    cards: [card('9', 'spades'), card('Q', 'hearts')],
    total: 19,
    hidden: false,
  });
  assert.equal(settledView.currentTurnUserId, null);

  const lobby = makeState({
    phase: 'lobby',
    round: 0,
    players: [makePlayer('user-1', [card('A'), card('K')])],
    dealer: makeDealer([card('A'), card('K')]),
    currentTurnUserId: 'user-1',
  });
  const lobbyView = toView(lobby);
  assert.equal(lobbyView.phase, 'lobby');
  assert.equal(lobbyView.round, 0);
  assert.deepEqual(lobbyView.players, []);
  assert.deepEqual(lobbyView.dealer, { cards: [], total: 0, hidden: false });
  assert.equal(lobbyView.currentTurnUserId, null);
});

test('toView shows the selected dealer with the bank and filters the dealer from the scoreboard', () => {
  const dealerScores = [{ userId: DEALER.userId, score: -15 }];
  const scoreboard = [
    { userId: 'user-1', name: 'Alice', score: 15 },
    { userId: DEALER.userId, name: DEALER.name, score: -4 },
  ];
  const state = makeState({
    players: [makePlayer('user-1', [card('10', 'clubs'), card('7', 'diamonds')])],
    dealerPlayer: DEALER,
    dealerScores,
    dealer: makeDealer([card('9', 'spades'), card('Q', 'hearts')]),
    currentTurnUserId: 'user-1',
    scoreboard,
  });

  const view = toView(state);

  assert.deepEqual(view.dealerPlayer, {
    userId: DEALER.userId,
    name: DEALER.name,
    score: -15,
  });
  assert.deepEqual(view.scoreboard, [{ userId: 'user-1', name: 'Alice', score: 15 }]);
  assert.deepEqual(
    view.players.map((player) => player.userId),
    ['user-1'],
  );
  assert.equal(view.dealer.hidden, true);
  assert.deepEqual(view.dealer.cards, [card('9', 'spades')]);
});

test('toView returns a null dealer without a selection and a zero bank without a score', () => {
  const noDealer = toView(makeState({ dealerScores: [{ userId: DEALER.userId, score: 5 }] }));
  assert.equal(noDealer.dealerPlayer, null);
  assert.deepEqual(noDealer.scoreboard, []);

  const dealerWithoutBank = toView(makeState({ dealerPlayer: DEALER, dealerScores: [] }));
  assert.deepEqual(dealerWithoutBank.dealerPlayer, {
    userId: DEALER.userId,
    name: DEALER.name,
    score: 0,
  });
});

test('lobby view keeps the selected dealer and hides hands, players, and the dealer scoreboard entry', () => {
  const state = makeState({
    phase: 'lobby',
    round: 0,
    players: [makePlayer('user-1', [card('A'), card('K')])],
    dealerPlayer: DEALER,
    dealerScores: [{ userId: DEALER.userId, score: 3 }],
    dealer: makeDealer([card('A'), card('K')]),
    currentTurnUserId: 'user-1',
    scoreboard: [
      { userId: DEALER.userId, name: DEALER.name, score: 3 },
      { userId: 'user-1', name: 'Alice', score: 9 },
    ],
  });

  const view = toView(state);

  assert.equal(view.phase, 'lobby');
  assert.deepEqual(view.players, []);
  assert.deepEqual(view.dealer, { cards: [], total: 0, hidden: false });
  assert.equal(view.currentTurnUserId, null);
  assert.deepEqual(view.dealerPlayer, { userId: DEALER.userId, name: DEALER.name, score: 3 });
  assert.deepEqual(view.scoreboard, [{ userId: 'user-1', name: 'Alice', score: 9 }]);
});

test('hit draws a card, keeps the turn below 21, and does not mutate the source state', () => {
  const state = makeState({
    players: [
      makePlayer('user-1', [card('5', 'clubs'), card('6', 'diamonds')]),
      makePlayer('user-2', [card('10', 'clubs'), card('8', 'diamonds')]),
    ],
    dealer: makeDealer([card('10'), card('7')]),
    deck: [card('4', 'hearts')],
    currentTurnUserId: 'user-1',
  });

  const next = applyAction(state, 'user-1', 'hit');
  const updated = playerById(next, 'user-1');

  assert.equal(updated.cards.length, 3);
  assert.equal(updated.total, 15);
  assert.equal(updated.status, 'playing');
  assert.equal(next.currentTurnUserId, 'user-1');
  assert.equal(next.phase, 'player_turns');
  assert.equal(next.deck.length, 0);
  assert.equal(playerById(state, 'user-1').cards.length, 2);
  assert.equal(state.deck.length, 1);
});

test('hit auto-stands on 21 and passes the turn', () => {
  const state = makeState({
    players: [
      makePlayer('user-1', [card('10', 'clubs'), card('5', 'diamonds')]),
      makePlayer('user-2', [card('10', 'clubs'), card('8', 'diamonds')]),
    ],
    dealer: makeDealer([card('10'), card('7')]),
    deck: [card('6', 'hearts')],
    currentTurnUserId: 'user-1',
  });

  const next = applyAction(state, 'user-1', 'hit');
  assert.equal(playerById(next, 'user-1').total, 21);
  assert.equal(playerById(next, 'user-1').status, 'stood');
  assert.equal(next.currentTurnUserId, 'user-2');
});

test('hit auto-stands on bust and passes the turn', () => {
  const state = makeState({
    players: [
      makePlayer('user-1', [card('10', 'clubs'), card('9', 'diamonds')]),
      makePlayer('user-2', [card('10', 'clubs'), card('8', 'diamonds')]),
    ],
    dealer: makeDealer([card('10'), card('7')]),
    deck: [card('5', 'hearts')],
    currentTurnUserId: 'user-1',
  });

  const next = applyAction(state, 'user-1', 'hit');
  assert.equal(playerById(next, 'user-1').total, 24);
  assert.equal(playerById(next, 'user-1').status, 'bust');
  assert.equal(next.currentTurnUserId, 'user-2');
});

test('stand advances the turn in room order and settles after the last player', () => {
  const state = makeState({
    players: [
      makePlayer('user-1', [card('10'), card('8')]), // 18
      makePlayer('user-2', [card('10'), card('7')]), // 17
      makePlayer('user-3', [card('10'), card('6')]), // 16
    ],
    dealer: makeDealer([card('10'), card('8')]), // 18
    currentTurnUserId: 'user-1',
  });

  const afterFirst = applyAction(state, 'user-1', 'stand');
  assert.equal(afterFirst.phase, 'player_turns');
  assert.equal(playerById(afterFirst, 'user-1').status, 'stood');
  assert.equal(afterFirst.currentTurnUserId, 'user-2');

  const afterSecond = applyAction(afterFirst, 'user-2', 'stand');
  assert.equal(afterSecond.phase, 'player_turns');
  assert.equal(afterSecond.currentTurnUserId, 'user-3');

  const settled = applyAction(afterSecond, 'user-3', 'stand');
  assert.equal(settled.phase, 'settled');
  assert.equal(settled.currentTurnUserId, null);
  assert.equal(playerById(settled, 'user-1').outcome, 'push');
  assert.equal(playerById(settled, 'user-2').outcome, 'lose');
  assert.equal(playerById(settled, 'user-3').outcome, 'lose');
});

test('double raises the bet, draws one card, auto-stands, and pays 1:1 on the doubled stake', () => {
  const state = makeState({
    players: [
      makePlayer('user-1', [card('5', 'clubs'), card('5', 'diamonds')]),
      makePlayer('user-2', [card('10', 'clubs'), card('8', 'diamonds')]),
    ],
    dealer: makeDealer([card('10'), card('7')]), // 17
    deck: [card('10', 'hearts')],
    currentTurnUserId: 'user-1',
  });

  const afterDouble = applyAction(state, 'user-1', 'double');
  const doubled = playerById(afterDouble, 'user-1');
  assert.equal(doubled.cards.length, 3);
  assert.equal(doubled.total, 20);
  assert.equal(doubled.bet, 20);
  assert.equal(doubled.status, 'stood');
  assert.equal(afterDouble.currentTurnUserId, 'user-2');

  const settled = applyAction(afterDouble, 'user-2', 'stand');
  assert.equal(playerById(settled, 'user-1').outcome, 'win');
  assert.equal(playerById(settled, 'user-1').net, 20);
});

test('double bust loses the doubled stake', () => {
  const state = makeState({
    players: [
      makePlayer('user-1', [card('10', 'clubs'), card('9', 'diamonds')]),
      makePlayer('user-2', [card('10', 'clubs'), card('8', 'diamonds')]),
    ],
    dealer: makeDealer([card('10'), card('8')]), // 18
    deck: [card('5', 'hearts')],
    currentTurnUserId: 'user-1',
  });

  const afterDouble = applyAction(state, 'user-1', 'double');
  assert.equal(playerById(afterDouble, 'user-1').status, 'bust');
  assert.equal(playerById(afterDouble, 'user-1').bet, 20);
  assert.equal(afterDouble.currentTurnUserId, 'user-2');

  const settled = applyAction(afterDouble, 'user-2', 'stand');
  assert.equal(playerById(settled, 'user-1').outcome, 'lose');
  assert.equal(playerById(settled, 'user-1').net, -20);
});

test('double is rejected after a hit and on a natural blackjack', () => {
  const afterHit = makeState({
    players: [makePlayer('user-1', [card('5'), card('5'), card('2')])],
    dealer: makeDealer([card('10'), card('7')]),
    deck: [card('10')],
    currentTurnUserId: 'user-1',
  });
  expectEngineError('ERR_BLACKJACK_DOUBLE_NOT_ALLOWED', () =>
    applyAction(afterHit, 'user-1', 'double'),
  );

  const natural = makeState({
    players: [makePlayer('user-1', [card('A'), card('K')], { status: 'playing' })],
    dealer: makeDealer([card('10'), card('7')]),
    deck: [card('10')],
    currentTurnUserId: 'user-1',
  });
  expectEngineError('ERR_BLACKJACK_DOUBLE_NOT_ALLOWED', () =>
    applyAction(natural, 'user-1', 'double'),
  );
});

test('actions are rejected outside player turns, out of turn, and for unknown actions', () => {
  const state = makeState({
    players: [makePlayer('user-1', [card('10'), card('7')])],
    dealer: makeDealer([card('10'), card('7')]),
    currentTurnUserId: 'user-1',
  });

  expectEngineError('ERR_BLACKJACK_WRONG_PHASE', () =>
    applyAction({ ...state, phase: 'lobby' }, 'user-1', 'hit'),
  );
  expectEngineError('ERR_BLACKJACK_WRONG_PHASE', () =>
    applyAction({ ...state, phase: 'settled' }, 'user-1', 'hit'),
  );
  expectEngineError('ERR_BLACKJACK_NOT_YOUR_TURN', () =>
    applyAction({ ...state, currentTurnUserId: 'user-2' }, 'user-1', 'hit'),
  );
  expectEngineError('ERR_BLACKJACK_NOT_YOUR_TURN', () => applyAction(state, 'stranger', 'hit'));
  expectEngineError('ERR_BLACKJACK_INVALID_ACTION', () =>
    applyAction(state, 'user-1', 'fold' as BlackjackAction),
  );
  expectEngineError('ERR_BLACKJACK_INVALID_ACTION', () =>
    applyAction(
      { ...state, players: [makePlayer('user-1', [card('10'), card('7')], { status: 'stood' })] },
      'user-1',
      'hit',
    ),
  );
});

test('finishRound draws the dealer to 17 and stands on 17', () => {
  const state = makeState({
    players: [makePlayer('user-1', [card('10'), card('8')], { status: 'stood' })], // 18
    dealer: makeDealer([card('10'), card('5')]), // 15
    deck: [card('2'), card('K')],
    currentTurnUserId: null,
  });

  const result = finishRound(state);
  assert.equal(result.state.phase, 'settled');
  assert.deepEqual(
    result.state.dealer.cards.map((item) => item.rank),
    ['10', '5', '2'],
  );
  assert.equal(result.state.dealer.total, 17);
  assert.equal(result.state.deck.length, 1);
  assert.deepEqual(result.results, [
    { userId: 'user-1', net: 10, hands: [{ outcome: 'win', net: 10 }] },
  ]);
});

test('finishRound stands on soft 17 and does not draw', () => {
  const state = makeState({
    players: [makePlayer('user-1', [card('10'), card('8')], { status: 'stood' })], // 18
    dealer: makeDealer([card('A'), card('6')]), // soft 17
    deck: [card('K')],
    currentTurnUserId: null,
  });

  const result = finishRound(state);
  assert.equal(result.state.dealer.total, 17);
  assert.equal(result.state.dealer.cards.length, 2);
  assert.equal(result.state.deck.length, 1);
  assert.deepEqual(result.results, [
    { userId: 'user-1', net: 10, hands: [{ outcome: 'win', net: 10 }] },
  ]);
});

test('finishRound handles dealer bust and pays non-bust players', () => {
  const state = makeState({
    players: [
      makePlayer('user-1', [card('10'), card('7')], { status: 'stood' }), // 17
      makePlayer('user-2', [card('10'), card('9'), card('5')], { status: 'bust' }), // 24
    ],
    dealer: makeDealer([card('10'), card('6')]), // 16
    deck: [card('K')],
    currentTurnUserId: null,
  });

  const result = finishRound(state);
  assert.equal(result.state.dealer.total, 26);
  assert.deepEqual(result.results, [
    { userId: 'user-1', net: 10, hands: [{ outcome: 'win', net: 10 }] },
    { userId: 'user-2', net: -10, hands: [{ outcome: 'lose', net: -10 }] },
  ]);
});

test('finishRound settles win, lose, push, natural blackjack, and dealer blackjack', () => {
  const state = makeState({
    players: [
      makePlayer('user-1', [card('A'), card('K')], { status: 'blackjack' }), // natural
      makePlayer('user-2', [card('10'), card('9')], { status: 'stood' }), // 19
      makePlayer('user-3', [card('10'), card('7')], { status: 'stood' }), // 17
      makePlayer('user-4', [card('10'), card('8'), card('5')], { status: 'bust' }), // 23
    ],
    dealer: makeDealer([card('10'), card('8')]), // 18
    currentTurnUserId: null,
  });

  const result = finishRound(state);
  assert.deepEqual(result.results, [
    { userId: 'user-1', net: 15, hands: [{ outcome: 'blackjack', net: 15 }] },
    { userId: 'user-2', net: 10, hands: [{ outcome: 'win', net: 10 }] },
    { userId: 'user-3', net: -10, hands: [{ outcome: 'lose', net: -10 }] },
    { userId: 'user-4', net: -10, hands: [{ outcome: 'lose', net: -10 }] },
  ]);

  const dealerBlackjack = makeState({
    players: [
      makePlayer('user-1', [card('A'), card('K')], { status: 'blackjack' }),
      makePlayer('user-2', [card('10'), card('9')], { status: 'stood' }),
      makePlayer('user-3', [card('10'), card('8'), card('5')], { status: 'bust' }),
    ],
    dealer: makeDealer([card('A'), card('K')]), // natural blackjack
    currentTurnUserId: null,
  });
  assert.deepEqual(finishRound(dealerBlackjack).results, [
    { userId: 'user-1', net: 0, hands: [{ outcome: 'push', net: 0 }] },
    { userId: 'user-2', net: -10, hands: [{ outcome: 'lose', net: -10 }] },
    { userId: 'user-3', net: -10, hands: [{ outcome: 'lose', net: -10 }] },
  ]);
});

test('finishRound leaves scoreboard accumulation to the service and is idempotent', () => {
  const scoreboard = [{ userId: 'user-1', name: 'Alice', score: 5 }];
  const state = makeState({
    players: [makePlayer('user-1', [card('A'), card('K')], { status: 'blackjack' })],
    dealer: makeDealer([card('10'), card('7')]),
    scoreboard,
    currentTurnUserId: null,
  });

  const result = finishRound(state);
  assert.deepEqual(result.state.scoreboard, scoreboard);
  assert.deepEqual(finishRound(result.state), result);
});

test('actions and settlement preserve dealer scores because the bank belongs to the service', () => {
  const dealerScores = [{ userId: DEALER.userId, score: 7 }];
  const state = makeState({
    players: [makePlayer('user-1', [card('10', 'clubs'), card('9', 'diamonds')])], // 19
    dealerPlayer: DEALER,
    dealerScores,
    dealer: makeDealer([card('10', 'spades'), card('7', 'hearts')]), // 17
    currentTurnUserId: 'user-1',
  });

  const settled = applyAction(state, 'user-1', 'stand');

  assert.equal(settled.phase, 'settled');
  assert.deepEqual(settled.dealerPlayer, DEALER);
  assert.deepEqual(settled.dealerScores, dealerScores);
  assert.equal(playerById(settled, 'user-1').outcome, 'win');
  assert.deepEqual(toView(settled).dealerPlayer, {
    userId: DEALER.userId,
    name: DEALER.name,
    score: 7,
  });
});

test('finishRound rejects lobby states and rounds with active players', () => {
  expectEngineError('ERR_BLACKJACK_WRONG_PHASE', () => finishRound(makeState({ phase: 'lobby' })));
  expectEngineError('ERR_BLACKJACK_WRONG_PHASE', () =>
    finishRound(
      makeState({
        players: [makePlayer('user-1', [card('10'), card('7')])],
        dealer: makeDealer([card('10'), card('7')]),
        currentTurnUserId: 'user-1',
      }),
    ),
  );
});

test('dealer stands on DEALER_STANDS_ON and the constant matches the rules', () => {
  assert.equal(DEALER_STANDS_ON, 17);
  assert.equal(BLACKJACK_RULES.dealerStandsOn, DEALER_STANDS_ON);
  assert.equal(BLACKJACK_RULES.bet, BET);
  assert.equal(BLACKJACK_RULES.doubleBet, 20);
});

test('isSoft17 detects only 17s where an ace is still counted as 11', () => {
  assert.equal(isSoft17([card('A'), card('6')]), true);
  assert.equal(isSoft17([card('A'), card('A'), card('5')]), true);
  assert.equal(isSoft17([card('A'), card('3'), card('3')]), true);
  assert.equal(isSoft17([card('10'), card('7')]), false);
  assert.equal(isSoft17([card('A'), card('7')]), false);
  assert.equal(isSoft17([card('A'), card('5'), card('2')]), false);
});

test('finishPlayerTurns pauses on soft 17 for the dealer-player decision', () => {
  const state = makeState({
    players: [makePlayer('user-1', [card('10'), card('8')], { status: 'stood' })],
    dealerPlayer: DEALER,
    dealer: makeDealer([card('A', 'spades'), card('6', 'hearts')]),
    currentTurnUserId: null,
  });

  const next = finishPlayerTurns(state);
  assert.equal(next.phase, 'dealer_turn');
  assert.equal(next.currentTurnUserId, null);
  assert.equal(next.dealer.total, 17);
  assert.equal(isSoft17(next.dealer.cards), true);

  const view = toView(next);
  assert.equal(view.phase, 'dealer_turn');
  assert.equal(view.dealerCanDraw, true);
  assert.equal(view.dealer.hidden, false);
  assert.deepEqual(
    view.dealer.cards.map((item) => item.rank),
    ['A', '6'],
  );
});

test('finishPlayerTurns auto-draws to a soft 17 and then pauses', () => {
  const state = makeState({
    players: [makePlayer('user-1', [card('10'), card('8')], { status: 'stood' })],
    dealerPlayer: DEALER,
    dealer: makeDealer([card('A', 'spades'), card('5', 'hearts')]), // soft 16
    deck: [card('A', 'clubs')], // becomes soft 17
    currentTurnUserId: null,
  });

  const next = finishPlayerTurns(state);
  assert.equal(next.phase, 'dealer_turn');
  assert.equal(next.dealer.cards.length, 3);
  assert.equal(next.dealer.total, 17);
  assert.equal(isSoft17(next.dealer.cards), true);
  assert.equal(next.deck.length, 0);
});

test('a non-soft 17 settles without a dealer decision', () => {
  const state = makeState({
    players: [makePlayer('user-1', [card('10'), card('8')], { status: 'stood' })],
    dealerPlayer: DEALER,
    dealer: makeDealer([card('10', 'spades'), card('7', 'hearts')]), // hard 17
    currentTurnUserId: null,
  });

  const next = finishPlayerTurns(state);
  assert.equal(next.phase, 'settled');
  assert.equal(toView(next).dealerCanDraw, false);
  assert.equal(toView(next).dealer.hidden, false);
});

test('dealerStand settles a soft 17 at 17 against the players', () => {
  const state = makeState({
    players: [makePlayer('user-1', [card('10'), card('8')], { status: 'stood' })], // 18
    dealerPlayer: DEALER,
    dealer: makeDealer([card('A', 'spades'), card('6', 'hearts')]), // soft 17
    currentTurnUserId: null,
  });

  const settled = dealerStand(finishPlayerTurns(state));
  assert.equal(settled.phase, 'settled');
  assert.equal(settled.dealer.total, 17);
  assert.equal(playerById(settled, 'user-1').outcome, 'win');
  assert.equal(playerById(settled, 'user-1').net, 10);
});

test('dealerHit draws exactly one card and auto-stands, even below 17', () => {
  const state = makeState({
    players: [makePlayer('user-1', [card('10'), card('8')], { status: 'stood' })], // 18
    dealerPlayer: DEALER,
    dealer: makeDealer([card('A', 'spades'), card('6', 'hearts')]), // soft 17
    deck: [card('6', 'clubs')], // A+6+6 = 13
    currentTurnUserId: null,
  });

  const settled = dealerHit(finishPlayerTurns(state));
  assert.equal(settled.phase, 'settled');
  assert.equal(settled.dealer.cards.length, 3);
  assert.equal(settled.dealer.total, 13);
  assert.equal(settled.deck.length, 0);
  assert.equal(playerById(settled, 'user-1').outcome, 'win');
  assert.equal(playerById(settled, 'user-1').net, 10);
});

test('dealerHit is rejected outside the dealer turn and settles from soft 17', () => {
  const soft17 = finishPlayerTurns(
    makeState({
      players: [makePlayer('user-1', [card('10'), card('8')], { status: 'stood' })],
      dealerPlayer: DEALER,
      dealer: makeDealer([card('A', 'spades'), card('6', 'hearts')]),
      deck: [card('10', 'clubs')], // A+6+10 = 17 with the ace counted as 1
      currentTurnUserId: null,
    }),
  );

  expectEngineError('ERR_BLACKJACK_WRONG_PHASE', () =>
    dealerHit(makeState({ phase: 'player_turns' })),
  );
  expectEngineError('ERR_BLACKJACK_WRONG_PHASE', () =>
    dealerStand(makeState({ phase: 'settled' })),
  );
  assert.equal(dealerHit(soft17).dealer.total, 17);
});

test('a soft 17 without a selected dealer settles without a dealer_turn', () => {
  const next = finishPlayerTurns(
    makeState({
      players: [makePlayer('user-1', [card('10'), card('8')], { status: 'stood' })],
      dealer: makeDealer([card('A', 'spades'), card('6', 'hearts')]),
      currentTurnUserId: null,
    }),
  );

  assert.equal(next.phase, 'settled');
  assert.equal(next.dealer.total, 17);
});

test('toView reports dealerCanDraw only in dealer_turn', () => {
  const playerTurns = makeState({
    players: [makePlayer('user-1', [card('10'), card('8')])],
    dealerPlayer: DEALER,
    dealer: makeDealer([card('A'), card('6')]),
    currentTurnUserId: 'user-1',
  });
  assert.equal(toView(playerTurns).dealerCanDraw, false);

  const dealerTurn = finishPlayerTurns({
    ...playerTurns,
    players: [makePlayer('user-1', [card('10'), card('8')], { status: 'stood' })],
    currentTurnUserId: null,
  });
  assert.equal(toView(dealerTurn).dealerCanDraw, true);
});

test('maxHandsForPlayerCount shares the table ceiling between players', () => {
  assert.equal(maxHandsForPlayerCount(0), 0);
  assert.equal(maxHandsForPlayerCount(1), 6);
  assert.equal(maxHandsForPlayerCount(2), 6);
  assert.equal(maxHandsForPlayerCount(3), 4);
  assert.equal(maxHandsForPlayerCount(4), 3);
  assert.equal(maxHandsForPlayerCount(5), 2);
  assert.equal(maxHandsForPlayerCount(6), 2);
});

test('split turns one pair into two hands, draws one card each, and keeps the first hand current', () => {
  const state = makeState({
    players: [
      makePlayer('user-1', [card('5', 'clubs'), card('5', 'diamonds')]),
      makePlayer('user-2', [card('10', 'clubs'), card('8', 'diamonds')]),
    ],
    dealer: makeDealer([card('10'), card('7')]),
    deck: [card('4', 'hearts'), card('9', 'spades')],
    currentTurnUserId: 'user-1',
  });

  const next = applyAction(state, 'user-1', 'split');
  const hands = handsOf(next, 'user-1');

  assert.equal(hands.length, 2);
  assert.deepEqual(hands[0]?.cards, [card('5', 'clubs'), card('4', 'hearts')]);
  assert.equal(hands[0]?.total, 9);
  assert.equal(hands[0]?.status, 'playing');
  assert.equal(hands[0]?.bet, BET);
  assert.deepEqual(hands[1]?.cards, [card('5', 'diamonds'), card('9', 'spades')]);
  assert.equal(hands[1]?.total, 14);
  assert.equal(hands[1]?.status, 'playing');
  assert.equal(hands[1]?.bet, BET);
  assert.equal(next.currentTurnUserId, 'user-1');
  assert.equal(next.currentTurnHandIndex, 0);
  assert.equal(next.deck.length, 0);
  assert.equal(tableHandCount(next.players), 3);
  // The source state is not mutated.
  assert.equal(handsOf(state, 'user-1').length, 1);
  assert.equal(state.deck.length, 2);
});

test('split moves to the second hand when the first split hand stands on 21', () => {
  const state = makeState({
    players: [makePlayer('user-1', [card('10', 'clubs'), card('10', 'diamonds')])],
    dealer: makeDealer([card('10'), card('7')]),
    deck: [card('A', 'hearts'), card('2', 'spades')],
    currentTurnUserId: 'user-1',
  });

  const next = applyAction(state, 'user-1', 'split');
  const hands = handsOf(next, 'user-1');

  assert.equal(hands[0]?.total, 21);
  assert.equal(hands[0]?.status, 'stood');
  assert.equal(hands[1]?.total, 12);
  assert.equal(hands[1]?.status, 'playing');
  assert.equal(next.currentTurnUserId, 'user-1');
  assert.equal(next.currentTurnHandIndex, 1);
});

test('split aces receive exactly one card each and both stand automatically', () => {
  const state = makeState({
    players: [
      makePlayer('user-1', [card('A', 'clubs'), card('A', 'diamonds')]),
      makePlayer('user-2', [card('10', 'clubs'), card('8', 'diamonds')]),
    ],
    dealer: makeDealer([card('10'), card('7')]),
    deck: [card('K', 'hearts'), card('5', 'spades')],
    currentTurnUserId: 'user-1',
  });

  const next = applyAction(state, 'user-1', 'split');
  const hands = handsOf(next, 'user-1');

  assert.equal(hands.length, 2);
  assert.deepEqual(hands[0]?.cards, [card('A', 'clubs'), card('K', 'hearts')]);
  assert.equal(hands[0]?.status, 'stood');
  assert.deepEqual(hands[1]?.cards, [card('A', 'diamonds'), card('5', 'spades')]);
  assert.equal(hands[1]?.status, 'stood');
  assert.equal(next.currentTurnUserId, 'user-2');
  assert.equal(next.currentTurnHandIndex, 0);
});

test('split is rejected for unequal card values and for hands with more than two cards', () => {
  const unequal = makeState({
    players: [makePlayer('user-1', [card('K', 'clubs'), card('9', 'diamonds')])],
    dealer: makeDealer([card('10'), card('7')]),
    deck: [card('4'), card('5')],
    currentTurnUserId: 'user-1',
  });
  expectEngineError('ERR_BLACKJACK_SPLIT_NOT_ALLOWED', () =>
    applyAction(unequal, 'user-1', 'split'),
  );

  const threeCards = makeState({
    players: [makePlayer('user-1', [card('5'), card('5'), card('2')])],
    dealer: makeDealer([card('10'), card('7')]),
    deck: [card('4'), card('5')],
    currentTurnUserId: 'user-1',
  });
  expectEngineError('ERR_BLACKJACK_SPLIT_NOT_ALLOWED', () =>
    applyAction(threeCards, 'user-1', 'split'),
  );
});

test('split respects the two-hand cap of a six-player table', () => {
  const state = makeState({
    players: [
      makeMultiPlayer('user-1', [
        makeHand([card('5'), card('5')]),
        makeHand([card('10'), card('8')], { status: 'stood' }),
      ]),
      makePlayer('user-2', [card('10'), card('8')]),
      makePlayer('user-3', [card('10'), card('8')]),
      makePlayer('user-4', [card('10'), card('8')]),
      makePlayer('user-5', [card('10'), card('8')]),
      makePlayer('user-6', [card('10'), card('8')]),
    ],
    dealer: makeDealer([card('10'), card('7')]),
    deck: [card('4'), card('5')],
    currentTurnUserId: 'user-1',
  });

  expectEngineError('ERR_BLACKJACK_HAND_LIMIT_REACHED', () =>
    applyAction(state, 'user-1', 'split'),
  );
});

test('split respects the 12-hand table cap', () => {
  const playerOneHands = Array.from({ length: 6 }, (_, index) =>
    makeHand(
      index === 0 ? [card('5'), card('5')] : [card('10'), card('8')],
      index === 0 ? {} : { status: 'stood' },
    ),
  );
  const playerTwoHands = Array.from({ length: 6 }, () =>
    makeHand([card('10'), card('8')], { status: 'stood' }),
  );
  const state = makeState({
    players: [makeMultiPlayer('user-1', playerOneHands), makeMultiPlayer('user-2', playerTwoHands)],
    dealer: makeDealer([card('10'), card('7')]),
    deck: [card('4'), card('5')],
    currentTurnUserId: 'user-1',
  });

  assert.equal(tableHandCount(state.players), 12);
  expectEngineError('ERR_BLACKJACK_HAND_LIMIT_REACHED', () =>
    applyAction(state, 'user-1', 'split'),
  );
});

test('the turn walks all hands of a player before moving to the next player', () => {
  const state = makeState({
    players: [
      makeMultiPlayer('user-1', [
        makeHand([card('5', 'clubs'), card('5', 'diamonds')]),
        makeHand([card('10', 'clubs'), card('8', 'diamonds')]),
      ]),
      makePlayer('user-2', [card('10', 'clubs'), card('9', 'diamonds')]),
    ],
    dealer: makeDealer([card('10'), card('7')]),
    deck: [],
    currentTurnUserId: 'user-1',
  });

  const afterFirst = applyAction(state, 'user-1', 'stand');
  assert.equal(afterFirst.currentTurnUserId, 'user-1');
  assert.equal(afterFirst.currentTurnHandIndex, 1);

  const afterSecond = applyAction(afterFirst, 'user-1', 'stand');
  assert.equal(afterSecond.currentTurnUserId, 'user-2');
  assert.equal(afterSecond.currentTurnHandIndex, 0);
});

test('double after split raises the stake of the active hand only', () => {
  const state = makeState({
    players: [
      makeMultiPlayer('user-1', [
        makeHand([card('5', 'clubs'), card('6', 'diamonds')]),
        makeHand([card('9', 'clubs'), card('9', 'diamonds')]),
      ]),
      makePlayer('user-2', [card('10', 'clubs'), card('8', 'diamonds')]),
    ],
    dealer: makeDealer([card('10'), card('7')]),
    deck: [card('10', 'hearts')],
    currentTurnUserId: 'user-1',
  });

  const next = applyAction(state, 'user-1', 'double');
  const hands = handsOf(next, 'user-1');

  assert.equal(hands[0]?.bet, 20);
  assert.equal(hands[0]?.total, 21);
  assert.equal(hands[0]?.status, 'stood');
  assert.equal(hands[1]?.bet, BET);
  assert.equal(next.currentTurnUserId, 'user-1');
  assert.equal(next.currentTurnHandIndex, 1);
});

test('settlement aggregates hands and never pays 3:2 for a 21 collected after a split', () => {
  const state = makeState({
    players: [
      makeMultiPlayer('user-1', [
        makeHand([card('A'), card('K')], { status: 'blackjack' }),
        makeHand([card('A'), card('K')], { status: 'stood' }),
      ]),
    ],
    dealer: makeDealer([card('10'), card('8')]),
    currentTurnUserId: null,
  });

  const result = finishRound(state);
  assert.deepEqual(result.results, [
    {
      userId: 'user-1',
      net: 25,
      hands: [
        { outcome: 'blackjack', net: 15 },
        { outcome: 'win', net: 10 },
      ],
    },
  ]);
  const hands = handsOf(result.state, 'user-1');
  assert.deepEqual(
    hands.map((hand) => hand.outcome),
    ['blackjack', 'win'],
  );

  const dealerBlackjack = makeState({
    players: [
      makeMultiPlayer('user-2', [
        makeHand([card('A'), card('K')], { status: 'blackjack' }),
        makeHand([card('A'), card('K')], { status: 'stood' }),
      ]),
    ],
    dealer: makeDealer([card('A'), card('K')]),
    currentTurnUserId: null,
  });
  assert.deepEqual(finishRound(dealerBlackjack).results[0]?.hands, [
    { outcome: 'push', net: 0 },
    { outcome: 'lose', net: -10 },
  ]);
});
