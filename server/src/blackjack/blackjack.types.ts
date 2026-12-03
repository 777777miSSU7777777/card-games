/**
 * Domain contract for the blackjack MVP.
 *
 * This module contains types and constants only. The engine, the Redis store, the HTTP
 * controller and the WebSocket gateway import it so that the wire format and the persisted
 * state stay in sync. See `docs/blackjack.md` for the rules and the full protocol.
 */

/** Suits of a standard 52-card deck. */
export const SUITS = ['clubs', 'diamonds', 'hearts', 'spades'] as const;

export type Suit = (typeof SUITS)[number];

/** Ranks of a standard 52-card deck, two through ace. */
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'] as const;

export type Rank = (typeof RANKS)[number];

/** A single card. Face cards are worth 10 and an ace is worth 11 or 1. */
export interface Card {
  readonly suit: Suit;
  readonly rank: Rank;
}

/** Fixed bet of every player at the start of a round. */
export const BET = 10;

/** The dealer draws while the hand total is below this value and stands on it. */
export const DEALER_STANDS_ON = 17;

/**
 * A table seats at most six playing participants. The selected dealer-player does not play and
 * is not counted, so a room may hold one dealer plus up to six players. A larger table is
 * rejected before any card is dealt.
 */
export const MAX_ROUND_PLAYERS = 6;

/**
 * Absolute ceiling of hands on one table, across all playing participants. Splitting a hand
 * consumes one free slot; the dealer hand is not counted. The per-player ceiling is lower and
 * depends on the number of players in the round (see `maxHandsForPlayerCount`).
 */
export const MAX_TABLE_HANDS = 12;

/** Absolute per-player ceiling; a smaller table may allow fewer hands per player. */
export const MAX_HANDS_PER_PLAYER = 6;

/** Redis TTL of the persisted game state, refreshed on every write. */
export const GAME_STATE_TTL_SECONDS = 86400;

/** Prefix of the Redis key that stores the full `GameState` of a room. */
export const GAME_STATE_KEY_PREFIX = 'cg:blackjack:game:';

/** WebSocket endpoint. The path is absolute and independent of the HTTP global prefix. */
export const BLACKJACK_WS_PATH = '/api/v1/blackjack/ws';

/** How long a new WebSocket connection may wait for its `auth` frame. */
export const AUTH_TIMEOUT_MS = 10000;

/** Close code used when authentication fails or times out. */
export const AUTH_FAILED_CLOSE_CODE = 4401;

/** Round lifecycle of a room's game. */
export type Phase = 'lobby' | 'player_turns' | 'dealer_turn' | 'settled';

/** Public status of a player's hand. */
export type PlayerStatus = 'playing' | 'stood' | 'bust' | 'blackjack';

/** Settlement outcome; `blackjack` means a natural blackjack win paid 3:2. */
export type HandOutcome = 'win' | 'lose' | 'push' | 'blackjack';

/** Public state of one hand. A player has one hand after the deal and more after splits. */
export interface HandState {
  readonly cards: readonly Card[];
  readonly total: number;
  /** Current stake of this hand: `BET` after the deal/split and `BET * 2` after a double. */
  readonly bet: number;
  readonly status: PlayerStatus;
  /** `null` until the round is settled. */
  readonly outcome: HandOutcome | null;
  /** Score delta of this hand, `0` until the round is settled. */
  readonly net: number;
}

/**
 * Player state broadcast to every client. A player owns one or more hands; the hands of all
 * players are public and stay in play order (split hands are inserted right after their
 * source hand).
 */
export interface PlayerState {
  readonly userId: string;
  readonly name: string;
  readonly hands: readonly HandState[];
}

/**
 * Dealer state broadcast to clients. While `hidden` is true the hole card is absent from
 * `cards` and `total` covers the visible cards only.
 */
export interface DealerState {
  readonly cards: readonly Card[];
  readonly total: number;
  readonly hidden: boolean;
}

/**
 * Number of hands a room member wants to play in the next round. `0` means the member skips
 * the round: they are not dealt cards, do not need to be ready and do not block the start.
 * The value is kept between rounds like readiness; the server clamps it to the per-player
 * limit of the current table size when it is set and again when a round starts.
 */
export interface HandSelection {
  readonly userId: string;
  readonly hands: number;
}

/** Cumulative score of a user. No balance or money is kept anywhere. */
export interface ScoreboardEntry {
  readonly userId: string;
  readonly name: string;
  readonly score: number;
}

/**
 * Room member selected by the room owner to deal the next rounds. The selected user does not
 * bet; the server plays the dealer hand to `DEALER_STANDS_ON`, and a soft 17 pauses in
 * `dealer_turn` so that the user can draw one optional card or stand. Only a room member can be
 * selected; the selection becomes invalid as soon as the user leaves or is kicked from the room.
 */
export interface DealerPlayer {
  readonly userId: string;
  readonly name: string;
}

