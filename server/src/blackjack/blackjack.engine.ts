import { randomInt as nodeRandomInt } from 'node:crypto';
import {
  BET,
  type BlackjackAction,
  type Card,
  DEALER_STANDS_ON,
  type DealerPlayer,
  type DealerPlayerView,
  type DealerScoreEntry,
  type ErrorCode,
  type GameRules,
  type GameState,
  type GameView,
  type HandOutcome,
  type HandSelection,
  type HandState,
  MAX_HANDS_PER_PLAYER,
  MAX_ROUND_PLAYERS,
  MAX_TABLE_HANDS,
  type PlayerState,
  RANKS,
  type ScoreboardEntry,
  SUITS,
} from './blackjack.types.js';

/** Synchronous randomness source with the same contract as `crypto.randomInt(min, max)`. */
export type RandomInt = (min: number, max: number) => number;

/** Production randomness source; tests inject a deterministic implementation instead. */
export const cryptoRandomInt: RandomInt = (min, max) => nodeRandomInt(min, max);

/** Rules of the MVP, shared by the engine and the service that builds `GameState`. */
export const BLACKJACK_RULES = {
  bet: BET,
  doubleBet: BET * 2,
  dealerStandsOn: DEALER_STANDS_ON,
  blackjackPayout: { numerator: 3, denominator: 2 },
  splitAllowed: true,
  insuranceAllowed: false,
  surrenderAllowed: false,
  maxPlayers: MAX_ROUND_PLAYERS,
  maxHandsPerTable: MAX_TABLE_HANDS,
  maxHandsPerPlayer: MAX_HANDS_PER_PLAYER,
} as const satisfies GameRules;

/**
 * Per-player hand limit of a round with `playerCount` participants: the table ceiling is
 * shared evenly, but a single player never gets more than `MAX_HANDS_PER_PLAYER`.
 * Examples: 1 player -> 6, 2 -> 3, 3 -> 2, 4 or more -> 1 (no split).
 */
export function maxHandsForPlayerCount(playerCount: number): number {
  if (playerCount <= 0) {
    return 0;
  }
  return Math.min(MAX_HANDS_PER_PLAYER, Math.floor(MAX_TABLE_HANDS / playerCount));
}

/** Total number of hands on the table, including settled, bust and split hands. */
export function tableHandCount(players: readonly PlayerState[]): number {
  return players.reduce((total, player) => total + player.hands.length, 0);
}

/** Minimal player data needed to start a round. */
export interface RoundPlayerInput {
  readonly userId: string;
  readonly name: string;
  /** Hands dealt to this player; defaults to one. The service filters out zero-hand players. */
  readonly hands?: number;
}

/**
 * Room-level fields the engine needs to build a full `GameState`. The service owns the dealer
 * selection and its validation; the engine only keeps the selected dealer out of `players`.
 */
export interface DealRoundContext {
  readonly roomId: string;
  readonly round: number;
  readonly scoreboard: readonly ScoreboardEntry[];
  readonly rules: GameRules;
  /** Selected dealer-player of the room, `null` when no dealer is selected. */
  readonly dealerPlayer: DealerPlayer | null;
  /** Per-user dealer banks copied into the new state unchanged; the engine never credits them. */
  readonly dealerScores: readonly DealerScoreEntry[];
  /**
   * Readiness of room members for the next round. The service validates that every connected
   * non-dealer is ready before dealing; the engine keeps the list across the new round.
   */
  readonly readyUserIds: readonly string[];
  /** Hand selections per room member, already clamped by the service; kept across the round. */
  readonly handSelections: readonly HandSelection[];
}

/** One settled hand of a player; a player has one entry per hand after splits. */
export interface RoundHandResult {
  readonly outcome: HandOutcome;
  readonly net: number;
}

/** Per-player outcome of a settled round; `net` is the sum of all of the player's hands. */
export interface RoundResult {
  readonly userId: string;
  readonly net: number;
  readonly hands: readonly RoundHandResult[];
}

