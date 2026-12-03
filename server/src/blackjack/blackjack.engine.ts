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
  MAX_ROUND_PLAYERS,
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
  splitAllowed: false,
  insuranceAllowed: false,
  surrenderAllowed: false,
} as const satisfies GameRules;

/** Minimal player data needed to start a round. */
export interface RoundPlayerInput {
  readonly userId: string;
  readonly name: string;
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
}

/** Per-player outcome of a settled round; the service applies these to the scoreboard. */
export interface RoundResult {
  readonly userId: string;
  readonly outcome: HandOutcome;
  readonly net: number;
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

interface SettledPlayer {
  readonly player: PlayerState;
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

  let deck = shuffleDeck(createDeck(), randomInt);
  const hands: Card[][] = roundPlayers.map(() => []);

  for (let pass = 0; pass < 2; pass += 1) {
    for (const hand of hands) {
      const drawn = drawCard(deck);
      deck = drawn.deck;
      hand.push(drawn.card);
    }
  }

  const dealerCards: Card[] = [];
  for (let index = 0; index < 2; index += 1) {
    const drawn = drawCard(deck);
    deck = drawn.deck;
    dealerCards.push(drawn.card);
  }

  const dealtPlayers: PlayerState[] = roundPlayers.map((player, index) => {
    const cards = hands[index] ?? [];
    return {
      userId: player.userId,
      name: player.name,
      cards,
      total: handTotal(cards),
      bet: BET,
      status: isBlackjack(cards) ? 'blackjack' : 'playing',
      outcome: null,
      net: 0,
    };
  });

  const currentTurnUserId = dealtPlayers.find((player) => player.status === 'playing')?.userId;
  const state: GameState = {
    roomId: context.roomId,
    round: context.round,
    phase: 'player_turns',
    deck,
    players: dealtPlayers,
    dealerPlayer,
    dealerScores: [...context.dealerScores],
    dealer: { cards: dealerCards, total: handTotal(dealerCards) },
    currentTurnUserId: currentTurnUserId ?? null,
    scoreboard: [...context.scoreboard],
    readyUserIds: [...context.readyUserIds],
    rules: context.rules,
  };

  // With no active player (everyone has a natural blackjack) the dealer phase starts right away.
  return state.currentTurnUserId === null ? finishPlayerTurns(state) : state;
}

/**
 * Applies one action and returns a new state. The source state and its arrays are never
 * mutated. When the action ends the last player's turn, the dealer plays and the round
 * settles within the same call; callers therefore always receive a valid state.
 */
export function applyAction(state: GameState, userId: string, action: BlackjackAction): GameState {
  if (state.phase !== 'player_turns') {
    throw new BlackjackEngineError('ERR_BLACKJACK_WRONG_PHASE', 'The round is not in progress');
  }

  const currentIndex = state.players.findIndex((player) => player.userId === userId);
  const player = currentIndex === -1 ? undefined : state.players[currentIndex];
  if (!player || state.currentTurnUserId !== userId) {
    throw new BlackjackEngineError('ERR_BLACKJACK_NOT_YOUR_TURN', 'It is not your turn');
  }
  if (player.status !== 'playing') {
    throw new BlackjackEngineError('ERR_BLACKJACK_INVALID_ACTION', 'The player cannot act now');
  }

  let deck = state.deck;
  let updatedPlayer: PlayerState;

  switch (action) {
    case 'hit': {
      const drawn = drawCard(deck);
      deck = drawn.deck;
      updatedPlayer = withHand(player, [...player.cards, drawn.card], player.bet);
      break;
    }
    case 'stand': {
      updatedPlayer = { ...player, status: 'stood' };
      break;
    }
    case 'double': {
      if (player.cards.length !== 2 || isBlackjack(player.cards)) {
        throw new BlackjackEngineError(
          'ERR_BLACKJACK_DOUBLE_NOT_ALLOWED',
          'Double is only allowed on the first two cards of a non-blackjack hand',
        );
      }
      const drawn = drawCard(deck);
      deck = drawn.deck;
      updatedPlayer = withDoubleHand(player, [...player.cards, drawn.card], BET * 2);
      break;
    }
    default: {
      throw new BlackjackEngineError('ERR_BLACKJACK_INVALID_ACTION', 'Unknown player action');
    }
  }

  const players = state.players.map((candidate, index) =>
    index === currentIndex ? updatedPlayer : candidate,
  );
  const nextPlayer =
    updatedPlayer.status === 'playing'
      ? updatedPlayer
      : players.slice(currentIndex + 1).find((candidate) => candidate.status === 'playing');
  const nextState: GameState = {
    ...state,
    deck,
    players,
    currentTurnUserId: nextPlayer?.userId ?? null,
  };

  return nextState.currentTurnUserId === null ? finishPlayerTurns(nextState) : nextState;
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
  if (state.players.some((player) => player.status === 'playing')) {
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

/** Computes the final player outcomes against the dealer's final hand. */
function settleRound(state: GameState): GameState {
  const dealerTotal = handTotal(state.dealer.cards);
  const dealerBlackjack = isBlackjack(state.dealer.cards);
  const settlements: SettledPlayer[] = state.players.map((player) => {
    const settlement = settlePlayer(player, dealerTotal, dealerBlackjack);
    return { player, outcome: settlement.outcome, net: settlement.net };
  });
  const players = settlements.map(({ player, outcome, net }) => ({
    ...player,
    outcome,
    net,
  }));

  return {
    ...state,
    phase: 'settled',
    players,
    dealer: { cards: state.dealer.cards, total: dealerTotal },
    currentTurnUserId: null,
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
      scoreboard,
      readyUserIds: [...state.readyUserIds],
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
      scoreboard,
      readyUserIds: [...state.readyUserIds],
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
    scoreboard,
    readyUserIds: [...state.readyUserIds],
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

function withHand(player: PlayerState, cards: readonly Card[], bet: number): PlayerState {
  const total = handTotal(cards);
  const status = total > 21 ? 'bust' : total === 21 ? 'stood' : 'playing';
  return { ...player, cards, total, bet, status };
}

/**
 * A double always ends the player's turn: bust on more than 21, otherwise stood, even when
 * the drawn card brings the total below 21.
 */
function withDoubleHand(player: PlayerState, cards: readonly Card[], bet: number): PlayerState {
  const total = handTotal(cards);
  return { ...player, cards, total, bet, status: total > 21 ? 'bust' : 'stood' };
}

function settlePlayer(
  player: PlayerState,
  dealerTotal: number,
  dealerBlackjack: boolean,
): Settlement {
  if (player.total > 21) {
    return { outcome: 'lose', net: -player.bet };
  }
  if (dealerBlackjack) {
    if (isBlackjack(player.cards)) {
      return { outcome: 'push', net: 0 };
    }
    return { outcome: 'lose', net: -player.bet };
  }
  if (isBlackjack(player.cards)) {
    return { outcome: 'blackjack', net: (player.bet * 3) / 2 };
  }
  if (dealerTotal > 21 || player.total > dealerTotal) {
    return { outcome: 'win', net: player.bet };
  }
  if (player.total < dealerTotal) {
    return { outcome: 'lose', net: -player.bet };
  }
  return { outcome: 'push', net: 0 };
}

function roundResults(players: readonly PlayerState[]): readonly RoundResult[] {
  return players.map((player) => {
    if (player.outcome === null) {
      throw new Error('A settled player has no outcome');
    }
    return { userId: player.userId, outcome: player.outcome, net: player.net };
  });
}