/**
 * Dealer bank of one user, keyed by user id. It starts at 0 when the user is selected as a
 * dealer for the first time, is kept per dealer across rounds and dealer changes, and grows by
 * `-sum(player.net)` of every settled round dealt by that user. It is not a scoreboard entry:
 * the playing scoreboard never includes the current dealer.
 */
export interface DealerScoreEntry {
  readonly userId: string;
  readonly score: number;
}

/** Public view of the selected dealer-player together with that user's dealer bank. */
export interface DealerPlayerView {
  readonly userId: string;
  readonly name: string;
  /** Cumulative dealer bank; `0` for a user who has never dealt a settled round. */
  readonly score: number;
}

/** Static MVP rules; clients render them and the server enforces them. */
export interface GameRules {
  readonly bet: number;
  readonly doubleBet: number;
  readonly dealerStandsOn: number;
  readonly blackjackPayout: {
    readonly numerator: number;
    readonly denominator: number;
  };
  readonly splitAllowed: true;
  readonly insuranceAllowed: false;
  readonly surrenderAllowed: false;
  /** Hard table limits; the per-player hand limit is derived from the round size. */
  readonly maxPlayers: number;
  readonly maxHandsPerTable: number;
  readonly maxHandsPerPlayer: number;
}

/** Public snapshot of the game; identical for every subscriber of a room. */
export interface GameView {
  readonly roomId: string;
  /** `0` in a fresh lobby and incremented when a round starts. */
  readonly round: number;
  readonly phase: Phase;
  /** Only non-dealer players of the current round, in turn order; empty in `lobby`. */
  readonly players: readonly PlayerState[];
  /**
   * Selected dealer-player and that user's dealer bank, or `null` when no dealer is selected.
   * The field is always present in the wire view; the dealer is not listed in `players` or
   * `scoreboard`.
   */
  readonly dealerPlayer: DealerPlayerView | null;
  /** Server-driven dealer hand of the selected dealer-player. */
  readonly dealer: DealerState;
  /**
   * True only in `dealer_turn`: the dealer-player may draw one optional card or stand.
   * The phase itself is entered only for a soft 17 and only after the dealer's mandatory
   * draws have finished.
   */
  readonly dealerCanDraw: boolean;
  /** User whose turn it is, or `null` in `lobby`, `dealer_turn` and `settled`. */
  readonly currentTurnUserId: string | null;
  /** Index of the active hand inside `currentTurnUserId`'s `hands`; `null` outside turns. */
  readonly currentTurnHandIndex: number | null;
  /** Scores of playing users only; the current dealer is filtered out of the view. */
  readonly scoreboard: readonly ScoreboardEntry[];
  /**
   * Room members who marked themselves ready for the next round, in room member order.
   * The selected dealer is not required to be ready: only connected non-dealers are checked
   * when `start_round` is sent.
   */
  readonly readyUserIds: readonly string[];
  /** Requested hands per room member for the next round; missing members play one hand. */
  readonly handSelections: readonly HandSelection[];
  readonly rules: GameRules;
}

/** Server-only dealer hand, including the hole card. The hole card is hidden in `player_turns`. */
export interface DealerHand {
  readonly cards: readonly Card[];
  readonly total: number;
}

/**
 * Full authoritative state persisted in Redis under `GAME_STATE_KEY_PREFIX + roomId`.
 * It is never sent to clients as is: the view builder must mask the deck and the hole card.
 */
export interface GameState {
  readonly roomId: string;
  readonly round: number;
  readonly phase: Phase;
  /** Remaining deck; `deck[0]` is the next card and the deck is never exposed to clients. */
  readonly deck: readonly Card[];
  /** Only non-dealer players of the current round; the selected dealer is never here. */
  readonly players: readonly PlayerState[];
  /**
   * Selected dealer-player, or `null` when the owner has not chosen one. The selection may
   * reference a user who has already left the room: such a selection is kept but makes
   * `start_round` fail with `ERR_BLACKJACK_DEALER_REQUIRED` until another dealer is chosen.
   */
  readonly dealerPlayer: DealerPlayer | null;
  /** Per-user dealer banks; `[]` when no dealer has ever been selected for the room. */
  readonly dealerScores: readonly DealerScoreEntry[];
  /** Server-only hand of the selected dealer-player, including the hole card. */
  readonly dealer: DealerHand;
  readonly currentTurnUserId: string | null;
  /** Index of the active hand of `currentTurnUserId`; always set in `player_turns`. */
  readonly currentTurnHandIndex: number | null;
  readonly scoreboard: readonly ScoreboardEntry[];
  /**
   * Room members who marked themselves ready for the next round. Readiness is kept across
   * rounds and dealer changes; `start_round` requires every connected non-dealer to be here.
   */
  readonly readyUserIds: readonly string[];
  /** Requested hands per room member for the next round; missing members play one hand. */
  readonly handSelections: readonly HandSelection[];
  readonly rules: GameRules;
}