/** New state plus the round results produced by `finishRound`. */
export interface FinishRoundResult {
  readonly state: GameState;
  readonly results: readonly RoundResult[];
}

/** Error carrying the wire code the service should expose to the client. */
export class BlackjackEngineError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'BlackjackEngineError';
    this.code = code;
  }
}

interface DrawnCard {
  readonly card: Card;
  readonly deck: readonly Card[];
}

interface Settlement {
  readonly outcome: HandOutcome;
  readonly net: number;
}

/** Builds one canonical 52-card deck in a stable order. */
export function createDeck(): readonly Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ suit, rank });
    }
  }
  return deck;
}

/**
 * Returns a shuffled copy of `deck` using Fisher-Yates. The input deck is not mutated.
 * Every index comes from the injected `randomInt`; the engine never uses `Math.random`.
 */
export function shuffleDeck(
  deck: readonly Card[],
  randomInt: RandomInt = cryptoRandomInt,
): readonly Card[] {
  const shuffled = [...deck];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const randomIndex = randomInt(0, index + 1);
    const current = getCard(shuffled, index);
    shuffled[index] = getCard(shuffled, randomIndex);
    shuffled[randomIndex] = current;
  }
  return shuffled;
}

/** Value of one card; an ace counts as 11 and is lowered by `handTotal` when needed. */
export function cardValue(card: Card): number {
  switch (card.rank) {
    case 'J':
    case 'Q':
    case 'K':
      return 10;
    case 'A':
      return 11;
    default:
      return Number(card.rank);
  }
}

/** Best total not above 21 when possible: aces count as 11 first, then as 1. */
export function handTotal(cards: readonly Card[]): number {
  let total = 0;
  let aces = 0;

  for (const card of cards) {
    total += cardValue(card);
    if (card.rank === 'A') {
      aces += 1;
    }
  }

  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }

  return total;
}

/** A natural blackjack is exactly two cards with a total of 21. */
export function isBlackjack(cards: readonly Card[]): boolean {
  return cards.length === 2 && handTotal(cards) === 21;
}

/**
 * Returns the dealer bank of `userId`, or `0` when the user has no bank yet. The engine never
 * changes dealer scores: after settlement the service adds `-sum(player.net)` of the round.
 */
export function dealerScoreOf(
  dealerScores: readonly DealerScoreEntry[] | undefined,
  userId: string,
): number {
  const entry = dealerScores?.find((candidate) => candidate.userId === userId);
  return entry?.score ?? 0;
}

/**
 * Deals a new round: two cards to every player and two to the dealer, the second dealer card
 * being the hole card. The state keeps the full dealer hand, the remaining deck, the selected
 * dealer-player and the dealer banks.
 *
 * Players are dealt one card each per pass, then the dealer gets two cards. A player whose id
 * equals the selected dealer id is never dealt to: the dealer does not play, so the service may
 * pass the full connected member list and the engine filters the dealer out. If every player
 * has a natural blackjack, the dealer plays and the round settles immediately.
 */
