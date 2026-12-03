/**
 * Wire contract of the blackjack MVP.
 *
 * The shapes mirror `docs/blackjack.md` and `server/src/blackjack/blackjack.types.ts`.
 * They are duplicated instead of imported because `web` does not depend on `server` source.
 * Only the public `GameView` is represented: the deck, the dealer hole card and tokens never
 * reach the client.
 */

/** WebSocket endpoint, relative to the API base URL configured by `VITE_API_URL`. */
export const BLACKJACK_WS_SUFFIX = '/blackjack/ws';

/** Same-origin API base used when `VITE_API_URL` is absent, matching `api/client.ts`. */
const DEFAULT_API_BASE_URL = '/api/v1';

/** Suits of a standard 52-card deck. */
export type Suit = 'clubs' | 'diamonds' | 'hearts' | 'spades';

/** Ranks of a standard 52-card deck, two through ace. */
export type Rank = '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K' | 'A';

/** A single public card. */
export interface Card {
  readonly suit: Suit;
  readonly rank: Rank;
}

/** Round lifecycle of a room's game. */
export type Phase = 'lobby' | 'player_turns' | 'dealer_turn' | 'settled';

/** Public status of a player's hand. */
export type PlayerStatus = 'playing' | 'stood' | 'bust' | 'blackjack';

/** Settlement outcome; `blackjack` means a natural blackjack win paid 3:2. */
export type HandOutcome = 'win' | 'lose' | 'push' | 'blackjack';

/** Public state of one hand. A player has one hand after the deal and more after splits. */
export interface HandState {
  readonly cards: Card[];
  readonly total: number;
  /** Current stake of this hand: the base bet or its double. */
  readonly bet: number;
  readonly status: PlayerStatus;
  /** `null` until the round is settled. */
  readonly outcome: HandOutcome | null;
  /** Score delta of this hand, `0` until the round is settled. */
  readonly net: number;
}

/**
 * Number of hands a room member wants to play in the next round. `0` means the member skips
 * the round. The server clamps the value to the per-player limit of the current table.
 */
export interface HandSelection {
  readonly userId: string;
  readonly hands: number;
}

/** Public state of a player in the current round; a player owns one or more hands. */
export interface PlayerState {
  readonly userId: string;
  readonly name: string;
  readonly hands: HandState[];
}

/**
 * Dealer state shown to clients. While `hidden` is true the hole card is absent from `cards`
 * and `total` covers only the visible cards.
 */
export interface DealerState {
  cards: Card[];
  readonly total: number;
  readonly hidden: boolean;
}

/** Cumulative score of a user; no balance or money is kept anywhere. */
export interface ScoreboardEntry {
  readonly userId: string;
  readonly name: string;
  readonly score: number;
}

/**
 * Selected dealer-player together with that user's dealer bank. The selected user does not
 * bet or act: the server plays the dealer hand even while that user is offline.
 */
export interface DealerPlayerView {
  readonly userId: string;
  readonly name: string;
  /** Cumulative dealer bank; `0` for a user who has never dealt a settled round. */
  readonly score: number;
}

/** Static MVP rules; the server enforces them and clients render them. */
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
  /** Hard table limits; the per-player hand limit depends on the number of players. */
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
  /** Playing participants only, in turn order; the selected dealer-player is never here. */
  players: PlayerState[];
  /** Selected dealer-player and that user's bank; `null` when no dealer is selected. */
  readonly dealerPlayer: DealerPlayerView | null;
  readonly dealer: DealerState;
  /** True only in `dealer_turn`: the dealer-player may draw one optional card or stand. */
  readonly dealerCanDraw: boolean;
  /** User whose turn it is, or `null` in `lobby`, `dealer_turn` and `settled`. */
  readonly currentTurnUserId: string | null;
  /** Index of the active hand inside `currentTurnUserId`'s hands; `null` outside turns. */
  readonly currentTurnHandIndex: number | null;
  scoreboard: ScoreboardEntry[];
  /** Room members who marked themselves ready for the next round, in room member order. */
  readyUserIds: string[];
  /** Requested hands per member for the next round; missing members play one hand. */
  readonly handSelections: HandSelection[];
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