/** Player actions accepted during `player_turns`. */
export type BlackjackAction = 'hit' | 'stand' | 'double' | 'split';

/** Empty payload of client frames that carry no data. */
export type EmptyPayload = Record<string, never>;

/** First client frame. `token` is the raw bearer token and never appears in a URL. */
export interface AuthClientEvent {
  readonly event: 'auth';
  readonly data: {
    readonly token: string;
    readonly roomId: string;
  };
}

/** Starts a round in `lobby` or `settled`; accepted only from the selected dealer. */
export interface StartRoundClientEvent {
  readonly event: 'start_round';
  readonly data: EmptyPayload;
}

/**
 * Marks the caller ready or not ready for the next round. Accepted in `lobby` and `settled`
 * from any room member; the flag is kept until the user changes it or leaves the room.
 */
export interface SetReadyClientEvent {
  readonly event: 'set_ready';
  readonly data: {
    readonly ready: boolean;
  };
}

/**
 * Sets how many hands the caller wants to play in the next round. Accepted in `lobby` and
 * `settled` from any non-dealer room member; `0` skips the round. The server clamps the value
 * to the per-player limit of the current table size and may clamp it again at start if the
 * table composition changed.
 */
export interface SetHandsClientEvent {
  readonly event: 'set_hands';
  readonly data: {
    readonly hands: number;
  };
}

/**
 * Selects a room member as the dealer-player. Accepted from the room owner in `lobby` and
 * `settled`; changing the dealer in `settled` drops the finished round's view back to `lobby`.
 */
export interface SetDealerClientEvent {
  readonly event: 'set_dealer';
  readonly data: {
    /** User id of a room member; the target may be offline. */
    readonly userId: string;
  };
}

/** A player action; the payload is always empty. */
export interface ActionClientEvent {
  readonly event: BlackjackAction;
  readonly data: EmptyPayload;
}

/**
 * Dealer-player decision in `dealer_turn`. The dealer may draw exactly one optional card or
 * stand; drawing always ends the dealer's turn. The payload is empty.
 */
export interface DealerActionClientEvent {
  readonly event: 'dealer_hit' | 'dealer_stand';
  readonly data: EmptyPayload;
}

/** Client-to-server frame: one JSON object per WebSocket text frame. */
export type ClientEvent =
  | AuthClientEvent
  | SetDealerClientEvent
  | StartRoundClientEvent
  | SetReadyClientEvent
  | SetHandsClientEvent
  | ActionClientEvent
  | DealerActionClientEvent;

/** Successful authentication; followed immediately by a `state` frame. */
export interface AuthOkServerEvent {
  readonly type: 'auth_ok';
  readonly data: {
    readonly userId: string;
  };
}

/** Current public state, broadcast after authentication and every state change. */
export interface StateServerEvent {
  readonly type: 'state';
  readonly data: GameView;
}

/** Recoverable error; the client localizes `code` and does not show `message` verbatim. */
export interface ErrorServerEvent {
  readonly type: 'error';
  readonly data: {
    readonly code: ErrorCode;
    readonly message: string;
  };
}

/** Server-to-client frame: one JSON object per WebSocket text frame. */
export type ServerEvent = AuthOkServerEvent | StateServerEvent | ErrorServerEvent;

/** Wire error codes; `message` is a short technical English description. */
export type ErrorCode =
  | 'ERR_BLACKJACK_NOT_BLACKJACK'
  | 'ERR_BLACKJACK_WRONG_PHASE'
  | 'ERR_BLACKJACK_NOT_YOUR_TURN'
  | 'ERR_BLACKJACK_INVALID_ACTION'
  | 'ERR_BLACKJACK_DOUBLE_NOT_ALLOWED'
  | 'ERR_BLACKJACK_SPLIT_NOT_ALLOWED'
  | 'ERR_BLACKJACK_HAND_LIMIT_REACHED'
  | 'ERR_BLACKJACK_DEALER_REQUIRED'
  | 'ERR_BLACKJACK_DEALER_FORBIDDEN'
  | 'ERR_BLACKJACK_INVALID_DEALER'
  | 'ERR_BLACKJACK_NOT_DEALER'
  | 'ERR_BLACKJACK_PLAYERS_NOT_READY'
  | 'ERR_BLACKJACK_NO_PLAYERS'
  | 'ERR_BLACKJACK_TABLE_FULL'
  | 'ERR_BLACKJACK_DECK_EXHAUSTED'
  | 'ERR_BLACKJACK_UNKNOWN_EVENT'
  | 'ERR_UNAUTHORIZED'
  | 'ERR_ROOM_NOT_FOUND';

/** Response of `GET /api/v1/rooms/:id/blackjack`. */
export interface BlackjackResult {
  readonly game: GameView;
}