export function dealRound(
  players: readonly RoundPlayerInput[],
  randomInt: RandomInt,
  context: DealRoundContext,
): GameState {
  const dealerPlayer = context.dealerPlayer;
  const roundPlayers = dealerPlayer
    ? players.filter((player) => player.userId !== dealerPlayer.userId)
    : players;

  if (roundPlayers.length === 0) {
    throw new BlackjackEngineError(
      'ERR_BLACKJACK_NO_PLAYERS',
      'At least one connected player is required to start a round',
    );
  }
  if (roundPlayers.length > MAX_ROUND_PLAYERS) {
    throw new BlackjackEngineError(
      'ERR_BLACKJACK_TABLE_FULL',
      `A table supports at most ${MAX_ROUND_PLAYERS} players`,
    );
  }

  const handCounts = roundPlayers.map((player) => player.hands ?? 1);
  const tableHands = handCounts.reduce((sum, count) => sum + count, 0);
  if (
    handCounts.some((count) => !Number.isInteger(count) || count < 1) ||
    tableHands > MAX_TABLE_HANDS
  ) {
    throw new BlackjackEngineError(
      'ERR_BLACKJACK_HAND_LIMIT_REACHED',
      `A table supports at most ${MAX_TABLE_HANDS} hands`,
    );
  }

  let deck = shuffleDeck(createDeck(), randomInt);
  const hands: Card[][][] = handCounts.map((count) =>
    Array.from({ length: count }, () => [] as Card[]),
  );

  for (let pass = 0; pass < 2; pass += 1) {
    for (const playerHands of hands) {
      for (const hand of playerHands) {
        const drawn = drawCard(deck);
        deck = drawn.deck;
        hand.push(drawn.card);
      }
    }
  }

  const dealerCards: Card[] = [];
  for (let index = 0; index < 2; index += 1) {
    const drawn = drawCard(deck);
    deck = drawn.deck;
    dealerCards.push(drawn.card);
  }

  const dealtPlayers: PlayerState[] = roundPlayers.map((player, index) => ({
    userId: player.userId,
    name: player.name,
    hands: (hands[index] ?? []).map((cards) => dealHand(cards)),
  }));

  const firstTurn = firstPlayingHand(dealtPlayers);
  const state: GameState = {
    roomId: context.roomId,
    round: context.round,
    phase: 'player_turns',
    deck,
    players: dealtPlayers,
    dealerPlayer,
    dealerScores: [...context.dealerScores],
    dealer: { cards: dealerCards, total: handTotal(dealerCards) },
    currentTurnUserId: firstTurn?.userId ?? null,
    currentTurnHandIndex: firstTurn?.handIndex ?? null,
    scoreboard: [...context.scoreboard],
    readyUserIds: [...context.readyUserIds],
    handSelections: [...context.handSelections],
    rules: context.rules,
  };

  // With no active player (everyone has a natural blackjack) the dealer phase starts right away.
  return state.currentTurnUserId === null ? finishPlayerTurns(state) : state;
}

/**
 * Applies one action and returns a new state. The source state and its arrays are never
 * mutated. When the action ends the last hand, the dealer plays and the round settles within
 * the same call; callers therefore always receive a valid state.
 */
export function applyAction(state: GameState, userId: string, action: BlackjackAction): GameState {
  if (state.phase !== 'player_turns') {
    throw new BlackjackEngineError('ERR_BLACKJACK_WRONG_PHASE', 'The round is not in progress');
  }

  const playerIndex = state.players.findIndex((player) => player.userId === userId);
  const player = playerIndex === -1 ? undefined : state.players[playerIndex];
  const handIndex = state.currentTurnHandIndex ?? 0;
  const hand = player?.hands[handIndex];
  if (!player || state.currentTurnUserId !== userId || !hand) {
    throw new BlackjackEngineError('ERR_BLACKJACK_NOT_YOUR_TURN', 'It is not your turn');
  }
  if (hand.status !== 'playing') {
    throw new BlackjackEngineError('ERR_BLACKJACK_INVALID_ACTION', 'The player cannot act now');
  }

  let deck = state.deck;
  let hands: readonly HandState[];

  switch (action) {
    case 'hit': {
      const drawn = drawCard(deck);
      deck = drawn.deck;
      hands = replaceHand(
        player.hands,
        handIndex,
        withHand(hand, [...hand.cards, drawn.card], hand.bet),
      );
      break;
    }
    case 'stand': {
      hands = replaceHand(player.hands, handIndex, { ...hand, status: 'stood' });
      break;
    }
    case 'double': {
      if (hand.cards.length !== 2 || isBlackjack(hand.cards)) {
        throw new BlackjackEngineError(
          'ERR_BLACKJACK_DOUBLE_NOT_ALLOWED',
          'Double is only allowed on the first two cards of a non-blackjack hand',
        );
      }
      const drawn = drawCard(deck);
      deck = drawn.deck;
      hands = replaceHand(
        player.hands,
        handIndex,
        withDoubleHand(hand, [...hand.cards, drawn.card], BET * 2),
      );
      break;
    }
    case 'split': {
      const split = splitHand(state, player, handIndex, deck);
      deck = split.deck;
      hands = split.hands;
      break;
    }
    default: {
      throw new BlackjackEngineError('ERR_BLACKJACK_INVALID_ACTION', 'Unknown player action');
    }
  }

  const players = state.players.map((candidate, index) =>
    index === playerIndex ? { ...player, hands } : candidate,
  );
  // The split source index now points at the first split hand; a hand that can still act stays
  // current, otherwise the search moves to the next hand of this player and then to the next.
  const next = nextPlayingHand(players, playerIndex, handIndex);
  const nextState: GameState = {
    ...state,
    deck,
    players,
    currentTurnUserId: next?.userId ?? null,
    currentTurnHandIndex: next?.handIndex ?? null,
  };

  return next === null ? finishPlayerTurns(nextState) : nextState;
}

