import { Inject, Injectable, type LoggerService } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { LOGGER } from '../infra/logger/pino-logger.service.js';
import { REDIS } from '../infra/redis/redis.module.js';
import { handTotal, isBlackjack } from './blackjack.engine.js';
import { errorMessageOf } from './blackjack.errors.js';
import {
  type Card,
  type DealerHand,
  type DealerPlayer,
  type DealerScoreEntry,
  GAME_STATE_KEY_PREFIX,
  GAME_STATE_TTL_SECONDS,
  type GameRules,
  type GameState,
  type HandOutcome,
  type Phase,
  type PlayerStatus,
  RANKS,
  type ScoreboardEntry,
  SUITS,
} from './blackjack.types.js';

/** Injection token for the narrow game-state port used by the service. */
export const GAME_STORE = Symbol('GAME_STORE');

/** Storage port for the authoritative game state. Implementations must not expose it to clients. */
export interface GameStore {
  /** Returns the state of the room or `null` when nothing has been stored yet. */
  load(roomId: string): Promise<GameState | null>;
  /** Persists the full state and refreshes its TTL. */
  save(state: GameState): Promise<void>;
}

/** Redis-backed store; the value is the full `GameState` as JSON and includes the deck. */
@Injectable()
export class RedisGameStore implements GameStore {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(LOGGER) private readonly logger: LoggerService,
  ) {}

  async load(roomId: string): Promise<GameState | null> {
    const raw = await this.redis.get(gameStateKey(roomId));
    if (raw === null) {
      return null;
    }

    try {
      const parsed: unknown = normalizeLegacyState(JSON.parse(raw));
      if (!isGameState(parsed) || parsed.roomId !== roomId) {
        this.logger.warn('Ignoring malformed blackjack game state', 'RedisGameStore');
        return null;
      }
      return parsed;
    } catch (error) {
      // A corrupt value must not break the room: treat it as missing and let the next
      // write replace it. The error is logged without any token material.
      this.logger.warn(errorMessageOf(error), 'RedisGameStore');
      return null;
    }
  }

  async save(state: GameState): Promise<void> {
    await this.redis.set(
      gameStateKey(state.roomId),
      JSON.stringify(state),
      'EX',
      GAME_STATE_TTL_SECONDS,
    );
  }
}

/** Returns the Redis key that holds the game state of a room. */
export function gameStateKey(roomId: string): string {
  return `${GAME_STATE_KEY_PREFIX}${roomId}`;
}

/**
 * Snapshots written before the player-dealer feature have no `dealerPlayer`/`dealerScores`,
 * and snapshots written before readiness was added have no `readyUserIds`. Such a snapshot
 * stays readable: it is normalized to "no dealer selected", an empty bank list and an empty
 * readiness list, and the next write persists the fields. Anything else invalid stays rejected.
 */
function normalizeLegacyState(value: unknown): unknown {
  if (!isRecord(value)) {
    return value;
  }
  const normalized: Record<string, unknown> = { ...value };
  if (!('dealerPlayer' in normalized)) {
    normalized.dealerPlayer = null;
  }
  if (!('dealerScores' in normalized)) {
    normalized.dealerScores = [];
  }
  if (!('readyUserIds' in normalized)) {
    normalized.readyUserIds = [];
  }
  return normalized;
}

const PHASES: readonly Phase[] = ['lobby', 'player_turns', 'dealer_turn', 'settled'];
const PLAYER_STATUSES: readonly PlayerStatus[] = ['playing', 'stood', 'bust', 'blackjack'];
const OUTCOMES: readonly HandOutcome[] = ['win', 'lose', 'push', 'blackjack'];

/**
 * Validates the complete persisted shape, including every nested card, player, dealer,
 * scoreboard entry and rule. A partially corrupted value must never reach `toView`.
 */
function isGameState(value: unknown): value is GameState {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.roomId === 'string' &&
    isInteger(value.round) &&
    value.round >= 0 &&
    isPhase(value.phase) &&
    isCardArray(value.deck) &&
    Array.isArray(value.players) &&
    value.players.every(isPlayerState) &&
    isDealerPlayer(value.dealerPlayer) &&
    Array.isArray(value.dealerScores) &&
    value.dealerScores.every(isDealerScoreEntry) &&
    isDealerHand(value.dealer) &&
    (value.currentTurnUserId === null || typeof value.currentTurnUserId === 'string') &&
    Array.isArray(value.scoreboard) &&
    value.scoreboard.every(isScoreboardEntry) &&
    isStringArray(value.readyUserIds) &&
    isGameRules(value.rules)
  );
}

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isPhase(value: unknown): value is Phase {
  return typeof value === 'string' && PHASES.includes(value as Phase);
}

function isCardArray(value: unknown): value is readonly Card[] {
  return Array.isArray(value) && value.every(isCard);
}

function isCard(value: unknown): value is Card {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.suit === 'string' &&
    SUITS.includes(value.suit as (typeof SUITS)[number]) &&
    typeof value.rank === 'string' &&
    RANKS.includes(value.rank as (typeof RANKS)[number])
  );
}

function isPlayerState(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }
  if (
    typeof value.userId !== 'string' ||
    typeof value.name !== 'string' ||
    !isCardArray(value.cards) ||
    !isInteger(value.total) ||
    value.total !== handTotal(value.cards) ||
    !isInteger(value.bet) ||
    value.bet <= 0 ||
    typeof value.status !== 'string' ||
    !PLAYER_STATUSES.includes(value.status as PlayerStatus) ||
    !(value.outcome === null || isOutcome(value.outcome)) ||
    !isInteger(value.net)
  ) {
    return false;
  }

  const cards = value.cards;
  const total = value.total;
  switch (value.status as PlayerStatus) {
    case 'blackjack':
      return isBlackjack(cards);
    case 'bust':
      return total > 21;
    case 'playing':
      return total < 21;
    case 'stood':
      return total <= 21;
  }
}

function isOutcome(value: unknown): value is HandOutcome {
  return typeof value === 'string' && OUTCOMES.includes(value as HandOutcome);
}

function isDealerPlayer(value: unknown): value is DealerPlayer | null {
  if (value === null) {
    return true;
  }
  return isRecord(value) && typeof value.userId === 'string' && typeof value.name === 'string';
}

function isDealerScoreEntry(value: unknown): value is DealerScoreEntry {
  return isRecord(value) && typeof value.userId === 'string' && isInteger(value.score);
}

function isDealerHand(value: unknown): value is DealerHand {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isCardArray(value.cards) && isInteger(value.total) && value.total === handTotal(value.cards)
  );
}

function isScoreboardEntry(value: unknown): value is ScoreboardEntry {
  return (
    isRecord(value) &&
    typeof value.userId === 'string' &&
    typeof value.name === 'string' &&
    isInteger(value.score)
  );
}

function isGameRules(value: unknown): value is GameRules {
  if (!isRecord(value) || !isRecord(value.blackjackPayout)) {
    return false;
  }
  return (
    isInteger(value.bet) &&
    value.bet > 0 &&
    isInteger(value.doubleBet) &&
    value.doubleBet > 0 &&
    isInteger(value.dealerStandsOn) &&
    value.dealerStandsOn > 0 &&
    isInteger(value.blackjackPayout.numerator) &&
    value.blackjackPayout.numerator > 0 &&
    isInteger(value.blackjackPayout.denominator) &&
    value.blackjackPayout.denominator > 0 &&
    value.splitAllowed === false &&
    value.insuranceAllowed === false &&
    value.surrenderAllowed === false
  );
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
