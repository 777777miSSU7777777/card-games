import type { HandOutcome, HandState, Phase, PlayerStatus, Rank, Suit } from '../api/blackjack-api';
import type { MessageKey } from '../i18n/i18n';
import type { BlackjackConnectionStatus } from './blackjack-socket';

/** Localized labels of the socket lifecycle shown above the table. */
export const CONNECTION_LABEL_KEYS: Record<BlackjackConnectionStatus, MessageKey> = {
  idle: 'blackjack.connection.idle',
  connecting: 'blackjack.connection.connecting',
  open: 'blackjack.connection.open',
  reconnecting: 'blackjack.connection.reconnecting',
  closed: 'blackjack.connection.closed',
};

/** Localized names of the round phases. */
export const PHASE_LABEL_KEYS: Record<Phase, MessageKey> = {
  lobby: 'blackjack.phase.lobby',
  player_turns: 'blackjack.phase.playerTurns',
  dealer_turn: 'blackjack.phase.dealerTurn',
  settled: 'blackjack.phase.settled',
};

/** Localized hand statuses. */
export const PLAYER_STATUS_LABEL_KEYS: Record<PlayerStatus, MessageKey> = {
  playing: 'blackjack.status.playing',
  stood: 'blackjack.status.stood',
  bust: 'blackjack.status.bust',
  blackjack: 'blackjack.status.blackjack',
};

/** Localized settlement outcomes. */
export const OUTCOME_LABEL_KEYS: Record<HandOutcome, MessageKey> = {
  win: 'blackjack.outcome.win',
  lose: 'blackjack.outcome.lose',
  push: 'blackjack.outcome.push',
  blackjack: 'blackjack.outcome.blackjack',
};

/** Card suit glyphs shown on the table. */
export const SUIT_SYMBOLS: Record<Suit, string> = {
  clubs: '♣',
  diamonds: '♦',
  hearts: '♥',
  spades: '♠',
};

/** Suits rendered in red. */
export const RED_SUITS: ReadonlySet<Suit> = new Set<Suit>(['diamonds', 'hearts']);

/** Card value used to decide whether two cards may be split (equal value, not only rank). */
export function cardRankValue(rank: Rank): number {
  if (rank === 'J' || rank === 'Q' || rank === 'K') {
    return 10;
  }
  if (rank === 'A') {
    return 11;
  }
  return Number(rank);
}

/** Per-player hand limit of a table with `playerCount` players, capped at the server ceiling. */
export function maxHandsPerPlayer(
  rules: { readonly maxHandsPerPlayer: number; readonly maxHandsPerTable: number },
  playerCount: number,
): number {
  if (playerCount <= 0) {
    return 0;
  }
  return Math.min(rules.maxHandsPerPlayer, Math.floor(rules.maxHandsPerTable / playerCount));
}

/** Total number of hands on the table, including settled, bust and split hands. */
export function tableHandCount(players: readonly { readonly hands: readonly unknown[] }[]): number {
  return players.reduce((total, player) => total + player.hands.length, 0);
}

/** Split requires two cards of equal value; the first two cards are compared. */
export function canSplitCards(hand: HandState): boolean {
  if (hand.cards.length !== 2) {
    return false;
  }
  const first = hand.cards[0];
  const second = hand.cards[1];
  return (
    first !== undefined &&
    second !== undefined &&
    cardRankValue(first.rank) === cardRankValue(second.rank)
  );
}

/** Formats a score delta with an explicit plus sign for positive values. */
export function formatSigned(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}