interface PlayingHandRef {
  readonly userId: string;
  readonly handIndex: number;
}

/** First hand with status `playing`, in player order and then hand order. */
function firstPlayingHand(players: readonly PlayerState[]): PlayingHandRef | null {
  for (const player of players) {
    const handIndex = player.hands.findIndex((hand) => hand.status === 'playing');
    if (handIndex !== -1) {
      return { userId: player.userId, handIndex };
    }
  }
  return null;
}

/**
 * Next hand that must act after the current one. The current hand is returned while it is
 * still `playing`; otherwise the search continues with the next hand of the same player, then
 * with the following players.
 */
function nextPlayingHand(
  players: readonly PlayerState[],
  playerIndex: number,
  handIndex: number,
): PlayingHandRef | null {
  const player = players[playerIndex];
  if (!player) {
    return null;
  }
  const current = player.hands[handIndex];
  if (current?.status === 'playing') {
    return { userId: player.userId, handIndex };
  }
  for (let index = handIndex + 1; index < player.hands.length; index += 1) {
    if (player.hands[index]?.status === 'playing') {
      return { userId: player.userId, handIndex: index };
    }
  }
  return firstPlayingHand(players.slice(playerIndex + 1));
}

interface SplitResult {
  readonly deck: readonly Card[];
  readonly hands: readonly HandState[];
}

/**
 * Splits the current two-card hand of equal value into two hands, drawing one new card for
 * each. Split aces receive exactly one card and stand automatically. Every split hand keeps
 * the source stake and is never a natural blackjack.
 */
function splitHand(
  state: GameState,
  player: PlayerState,
  handIndex: number,
  deck: readonly Card[],
): SplitResult {
  const hand = player.hands[handIndex];
  if (hand?.cards.length !== 2) {
    throw new BlackjackEngineError(
      'ERR_BLACKJACK_SPLIT_NOT_ALLOWED',
      'Split is only allowed on the first two cards of a hand',
    );
  }
  const first = getCard(hand.cards, 0);
  const second = getCard(hand.cards, 1);
  if (cardValue(first) !== cardValue(second)) {
    throw new BlackjackEngineError(
      'ERR_BLACKJACK_SPLIT_NOT_ALLOWED',
      'Split is only allowed when both cards have the same value',
    );
  }
  if (tableHandCount(state.players) >= MAX_TABLE_HANDS) {
    throw new BlackjackEngineError(
      'ERR_BLACKJACK_HAND_LIMIT_REACHED',
      `A table supports at most ${MAX_TABLE_HANDS} hands`,
    );
  }
  if (player.hands.length >= maxHandsForPlayerCount(state.players.length)) {
    throw new BlackjackEngineError(
      'ERR_BLACKJACK_HAND_LIMIT_REACHED',
      'This player has reached the hand limit for the current table size',
    );
  }

  const firstDraw = drawCard(deck);
  const secondDraw = drawCard(firstDraw.deck);
  const aceSplit = first.rank === 'A';
  const hands = [...player.hands];
  hands.splice(
    handIndex,
    1,
    dealSplitHand([first, firstDraw.card], hand.bet, aceSplit),
    dealSplitHand([second, secondDraw.card], hand.bet, aceSplit),
  );

  return { deck: secondDraw.deck, hands };
}

