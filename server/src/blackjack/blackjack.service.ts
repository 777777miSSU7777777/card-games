import { Inject, Injectable, type LoggerService } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types.js';
import { LOGGER } from '../infra/logger/pino-logger.service.js';
import { RoomsService } from '../rooms/rooms.service.js';
import type { Room } from '../rooms/rooms.types.js';
import {
  applyAction,
  BLACKJACK_RULES,
  BlackjackEngineError,
  dealRound,
  type RandomInt,
  type RoundPlayerInput,
  toView,
} from './blackjack.engine.js';
import {
  errorMessageOf,
  noConnectedPlayers,
  notBlackjackRoom,
  storageUnavailable,
  wrongPhase,
} from './blackjack.errors.js';
import { GAME_STORE, type GameStore } from './blackjack.store.js';
import {
  type BlackjackAction,
  type GameState,
  type GameView,
  MAX_ROUND_PLAYERS,
  type ScoreboardEntry,
} from './blackjack.types.js';

/** Injection token for the production RNG; tests replace it with a seeded source. */
export const BLACKJACK_RANDOM = Symbol('BLACKJACK_RANDOM');

/**
 * Authoritative blackjack service. All reads and mutations of a room go through the
 * `GameStore`, and mutations of one room are serialized by an in-process lock. The service
 * is the only place where scoreboard accumulation happens.
 */
@Injectable()
export class BlackjackService {
  private readonly roomLocks = new Map<string, Promise<void>>();

  constructor(
    @Inject(GAME_STORE) private readonly store: GameStore,
    @Inject(BLACKJACK_RANDOM) private readonly randomInt: RandomInt,
    private readonly roomsService: RoomsService,
    @Inject(LOGGER) private readonly logger: LoggerService,
  ) {}

  /** Returns the current public snapshot, creating a transient lobby view when no state exists. */
  async getState(actor: AuthUser, roomId: string): Promise<GameView> {
    await this.loadBlackjackRoom(actor, roomId);
    const state = await this.loadState(roomId);
    return toView(state ?? createLobbyState(roomId));
  }

  /**
   * Starts a round for every connected room member. The round is built from the room member
   * order and names, while the caller only supplies the presence snapshot. The scoreboard
   * keeps entries for users who are not currently connected.
   */
  async startRound(
    actor: AuthUser,
    roomId: string,
    connectedUserIds: readonly string[],
  ): Promise<GameView> {
    return this.withRoomLock(roomId, async () => {
      const room = await this.loadBlackjackRoom(actor, roomId);
      const current = (await this.loadState(roomId)) ?? createLobbyState(roomId);
      if (current.phase === 'player_turns') {
        throw wrongPhase('Round is already in progress');
      }

      const connected = new Set(connectedUserIds);
      const players: RoundPlayerInput[] = room.members
        .filter((member) => connected.has(member.user.id))
        .map((member) => ({ userId: member.user.id, name: member.user.name }));
      if (players.length === 0) {
        throw noConnectedPlayers();
      }
      if (players.length > MAX_ROUND_PLAYERS) {
        throw new BlackjackEngineError(
          'ERR_BLACKJACK_TABLE_FULL',
          `A table supports at most ${MAX_ROUND_PLAYERS} players`,
        );
      }

      const scoreboard = ensureScoreboard(current.scoreboard, players);
      const dealt = dealRound(players, this.randomInt, {
        roomId,
        round: current.round + 1,
        scoreboard,
        rules: current.rules,
      });
      const next = applyScoreboard(dealt);
      await this.saveState(next);
      return toView(next);
    });
  }

  /** Applies one player action and persists the result, including an immediate settlement. */
  async act(actor: AuthUser, roomId: string, action: BlackjackAction): Promise<GameView> {
    return this.withRoomLock(roomId, async () => {
      await this.loadBlackjackRoom(actor, roomId);
      const current = (await this.loadState(roomId)) ?? createLobbyState(roomId);
      const next = applyScoreboard(applyAction(current, actor.id, action));
      await this.saveState(next);
      return toView(next);
    });
  }