/**
 * Selects a room member as the dealer-player. Accepted from the room owner in `lobby` and
 * `settled`; changing the dealer in `settled` drops the finished round back to `lobby`.
 */
export interface SetDealerClientEvent {
  readonly event: 'set_dealer';
  readonly data: {
    /** User id of a room member; the target may be offline. */
    readonly userId: string;
  };
}

/** Starts a round in `lobby` or `settled`; the server accepts it only from the selected dealer. */
export interface StartRoundClientEvent {
  readonly event: 'start_round';
  readonly data: EmptyPayload;
}

/** Marks the caller ready or not ready for the next round. */
export interface SetReadyClientEvent {
  readonly event: 'set_ready';
  readonly data: {
    readonly ready: boolean;
  };
}

/** Sets how many hands the caller wants to play in the next round; `0` skips the round. */
export interface SetHandsClientEvent {
  readonly event: 'set_hands';
  readonly data: {
    readonly hands: number;
  };
}

/** A player action; the payload is always empty. */
export interface ActionClientEvent {
  readonly event: BlackjackAction;
  readonly data: EmptyPayload;
}

/** Dealer-player decision in `dealer_turn`; the payload is always empty. */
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

/** Recoverable error; the UI localizes `code` and never shows `message` verbatim. */
export interface ErrorServerEvent {
  readonly type: 'error';
  readonly data: {
    readonly code: ErrorCode;
    readonly message: string;
  };
}

/** Server-to-client frame: one JSON object per WebSocket text frame. */
export type ServerEvent = AuthOkServerEvent | StateServerEvent | ErrorServerEvent;

/** All wire error codes of the blackjack protocol. */
export const BLACKJACK_ERROR_CODES = [
  'ERR_BLACKJACK_NOT_BLACKJACK',
  'ERR_BLACKJACK_WRONG_PHASE',
  'ERR_BLACKJACK_NOT_YOUR_TURN',
  'ERR_BLACKJACK_INVALID_ACTION',
  'ERR_BLACKJACK_DOUBLE_NOT_ALLOWED',
  'ERR_BLACKJACK_SPLIT_NOT_ALLOWED',
  'ERR_BLACKJACK_HAND_LIMIT_REACHED',
  'ERR_BLACKJACK_DEALER_REQUIRED',
  'ERR_BLACKJACK_DEALER_FORBIDDEN',
  'ERR_BLACKJACK_INVALID_DEALER',
  'ERR_BLACKJACK_NOT_DEALER',
  'ERR_BLACKJACK_PLAYERS_NOT_READY',
  'ERR_BLACKJACK_NO_PLAYERS',
  'ERR_BLACKJACK_TABLE_FULL',
  'ERR_BLACKJACK_DECK_EXHAUSTED',
  'ERR_BLACKJACK_UNKNOWN_EVENT',
  'ERR_UNAUTHORIZED',
  'ERR_ROOM_NOT_FOUND',
] as const;

/** Wire error codes; `message` is a short technical English description. */
export type ErrorCode = (typeof BLACKJACK_ERROR_CODES)[number];

const ERROR_CODE_SET: ReadonlySet<string> = new Set(BLACKJACK_ERROR_CODES);

/** Returns true for a known blackjack wire error code. */
export function isErrorCode(value: string): value is ErrorCode {
  return ERROR_CODE_SET.has(value);
}

/**
 * Builds the WebSocket URL of the blackjack endpoint.
 *
 * `VITE_API_URL` is treated as the API base and converted from HTTP to WS. A relative base
 * (the default `/api/v1`) resolves against the current origin, so the Vite `/api` proxy with
 * `ws: true` handles the connection in dev and preview.
 */
export function buildBlackjackWebSocketUrl(): string {
  const configuredBaseUrl = import.meta.env.VITE_API_URL;
  const baseUrl =
    typeof configuredBaseUrl === 'string' && configuredBaseUrl.trim().length > 0
      ? configuredBaseUrl.trim().replace(/\/+$/, '')
      : DEFAULT_API_BASE_URL;
  const url = new URL(`${baseUrl}${BLACKJACK_WS_SUFFIX}`, window.location.href);

  if (url.protocol === 'https:') {
    url.protocol = 'wss:';
  } else if (url.protocol === 'http:') {
    url.protocol = 'ws:';
  }

  return url.toString();
}