/**
 * A hand is a soft 17 when it totals 17 and one of its aces is still counted as 11. For a
 * 17, that is equivalent to counting every ace as 1 and adding the 10-point bonus of one ace.
 */
export function isSoft17(cards: readonly Card[]): boolean {
  if (handTotal(cards) !== 17) {
    return false;
  }
  let hasAce = false;
  let hardTotal = 0;
  for (const card of cards) {
    if (card.rank === 'A') {
      hasAce = true;
      hardTotal += 1;
    } else {
      hardTotal += cardValue(card);
    }
  }
  return hasAce && hardTotal + 10 === 17;
}

/**
 * Runs the dealer's mandatory draws after the last player has acted. The dealer draws while
 * below 17; a final soft 17 pauses in `dealer_turn` for the selected dealer-player's optional
 * decision, every other total settles immediately.
 */
export function finishPlayerTurns(state: GameState): GameState {
  if (state.phase !== 'player_turns') {
    throw new BlackjackEngineError('ERR_BLACKJACK_WRONG_PHASE', 'There is no round to finish');
  }
  if (state.players.some((player) => player.hands.some((hand) => hand.status === 'playing'))) {
    throw new BlackjackEngineError(
      'ERR_BLACKJACK_WRONG_PHASE',
      'The round still has players who can act',
    );
  }

  let deck = state.deck;
  const dealerCards = [...state.dealer.cards];
  while (handTotal(dealerCards) < DEALER_STANDS_ON) {
    const drawn = drawCard(deck);
    deck = drawn.deck;
    dealerCards.push(drawn.card);
  }

  const advanced: GameState = {
    ...state,
    deck,
    dealer: { cards: dealerCards, total: handTotal(dealerCards) },
    currentTurnUserId: null,
    currentTurnHandIndex: null,
  };

  // Only a soft 17 with a selected dealer-player gives an optional decision; everything else
  // is settled by the house rules immediately. A state without a dealer (legacy/tests) has
  // no one to decide, so the house stands automatically.
  if (isSoft17(dealerCards) && state.dealerPlayer !== null) {
    return { ...advanced, phase: 'dealer_turn' };
  }
  return settleRound(advanced);
}

/**
 * Optional dealer decision: draw exactly one card and settle, regardless of the new total.
 * The phase is entered only for a soft 17, so the dealer can always draw here.
 */
export function dealerHit(state: GameState): GameState {
  if (state.phase !== 'dealer_turn') {
    throw new BlackjackEngineError('ERR_BLACKJACK_WRONG_PHASE', 'The dealer is not to act');
  }
  if (!isSoft17(state.dealer.cards)) {
    throw new BlackjackEngineError(
      'ERR_BLACKJACK_INVALID_ACTION',
      'The dealer may draw only on a soft 17',
    );
  }

  const drawn = drawCard(state.deck);
  const cards = [...state.dealer.cards, drawn.card];
  return settleRound({
    ...state,
    deck: drawn.deck,
    dealer: { cards, total: handTotal(cards) },
  });
}

/** Dealer declines the optional soft-17 card; settle the round with the current hand. */
export function dealerStand(state: GameState): GameState {
  if (state.phase !== 'dealer_turn') {
    throw new BlackjackEngineError('ERR_BLACKJACK_WRONG_PHASE', 'The dealer is not to act');
  }
  return settleRound(state);
}

/**
 * Test and maintenance helper: finishes a round without asking the dealer-player, standing on
 * a soft 17. Production code uses `finishPlayerTurns` + `dealerHit`/`dealerStand`.
 */