  /**
   * Reacts to a presence change. A disconnect of the player whose turn it is auto-stands
   * them; connecting is a no-op because the gateway owns presence. Returns `null` when the
   * game state did not change, so the gateway does not broadcast noise.
   */
  async setConnected(roomId: string, userId: string, connected: boolean): Promise<GameView | null> {
    if (connected) {
      return null;
    }

    return this.withRoomLock(roomId, async () => {
      const current = await this.loadState(roomId);
      if (current?.phase !== 'player_turns' || current.currentTurnUserId !== userId) {
        return null;
      }

      const player = current.players.find((candidate) => candidate.userId === userId);
      if (player?.status !== 'playing') {
        return null;
      }

      const next = applyScoreboard(applyAction(current, userId, 'stand'));
      await this.saveState(next);
      return toView(next);
    });
  }

  private async loadBlackjackRoom(actor: AuthUser, roomId: string): Promise<Room> {
    const { room } = await this.roomsService.get(actor, roomId);
    if (room.game !== 'blackjack') {
      throw notBlackjackRoom();
    }
    return room;
  }

  private async loadState(roomId: string): Promise<GameState | null> {
    try {
      return await this.store.load(roomId);
    } catch (error) {
      this.logger.error(errorMessageOf(error), 'BlackjackService');
      throw storageUnavailable();
    }
  }

  private async saveState(state: GameState): Promise<void> {
    try {
      await this.store.save(state);
    } catch (error) {
      this.logger.error(errorMessageOf(error), 'BlackjackService');
      throw storageUnavailable();
    }
  }

  /**
   * Runs a read-modify-write operation under a per-room lock. The lock is local to the
   * process; horizontal scaling would need a distributed lock or a single writer.
   */
  private async withRoomLock<T>(roomId: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.roomLocks.get(roomId) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => gate);
    this.roomLocks.set(roomId, tail);

    await previous;
    try {
      return await operation();
    } finally {
      release();
      if (this.roomLocks.get(roomId) === tail) {
        this.roomLocks.delete(roomId);
      }
    }
  }
}

/** Transient lobby state used when Redis has no key for the room. It is never saved by reads. */
export function createLobbyState(roomId: string): GameState {
  return {
    roomId,
    round: 0,
    phase: 'lobby',
    deck: [],
    players: [],
    dealer: { cards: [], total: 0 },
    currentTurnUserId: null,
    scoreboard: [],
    rules: BLACKJACK_RULES,
  };
}

function ensureScoreboard(
  scoreboard: readonly ScoreboardEntry[],
  players: readonly RoundPlayerInput[],
): readonly ScoreboardEntry[] {
  const entries = new Map<string, ScoreboardEntry>();
  for (const entry of scoreboard) {
    entries.set(entry.userId, { ...entry });
  }
  for (const player of players) {
    const existing = entries.get(player.userId);
    entries.set(player.userId, {
      userId: player.userId,
      name: player.name,
      score: existing?.score ?? 0,
    });
  }
  return sortScoreboard([...entries.values()]);
}

/**
 * Adds the settlement deltas to the scoreboard when the engine has just moved the state to
 * `settled`. Both `dealRound` and `applyAction` can settle immediately, so the deltas come
 * from `state.players` rather than from a separate `finishRound` return value.
 */
function applyScoreboard(state: GameState): GameState {
  if (state.phase !== 'settled') {
    return state;
  }

  const entries = new Map<string, ScoreboardEntry>();
  for (const entry of state.scoreboard) {
    entries.set(entry.userId, { ...entry });
  }
  for (const player of state.players) {
    if (player.outcome === null) {
      continue;
    }
    const existing = entries.get(player.userId);
    entries.set(player.userId, {
      userId: player.userId,
      name: player.name,
      score: (existing?.score ?? 0) + player.net,
    });
  }
  return { ...state, scoreboard: sortScoreboard([...entries.values()]) };
}

function sortScoreboard(entries: readonly ScoreboardEntry[]): readonly ScoreboardEntry[] {
  return [...entries].sort(
    (left, right) => right.score - left.score || left.userId.localeCompare(right.userId),
  );
}
