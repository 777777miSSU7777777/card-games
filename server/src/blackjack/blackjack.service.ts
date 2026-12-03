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
  dealerHit as engineDealerHit,
  dealerStand as engineDealerStand,
  maxHandsForPlayerCount,
  type RandomInt,
  type RoundPlayerInput,
  toView,
} from './blackjack.engine.js';
import {
  dealerForbidden,
  dealerRequired,
  errorMessageOf,
  invalidDealer,
  noConnectedPlayers,
  notBlackjackRoom,
  notDealer,
  playersNotReady,
  storageUnavailable,
  wrongPhase,
} from './blackjack.errors.js';
import { GAME_STORE, type GameStore } from './blackjack.store.js';
import {
  type BlackjackAction,
  type DealerPlayer,
  type DealerScoreEntry,
  type GameState,
  type GameView,
  type HandSelection,
  MAX_HANDS_PER_PLAYER,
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
   * Selects a room member as the dealer-player. Only the room owner may do it, only between
   * rounds, and only a member of the same room. The target may be offline. Selecting another
   * dealer in `settled` drops the finished round's view back to `lobby` while keeping the round
   * number, the playing scoreboard and every dealer bank; selecting the same dealer is a no-op.
   */
  async setDealer(actor: AuthUser, roomId: string, userId: string): Promise<GameView> {
    return this.withRoomLock(roomId, async () => {
      const room = await this.loadBlackjackRoom(actor, roomId);
      const current = (await this.loadState(roomId)) ?? createLobbyState(roomId);
      if (current.phase === 'player_turns' || current.phase === 'dealer_turn') {
        throw wrongPhase('The dealer can only be selected between rounds');
      }
      if (room.role !== 'owner') {
        throw dealerForbidden();
      }
      const member = room.members.find((candidate) => candidate.user.id === userId);
      if (!member) {
        throw invalidDealer();
      }

      const dealerPlayer: DealerPlayer = { userId: member.user.id, name: member.user.name };
      const changed = current.dealerPlayer?.userId !== dealerPlayer.userId;
      const base =
        current.phase === 'settled' && changed
          ? resetToLobby(current, dealerPlayer)
          : { ...current, dealerPlayer };
      const withSelections: GameState = {
        ...base,
        handSelections: pruneHandSelections(room, current.handSelections),
      };
      const next = ensureDealerScore(withSelections, dealerPlayer.userId);
      await this.saveState(next);
      return toView(next);
    });
  }

  /**
   * Marks the caller ready or not ready for the next round. Allowed only between rounds; the
   * flag is kept across rounds and dealer changes until the user changes it or leaves the room.
   */
  async setReady(actor: AuthUser, roomId: string, ready: boolean): Promise<GameView> {
    return this.withRoomLock(roomId, async () => {
      const room = await this.loadBlackjackRoom(actor, roomId);
      const current = (await this.loadState(roomId)) ?? createLobbyState(roomId);
      if (current.phase === 'player_turns' || current.phase === 'dealer_turn') {
        throw wrongPhase('Readiness can only be changed between rounds');
      }

      const readyUserIds = new Set(pruneReadyUserIds(room, current.readyUserIds));
      if (ready) {
        readyUserIds.add(actor.id);
      } else {
        readyUserIds.delete(actor.id);
      }
      const next: GameState = {
        ...current,
        readyUserIds: pruneReadyUserIds(room, [...readyUserIds]),
        handSelections: pruneHandSelections(room, current.handSelections),
      };
      await this.saveState(next);
      return toView(next);
    });
  }

  /**
   * Sets how many hands the caller wants to play in the next round. `0` skips the round. The
   * value is clamped to the per-player limit of the currently connected table and persisted
   * like readiness. Only non-dealers may choose hands, and only between rounds.
   */
  async setHands(
    actor: AuthUser,
    roomId: string,
    hands: number,
    connectedUserIds: readonly string[],
  ): Promise<GameView> {
    return this.withRoomLock(roomId, async () => {
      const room = await this.loadBlackjackRoom(actor, roomId);
      const current = (await this.loadState(roomId)) ?? createLobbyState(roomId);
      if (current.phase === 'player_turns' || current.phase === 'dealer_turn') {
        throw wrongPhase('Hands can only be chosen between rounds');
      }
      if (current.dealerPlayer?.userId === actor.id) {
        throw new BlackjackEngineError(
          'ERR_BLACKJACK_INVALID_ACTION',
          'The selected dealer does not play hands',
        );
      }
      if (!Number.isInteger(hands) || hands < 0 || hands > MAX_HANDS_PER_PLAYER) {
        throw new BlackjackEngineError('ERR_BLACKJACK_INVALID_ACTION', 'Invalid hand count');
      }

      const selections = new Map(
        pruneHandSelections(room, current.handSelections).map((entry) => [
          entry.userId,
          entry.hands,
        ]),
      );
      selections.set(actor.id, hands);
      const connected = new Set(connectedUserIds);
      connected.add(actor.id);
      const dealerUserId = current.dealerPlayer?.userId;
      const playerCount = room.members.filter(
        (member) =>
          connected.has(member.user.id) &&
          member.user.id !== dealerUserId &&
          (selections.get(member.user.id) ?? 1) > 0,
      ).length;
      const limit = maxHandsForPlayerCount(playerCount);
      const effective = hands === 0 ? 0 : Math.min(hands, limit);
      selections.set(actor.id, effective);

      const next: GameState = {
        ...current,
        handSelections: pruneHandSelections(room, handSelectionsOf(selections)),
      };
      await this.saveState(next);
      return toView(next);
    });
  }

  /**
   * Starts a round for every connected room member except the selected dealer. Only the
   * selected dealer may send the command. Connected non-dealers with at least one chosen hand
   * must be ready; a member who chose zero hands sits the round out and does not block it. The
   * dealer may be offline afterwards, but must be connected to start the round itself.
   */
  async startRound(
    actor: AuthUser,
    roomId: string,
    connectedUserIds: readonly string[],
  ): Promise<GameView> {
    return this.withRoomLock(roomId, async () => {
      const room = await this.loadBlackjackRoom(actor, roomId);
      const current = (await this.loadState(roomId)) ?? createLobbyState(roomId);
      if (current.phase === 'player_turns' || current.phase === 'dealer_turn') {
        throw wrongPhase('Round is already in progress');
      }

      const dealer = current.dealerPlayer;
      const dealerMember = dealer
        ? room.members.find((member) => member.user.id === dealer.userId)
        : undefined;
      if (!dealer || !dealerMember) {
        throw dealerRequired();
      }
      const dealerPlayer: DealerPlayer = {
        userId: dealerMember.user.id,
        name: dealerMember.user.name,
      };
      if (actor.id !== dealerPlayer.userId) {
        throw notDealer();
      }

      const connected = new Set(connectedUserIds);
      const selections = new Map(
        pruneHandSelections(room, current.handSelections).map((entry) => [
          entry.userId,
          entry.hands,
        ]),
      );
      const requested = room.members
        .filter((member) => connected.has(member.user.id) && member.user.id !== dealerPlayer.userId)
        .map((member) => ({
          userId: member.user.id,
          name: member.user.name,
          hands: selections.get(member.user.id) ?? 1,
        }));
      const active = requested.filter((player) => player.hands > 0);
      if (active.length === 0) {
        throw noConnectedPlayers();
      }
      // Every hand selection is clamped to the limit of the actual round size. A player who
      // chose more while the table was small gets the maximum allowed now instead of an error.
      const handLimit = maxHandsForPlayerCount(active.length);
      const players: RoundPlayerInput[] = active.map((player) => ({
        ...player,
        hands: Math.min(player.hands, handLimit),
      }));
      const ready = new Set(current.readyUserIds);
      if (players.some((player) => !ready.has(player.userId))) {
        throw playersNotReady();
      }
      if (players.length > MAX_ROUND_PLAYERS) {
        throw new BlackjackEngineError(
          'ERR_BLACKJACK_TABLE_FULL',
          `A table supports at most ${MAX_ROUND_PLAYERS} players`,
        );
      }

      for (const player of players) {
        selections.set(player.userId, player.hands ?? 1);
      }
      const handSelections = pruneHandSelections(room, handSelectionsOf(selections));
      const readyUserIds = pruneReadyUserIds(room, current.readyUserIds);
      const withDealer = ensureDealerScore(
        { ...current, dealerPlayer, readyUserIds, handSelections },
        dealerPlayer.userId,
      );
      const scoreboard = ensureScoreboard(withDealer.scoreboard, players);
      const dealt = dealRound(players, this.randomInt, {
        roomId,
        round: withDealer.round + 1,
        scoreboard,
        rules: withDealer.rules,
        dealerPlayer,
        dealerScores: withDealer.dealerScores,
        readyUserIds,
        handSelections,
      });
      const next = applySettlement(dealt);
      await this.saveState(next);
      return toView(next);
    });
  }

  /** Applies one player action and persists the result, including an immediate settlement. */
  async act(actor: AuthUser, roomId: string, action: BlackjackAction): Promise<GameView> {
    return this.withRoomLock(roomId, async () => {
      await this.loadBlackjackRoom(actor, roomId);
      const current = (await this.loadState(roomId)) ?? createLobbyState(roomId);
      const next = applySettlement(applyAction(current, actor.id, action));
      await this.saveState(next);
      return toView(next);
    });
  }

  /** The dealer-player's optional soft-17 decision: draw one card and settle. */
  async dealerHit(actor: AuthUser, roomId: string): Promise<GameView> {
    return this.withRoomLock(roomId, async () => {
      await this.loadBlackjackRoom(actor, roomId);
      const current = (await this.loadState(roomId)) ?? createLobbyState(roomId);
      if (current.phase !== 'dealer_turn') {
        throw wrongPhase('The dealer is not to act');
      }
      assertDealer(actor, current);

      const next = applySettlement(engineDealerHit(current));
      await this.saveState(next);
      return toView(next);
    });
  }

  /** The dealer-player declines the optional soft-17 card and settles the round. */
  async dealerStand(actor: AuthUser, roomId: string): Promise<GameView> {
    return this.withRoomLock(roomId, async () => {
      await this.loadBlackjackRoom(actor, roomId);
      const current = (await this.loadState(roomId)) ?? createLobbyState(roomId);
      if (current.phase !== 'dealer_turn') {
        throw wrongPhase('The dealer is not to act');
      }
      assertDealer(actor, current);

      const next = applySettlement(engineDealerStand(current));
      await this.saveState(next);
      return toView(next);
    });
  }

  /**
   * Reacts to a presence change. A disconnect of the player whose turn it is auto-stands
   * them; a disconnected dealer auto-stands the optional soft-17 decision. Connecting is a
   * no-op because the gateway owns presence. Returns `null` when the game state did not
   * change, so the gateway does not broadcast noise.
   */
  async setConnected(roomId: string, userId: string, connected: boolean): Promise<GameView | null> {
    if (connected) {
      return null;
    }

    return this.withRoomLock(roomId, async () => {
      const current = await this.loadState(roomId);
      if (!current) {
        return null;
      }

      if (current.phase === 'dealer_turn' && current.dealerPlayer?.userId === userId) {
        const settled = applySettlement(engineDealerStand(current));
        await this.saveState(settled);
        return toView(settled);
      }

      if (current.phase !== 'player_turns' || current.currentTurnUserId !== userId) {
        return null;
      }

      const player = current.players.find((candidate) => candidate.userId === userId);
      const hand = player?.hands[current.currentTurnHandIndex ?? 0];
      if (hand?.status !== 'playing') {
        return null;
      }

      const next = applySettlement(applyAction(current, userId, 'stand'));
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

/** Only the selected dealer-player may send the optional soft-17 actions. */
function assertDealer(actor: AuthUser, state: GameState): void {
  if (state.dealerPlayer?.userId !== actor.id) {
    throw new BlackjackEngineError(
      'ERR_BLACKJACK_NOT_YOUR_TURN',
      'Only the selected dealer can act',
    );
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
    dealerPlayer: null,
    dealerScores: [],
    dealer: { cards: [], total: 0 },
    currentTurnUserId: null,
    currentTurnHandIndex: null,
    scoreboard: [],
    readyUserIds: [],
    handSelections: [],
    rules: BLACKJACK_RULES,
  };
}

/** Resets the finished round's view to `lobby`, keeping round, scoreboard and dealer banks. */
function resetToLobby(state: GameState, dealerPlayer: DealerPlayer): GameState {
  return {
    ...state,
    phase: 'lobby',
    deck: [],
    players: [],
    dealerPlayer,
    dealer: { cards: [], total: 0 },
    currentTurnUserId: null,
    currentTurnHandIndex: null,
  };
}

/** Adds a zero bank for a newly selected dealer; an existing bank is never reset. */
function ensureDealerScore(state: GameState, userId: string): GameState {
  if (state.dealerScores.some((entry) => entry.userId === userId)) {
    return state;
  }
  return { ...state, dealerScores: [...state.dealerScores, { userId, score: 0 }] };
}

/** Adds one settlement delta to the bank of `userId`, creating the entry when it is missing. */
function addDealerDelta(
  dealerScores: readonly DealerScoreEntry[],
  userId: string,
  delta: number,
): readonly DealerScoreEntry[] {
  const index = dealerScores.findIndex((entry) => entry.userId === userId);
  if (index === -1) {
    return [...dealerScores, { userId, score: delta }];
  }
  return dealerScores.map((entry, entryIndex) =>
    entryIndex === index ? { ...entry, score: entry.score + delta } : entry,
  );
}

/**
 * Keeps only readiness entries of current room members, in room member order. Ready flags of
 * users who left the room are dropped; readiness of offline members is preserved.
 */
function pruneReadyUserIds(room: Room, readyUserIds: readonly string[]): readonly string[] {
  const ready = new Set(readyUserIds);
  return room.members.map((member) => member.user.id).filter((userId) => ready.has(userId));
}

/**
 * Keeps only hand selections of current room members, in room member order. Missing entries
 * mean the default of one hand.
 */
function pruneHandSelections(
  room: Room,
  selections: readonly HandSelection[],
): readonly HandSelection[] {
  const byUser = new Map(selections.map((entry) => [entry.userId, entry.hands]));
  return room.members
    .map((member) => member.user.id)
    .filter((userId) => byUser.has(userId))
    .map((userId) => ({ userId, hands: byUser.get(userId) ?? 0 }));
}

function handSelectionsOf(selections: ReadonlyMap<string, number>): readonly HandSelection[] {
  return [...selections].map(([userId, hands]) => ({ userId, hands }));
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
 * Applies the settlement to the playing scoreboard and to the dealer bank when the engine has
 * just moved the state to `settled`. Both `dealRound` and `applyAction` can settle
 * immediately, so the deltas come from `state.players` rather than from a separate
 * `finishRound` return value. Every hand is summed; the scoreboard gets the player's total net
 * and the dealer bank grows by `-sum(net of all hands)` exactly once per settled round. The
 * dealer is never added to the playing scoreboard.
 */
function applySettlement(state: GameState): GameState {
  if (state.phase !== 'settled') {
    return state;
  }

  const entries = new Map<string, ScoreboardEntry>();
  for (const entry of state.scoreboard) {
    entries.set(entry.userId, { ...entry });
  }
  let playersNet = 0;
  for (const player of state.players) {
    const settledHands = player.hands.filter((hand) => hand.outcome !== null);
    if (settledHands.length === 0) {
      continue;
    }
    const net = settledHands.reduce((sum, hand) => sum + hand.net, 0);
    playersNet += net;
    const existing = entries.get(player.userId);
    entries.set(player.userId, {
      userId: player.userId,
      name: player.name,
      score: (existing?.score ?? 0) + net,
    });
  }

  const dealer = state.dealerPlayer;
  let dealerScores = state.dealerScores;
  if (dealer) {
    dealerScores = addDealerDelta(state.dealerScores, dealer.userId, -playersNet);
  }

  return { ...state, scoreboard: sortScoreboard([...entries.values()]), dealerScores };
}

function sortScoreboard(entries: readonly ScoreboardEntry[]): readonly ScoreboardEntry[] {
  return [...entries].sort(
    (left, right) => right.score - left.score || left.userId.localeCompare(right.userId),
  );
}