export function finishRound(state: GameState): FinishRoundResult {
  if (state.phase === 'settled') {
    return { state, results: roundResults(state.players) };
  }

  let finished = state;
  if (finished.phase === 'player_turns') {
    finished = finishPlayerTurns(finished);
  }
  if (finished.phase === 'dealer_turn') {
    finished = dealerStand(finished);
  }
  if (finished.phase !== 'settled') {
    throw new BlackjackEngineError('ERR_BLACKJACK_WRONG_PHASE', 'There is no round to settle');
  }

  return { state: finished, results: roundResults(finished.players) };
}

/** Computes the final outcomes of every hand against the dealer's final hand. */
function settleRound(state: GameState): GameState {
  const dealerTotal = handTotal(state.dealer.cards);
  const dealerBlackjack = isBlackjack(state.dealer.cards);
  const players = state.players.map((player) => ({
    ...player,
    hands: player.hands.map((hand) => {
      const settlement = settleHand(hand, dealerTotal, dealerBlackjack);
      return { ...hand, outcome: settlement.outcome, net: settlement.net };
    }),
  }));

  return {
    ...state,
    phase: 'settled',
    players,
    dealer: { cards: state.dealer.cards, total: dealerTotal },
    currentTurnUserId: null,
    currentTurnHandIndex: null,
  };
}

/**
 * Builds the public view. The deck is never included, and while the round is in progress the
 * dealer's hole card is omitted together with its contribution to `total`. The selected
 * dealer-player is shown with their bank in every phase, and their scoreboard entry is hidden
 * because the playing scoreboard never includes the dealer.
 */
export function toView(state: GameState): GameView {
  const dealerPlayer = toDealerPlayerView(state);
  const scoreboard = visibleScoreboard(state);

  if (state.phase === 'lobby') {
    return {
      roomId: state.roomId,
      round: state.round,
      phase: state.phase,
      players: [],
      dealerPlayer,
      dealer: { cards: [], total: 0, hidden: false },
      dealerCanDraw: false,
      currentTurnUserId: null,
      currentTurnHandIndex: null,
      scoreboard,
      readyUserIds: [...state.readyUserIds],
      handSelections: [...state.handSelections],
      rules: state.rules,
    };
  }

  if (state.phase === 'player_turns') {
    const visibleDealerCards = state.dealer.cards.slice(0, 1);
    return {
      roomId: state.roomId,
      round: state.round,
      phase: state.phase,
      players: [...state.players],
      dealerPlayer,
      dealer: {
        cards: visibleDealerCards,
        total: handTotal(visibleDealerCards),
        hidden: true,
      },
      dealerCanDraw: false,
      currentTurnUserId: state.currentTurnUserId,
      currentTurnHandIndex: state.currentTurnHandIndex,
      scoreboard,
      readyUserIds: [...state.readyUserIds],
      handSelections: [...state.handSelections],
      rules: state.rules,
    };
  }

  return {
    roomId: state.roomId,
    round: state.round,
    phase: state.phase,
    players: [...state.players],
    dealerPlayer,
    dealer: {
      cards: [...state.dealer.cards],
      total: handTotal(state.dealer.cards),
      hidden: false,
    },
    dealerCanDraw: state.phase === 'dealer_turn',
    currentTurnUserId: null,
    currentTurnHandIndex: null,
    scoreboard,
    readyUserIds: [...state.readyUserIds],
    handSelections: [...state.handSelections],
    rules: state.rules,
  };
}

function toDealerPlayerView(state: GameState): DealerPlayerView | null {
  const dealer = state.dealerPlayer;
  if (!dealer) {
    return null;
  }
  return {
    userId: dealer.userId,
    name: dealer.name,
    score: dealerScoreOf(state.dealerScores, dealer.userId),
  };
}