/**
 * Parses one server text frame.
 *
 * Invalid JSON and frames with an unknown or malformed payload return `null`: an unexpected
 * frame must never crash the socket or replace a valid game state. The payload of a `state`
 * frame is validated only at the top level; the server remains the authority for its contents.
 */
export function parseServerEvent(payload: string): ServerEvent | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return null;
  }

  if (!isRecord(parsed)) {
    return null;
  }

  switch (parsed.type) {
    case 'auth_ok': {
      const data = parsed.data;
      if (!isRecord(data) || typeof data.userId !== 'string') {
        return null;
      }

      return { type: 'auth_ok', data: { userId: data.userId } };
    }
    case 'state': {
      if (!isGameView(parsed.data)) {
        return null;
      }

      return { type: 'state', data: parsed.data };
    }
    case 'error': {
      const data = parsed.data;
      if (
        !isRecord(data) ||
        typeof data.code !== 'string' ||
        typeof data.message !== 'string' ||
        !isErrorCode(data.code)
      ) {
        return null;
      }

      return { type: 'error', data: { code: data.code, message: data.message } };
    }
    default:
      return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPhase(value: unknown): value is Phase {
  return (
    value === 'lobby' || value === 'player_turns' || value === 'dealer_turn' || value === 'settled'
  );
}

function isDealerState(value: unknown): value is DealerState {
  return (
    isRecord(value) &&
    Array.isArray(value.cards) &&
    typeof value.total === 'number' &&
    typeof value.hidden === 'boolean'
  );
}

function isDealerPlayerView(value: unknown): value is DealerPlayerView {
  return (
    isRecord(value) &&
    typeof value.userId === 'string' &&
    typeof value.name === 'string' &&
    typeof value.score === 'number'
  );
}

function isPlayerStatus(value: unknown): value is PlayerStatus {
  return value === 'playing' || value === 'stood' || value === 'bust' || value === 'blackjack';
}

function isHandOutcome(value: unknown): value is HandOutcome {
  return value === 'win' || value === 'lose' || value === 'push' || value === 'blackjack';
}

function isHandState(value: unknown): value is HandState {
  return (
    isRecord(value) &&
    Array.isArray(value.cards) &&
    typeof value.total === 'number' &&
    typeof value.bet === 'number' &&
    isPlayerStatus(value.status) &&
    (value.outcome === null || isHandOutcome(value.outcome)) &&
    typeof value.net === 'number'
  );
}

function isPlayerState(value: unknown): value is PlayerState {
  return (
    isRecord(value) &&
    typeof value.userId === 'string' &&
    typeof value.name === 'string' &&
    Array.isArray(value.hands) &&
    value.hands.length > 0 &&
    value.hands.every(isHandState)
  );
}

function isHandSelection(value: unknown): value is HandSelection {
  return (
    isRecord(value) &&
    typeof value.userId === 'string' &&
    typeof value.hands === 'number' &&
    Number.isInteger(value.hands) &&
    value.hands >= 0
  );
}

function isGameView(value: unknown): value is GameView {
  return (
    isRecord(value) &&
    typeof value.roomId === 'string' &&
    typeof value.round === 'number' &&
    isPhase(value.phase) &&
    Array.isArray(value.players) &&
    value.players.every(isPlayerState) &&
    (value.dealerPlayer === null || isDealerPlayerView(value.dealerPlayer)) &&
    isDealerState(value.dealer) &&
    typeof value.dealerCanDraw === 'boolean' &&
    (value.currentTurnUserId === null || typeof value.currentTurnUserId === 'string') &&
    (value.currentTurnHandIndex === null || typeof value.currentTurnHandIndex === 'number') &&
    Array.isArray(value.scoreboard) &&
    Array.isArray(value.readyUserIds) &&
    value.readyUserIds.every((userId) => typeof userId === 'string') &&
    Array.isArray(value.handSelections) &&
    value.handSelections.every(isHandSelection) &&
    isRecord(value.rules)
  );
}