function visibleScoreboard(state: GameState): readonly ScoreboardEntry[] {
  const dealerUserId = state.dealerPlayer?.userId;
  if (dealerUserId === undefined) {
    return [...state.scoreboard];
  }
  return state.scoreboard.filter((entry) => entry.userId !== dealerUserId);
}

function getCard(cards: readonly Card[], index: number): Card {
  const card = cards[index];
  if (!card) {
    throw new Error(`Missing blackjack card at index ${index}`);
  }
  return card;
}

function drawCard(deck: readonly Card[]): DrawnCard {
  const [card, ...rest] = deck;
  if (!card) {
    throw new BlackjackEngineError(
      'ERR_BLACKJACK_DECK_EXHAUSTED',
      'The blackjack deck is exhausted',
    );
  }
  return { card, deck: rest };
}

/** First hand of a freshly dealt player: a two-card 21 is a natural blackjack. */
function dealHand(cards: readonly Card[]): HandState {
  return {
    cards: [...cards],
    total: handTotal(cards),
    bet: BET,
    status: isBlackjack(cards) ? 'blackjack' : 'playing',
    outcome: null,
    net: 0,
  };
}

/**
 * One split hand. Both split aces receive their one card and stand immediately, so they never
 * act again. Other split hands follow the usual total rules; a split 21 is not a blackjack.
 */
function dealSplitHand(cards: readonly Card[], bet: number, aceSplit: boolean): HandState {
  const total = handTotal(cards);
  const status: HandState['status'] = aceSplit
    ? 'stood'
    : total > 21
      ? 'bust'
      : total === 21
        ? 'stood'
        : 'playing';
  return { cards: [...cards], total, bet, status, outcome: null, net: 0 };
}

function replaceHand(
  hands: readonly HandState[],
  index: number,
  updated: HandState,
): readonly HandState[] {
  return hands.map((hand, handIndex) => (handIndex === index ? updated : hand));
}

function withHand(hand: HandState, cards: readonly Card[], bet: number): HandState {
  const total = handTotal(cards);
  const status = total > 21 ? 'bust' : total === 21 ? 'stood' : 'playing';
  return { ...hand, cards, total, bet, status };
}

/**
 * A double always ends the hand: bust on more than 21, otherwise stood, even when the drawn
 * card brings the total below 21.
 */
function withDoubleHand(hand: HandState, cards: readonly Card[], bet: number): HandState {
  const total = handTotal(cards);
  return { ...hand, cards, total, bet, status: total > 21 ? 'bust' : 'stood' };
}

/**
 * Settles one hand against the dealer. Only the `blackjack` status marks a natural blackjack:
 * a 21 collected after a split is paid 1:1 and pushes only a dealer 21 that is not a natural.
 */
function settleHand(hand: HandState, dealerTotal: number, dealerBlackjack: boolean): Settlement {
  if (hand.total > 21) {
    return { outcome: 'lose', net: -hand.bet };
  }
  if (dealerBlackjack) {
    if (hand.status === 'blackjack') {
      return { outcome: 'push', net: 0 };
    }
    return { outcome: 'lose', net: -hand.bet };
  }
  if (hand.status === 'blackjack') {
    return { outcome: 'blackjack', net: (hand.bet * 3) / 2 };
  }
  if (dealerTotal > 21 || hand.total > dealerTotal) {
    return { outcome: 'win', net: hand.bet };
  }
  if (hand.total < dealerTotal) {
    return { outcome: 'lose', net: -hand.bet };
  }
  return { outcome: 'push', net: 0 };
}

function roundResults(players: readonly PlayerState[]): readonly RoundResult[] {
  return players.map((player) => {
    const hands: RoundHandResult[] = [];
    for (const hand of player.hands) {
      if (hand.outcome === null) {
        throw new Error('A settled player has no outcome');
      }
      hands.push({ outcome: hand.outcome, net: hand.net });
    }
    return {
      userId: player.userId,
      net: hands.reduce((sum, hand) => sum + hand.net, 0),
      hands,
    };
  });
}
