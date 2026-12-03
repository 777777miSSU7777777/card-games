import {
  HttpException,
  Inject,
  type LoggerService,
  type OnModuleDestroy,
  type OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { OnGatewayConnection, OnGatewayDisconnect } from '@nestjs/websockets';
import { WebSocketGateway } from '@nestjs/websockets';
import type { RawData, WebSocket } from 'ws';
import { AuthService } from '../auth/auth.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { LOGGER } from '../infra/logger/pino-logger.service.js';
import { type RoomEvent, RoomEventsService } from '../rooms/room-events.service.js';
import { RoomsService } from '../rooms/rooms.service.js';
import { BlackjackEngineError } from './blackjack.engine.js';
import { errorCodeOf, errorMessageOf, notBlackjackRoom } from './blackjack.errors.js';
import {
  type BlackjackAuthData,
  blackjackAuthDataSchema,
  blackjackSetDealerDataSchema,
  blackjackSetHandsDataSchema,
  blackjackSetReadyDataSchema,
} from './blackjack.schemas.js';
import { BlackjackService } from './blackjack.service.js';
import {
  AUTH_FAILED_CLOSE_CODE,
  AUTH_TIMEOUT_MS,
  BLACKJACK_WS_PATH,
  type ErrorCode,
  type GameView,
  type ServerEvent,
} from './blackjack.types.js';

const WS_OPEN = 1;
const WS_INTERNAL_ERROR = 1011;
const MAX_AUTO_STAND_STEPS = 64;

interface SocketContext {
  readonly socket: WebSocket;
  user: AuthUser | null;
  roomId: string | null;
  authTimer: ReturnType<typeof setTimeout> | null;
  closed: boolean;
  queue: Promise<void>;
}

/**
 * Real-time blackjack gateway.
 *
 * The first frame must be `auth` within `AUTH_TIMEOUT_MS`; after that the gateway owns
 * per-room presence and broadcasts the public `GameView` to every subscribed socket. The
 * gateway never logs, stores, or sends the session token, the deck, or the dealer hole card.
 */
@WebSocketGateway({ path: BLACKJACK_WS_PATH })
export class BlackjackGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit, OnModuleDestroy
{
  private readonly contexts = new Map<WebSocket, SocketContext>();
  private readonly presence = new Map<string, Map<string, Set<WebSocket>>>();
  private unsubscribeRoomEvents: (() => void) | null = null;

  constructor(
    private readonly authService: AuthService,
    private readonly roomsService: RoomsService,
    private readonly blackjackService: BlackjackService,
    private readonly roomEvents: RoomEventsService,
    @Inject(LOGGER) private readonly logger: LoggerService,
  ) {}

  onModuleInit(): void {
    this.unsubscribeRoomEvents = this.roomEvents.subscribe((event) => this.handleRoomEvent(event));
  }

  onModuleDestroy(): void {
    this.unsubscribeRoomEvents?.();
    this.unsubscribeRoomEvents = null;
  }

  handleConnection(socket: WebSocket): void {
    const context: SocketContext = {
      socket,
      user: null,
      roomId: null,
      authTimer: null,
      closed: false,
      queue: Promise.resolve(),
    };
    this.contexts.set(socket, context);
    this.startAuthTimer(context);

    socket.on('message', (raw: RawData) => {
      context.queue = context.queue
        .then(() => this.dispatch(context, raw))
        .catch((error: unknown) => this.handleSocketFailure(context, error));
    });
  }

  private handleRoomEvent(event: RoomEvent): void {
    switch (event.type) {
      case 'member_joined':
        // A new member opens the blackjack socket separately; that auth broadcasts the state.
        return;
      case 'member_removed':
        this.revokeRoomSockets(event.roomId, event.userId, 'Room access revoked');
        return;
      case 'room_deleted':
        this.revokeRoomSockets(event.roomId, null, 'Room was deleted');
        return;
    }
  }

  /**
   * Revokes every socket of a user (or of the whole room) after membership has changed.
   * Closing the socket lets the normal disconnect handler update presence and auto-stand.
   */
  private revokeRoomSockets(roomId: string, userId: string | null, message: string): void {
    const users = this.presence.get(roomId);
    if (!users) {
      return;
    }

    const targets: Array<readonly [string, Set<WebSocket> | undefined]> =
      userId === null ? [...users.entries()] : [[userId, users.get(userId)]];
    for (const [, sockets] of targets) {
      if (!sockets) {
        continue;
      }
      for (const socket of [...sockets]) {
        const context = this.contexts.get(socket);
        if (!context || context.closed) {
          continue;
        }
        this.sendError(context, 'ERR_ROOM_NOT_FOUND', message);
        this.close(context, AUTH_FAILED_CLOSE_CODE, message);
      }
    }
  }

  async handleDisconnect(socket: WebSocket): Promise<void> {
    const context = this.contexts.get(socket);
    if (!context) {
      return;
    }

    const userId = context.user?.id;
    const roomId = context.roomId;
    context.closed = true;
    this.clearAuthTimer(context);
    this.contexts.delete(socket);
    if (!userId || !roomId) {
      return;
    }

    const lastSocket = this.removePresence(roomId, userId, socket);
    if (!lastSocket) {
      return;
    }

    try {
      const updated = await this.blackjackService.setConnected(roomId, userId, false);
      if (!updated) {
        return;
      }
      const finalView = await this.resolveDisconnectedTurns(roomId, updated);
      this.broadcastState(roomId, finalView);
    } catch (error) {
      // The socket is already gone; keep the process healthy and leave the stored state
      // untouched when Redis fails.
      this.logger.error(errorMessageOf(error), 'BlackjackGateway');
    }
  }

  private async dispatch(context: SocketContext, raw: RawData): Promise<void> {
    if (context.closed || context.socket.readyState !== WS_OPEN) {
      return;
    }

    let frame: unknown;
    try {
      frame = parseFrame(raw);
    } catch {
      this.handleMalformedFrame(context);
      return;
    }

    if (!isRecord(frame) || typeof frame.event !== 'string') {
      this.handleMalformedFrame(context);
      return;
    }

    if (!context.user) {
      if (frame.event !== 'auth') {
        this.failAuthentication(
          context,
          'ERR_BLACKJACK_INVALID_ACTION',
          'Authentication is required',
        );
        return;
      }

      const parsed = blackjackAuthDataSchema.safeParse(frame.data);
      if (!parsed.success) {
        this.failAuthentication(context, 'ERR_UNAUTHORIZED', 'Invalid auth frame');
        return;
      }
      await this.authenticate(context, parsed.data);
      return;
    }

    await this.handleEvent(context, frame.event, frame.data);
  }

  private async authenticate(context: SocketContext, data: BlackjackAuthData): Promise<void> {
    let user: AuthUser;
    try {
      user = await this.authService.authenticate(data.token);
    } catch (error) {
      this.logger.warn(errorMessageOf(error), 'BlackjackGateway auth');
      if (context.closed) {
        return;
      }
      this.failAuthentication(
        context,
        errorCodeOf(error) ?? 'ERR_UNAUTHORIZED',
        errorMessageOf(error),
      );
      return;
    }
    if (context.closed) {
      return;
    }

    try {
      const { room } = await this.roomsService.get(user, data.roomId);
      if (room.game !== 'blackjack') {
        throw notBlackjackRoom();
      }
      if (context.closed) {
        return;
      }

      context.user = user;
      context.roomId = room.id;
      this.clearAuthTimer(context);
      this.addPresence(room.id, user.id, context.socket);
      this.send(context, { type: 'auth_ok', data: { userId: user.id } });

      const view = await this.blackjackService.getState(user, room.id);
      if (context.closed) {
        return;
      }
      const finalView = await this.resolveDisconnectedTurns(room.id, view);
      this.broadcastState(room.id, finalView);
    } catch (error) {
      if (error instanceof ServiceUnavailableException) {
        this.logger.error(errorMessageOf(error), 'BlackjackGateway');
        this.close(context, WS_INTERNAL_ERROR, 'Internal error');
        return;
      }
      if (error instanceof HttpException) {
        this.failAuthentication(
          context,
          errorCodeOf(error) ?? 'ERR_ROOM_NOT_FOUND',
          errorMessageOf(error),
        );
        return;
      }
      this.logger.error(errorMessageOf(error), 'BlackjackGateway');
      this.failAuthentication(context, 'ERR_UNAUTHORIZED', 'Authentication failed');
    }
  }

  private async handleEvent(context: SocketContext, event: string, data: unknown): Promise<void> {
    const user = context.user;
    const roomId = context.roomId;
    if (!user || !roomId) {
      return;
    }

    if (event === 'auth') {
      this.sendError(context, 'ERR_BLACKJACK_INVALID_ACTION', 'Already authenticated');
      return;
    }

    if (
      event !== 'set_dealer' &&
      event !== 'set_ready' &&
      event !== 'set_hands' &&
      event !== 'start_round' &&
      event !== 'hit' &&
      event !== 'stand' &&
      event !== 'double' &&
      event !== 'split' &&
      event !== 'dealer_hit' &&
      event !== 'dealer_stand'
    ) {
      this.sendError(context, 'ERR_BLACKJACK_UNKNOWN_EVENT', 'Unknown event');
      return;
    }

    if (!isRecord(data)) {
      this.sendError(context, 'ERR_BLACKJACK_INVALID_ACTION', 'Event data must be an object');
      return;
    }

    if (event === 'set_dealer') {
      const parsed = blackjackSetDealerDataSchema.safeParse(data);
      if (!parsed.success) {
        this.sendError(context, 'ERR_BLACKJACK_INVALID_ACTION', 'Invalid set_dealer payload');
        return;
      }
      try {
        const view = await this.blackjackService.setDealer(user, roomId, parsed.data.userId);
        this.broadcastState(roomId, view);
      } catch (error) {
        this.handleActionError(context, error);
      }
      return;
    }

    if (event === 'set_ready') {
      const parsed = blackjackSetReadyDataSchema.safeParse(data);
      if (!parsed.success) {
        this.sendError(context, 'ERR_BLACKJACK_INVALID_ACTION', 'Invalid set_ready payload');
        return;
      }
      try {
        const view = await this.blackjackService.setReady(user, roomId, parsed.data.ready);
        this.broadcastState(roomId, view);
      } catch (error) {
        this.handleActionError(context, error);
      }
      return;
    }

    if (event === 'set_hands') {
      const parsed = blackjackSetHandsDataSchema.safeParse(data);
      if (!parsed.success) {
        this.sendError(context, 'ERR_BLACKJACK_INVALID_ACTION', 'Invalid set_hands payload');
        return;
      }
      try {
        const view = await this.blackjackService.setHands(
          user,
          roomId,
          parsed.data.hands,
          this.connectedUserIds(roomId),
        );
        this.broadcastState(roomId, view);
      } catch (error) {
        this.handleActionError(context, error);
      }
      return;
    }

    try {
      let view: GameView;
      if (event === 'start_round') {
        view = await this.blackjackService.startRound(user, roomId, this.connectedUserIds(roomId));
      } else if (event === 'dealer_hit') {
        view = await this.blackjackService.dealerHit(user, roomId);
      } else if (event === 'dealer_stand') {
        view = await this.blackjackService.dealerStand(user, roomId);
      } else {
        view = await this.blackjackService.act(user, roomId, event);
      }
      const finalView = await this.resolveDisconnectedTurns(roomId, view);
      this.broadcastState(roomId, finalView);
    } catch (error) {
      this.handleActionError(context, error);
    }
  }

  /**
   * After every transition, disconnected players whose turn has arrived are auto-stood. The
   * same rule applies to the dealer-player in `dealer_turn`: an offline dealer auto-stands,
   * while an online dealer may take as long as needed. Each step is persisted by the service,
   * so a later reconnect sees the resulting state.
   */
  private async resolveDisconnectedTurns(roomId: string, initialView: GameView): Promise<GameView> {
    let view = initialView;
    for (let step = 0; step < MAX_AUTO_STAND_STEPS; step += 1) {
      if (view.phase === 'dealer_turn') {
        const dealerUserId = view.dealerPlayer?.userId;
        if (dealerUserId === undefined || this.isConnected(roomId, dealerUserId)) {
          return view;
        }

        const updated = await this.blackjackService.setConnected(roomId, dealerUserId, false);
        if (!updated) {
          return view;
        }
        view = updated;
        continue;
      }

      const userId = view.currentTurnUserId;
      if (view.phase !== 'player_turns' || userId === null || this.isConnected(roomId, userId)) {
        return view;
      }

      const updated = await this.blackjackService.setConnected(roomId, userId, false);
      if (!updated) {
        return view;
      }
      view = updated;
    }
    return view;
  }

  private handleActionError(context: SocketContext, error: unknown): void {
    if (error instanceof BlackjackEngineError) {
      this.sendError(context, error.code, error.message);
      return;
    }
    if (error instanceof HttpException) {
      if (error instanceof ServiceUnavailableException || error.getStatus() === 503) {
        this.logger.error(errorMessageOf(error), 'BlackjackGateway');
        this.close(context, WS_INTERNAL_ERROR, 'Internal error');
        return;
      }
      const code = errorCodeOf(error);
      if (code) {
        this.sendError(context, code, errorMessageOf(error));
        return;
      }
    }

    this.handleSocketFailure(context, error);
  }

  private handleSocketFailure(context: SocketContext, error: unknown): void {
    if (context.closed) {
      return;
    }
    this.logger.error(errorMessageOf(error), 'BlackjackGateway');
    this.close(context, WS_INTERNAL_ERROR, 'Internal error');
  }

  private handleMalformedFrame(context: SocketContext): void {
    if (context.user) {
      this.sendError(context, 'ERR_BLACKJACK_UNKNOWN_EVENT', 'Malformed event');
      return;
    }
    this.failAuthentication(context, 'ERR_BLACKJACK_INVALID_ACTION', 'Authentication is required');
  }

  private startAuthTimer(context: SocketContext): void {
    const timer = setTimeout(() => {
      if (!context.closed && !context.user) {
        this.failAuthentication(context, 'ERR_UNAUTHORIZED', 'Authentication timeout');
      }
    }, AUTH_TIMEOUT_MS);
    timer.unref?.();
    context.authTimer = timer;
  }

  private clearAuthTimer(context: SocketContext): void {
    if (context.authTimer) {
      clearTimeout(context.authTimer);
      context.authTimer = null;
    }
  }

  private failAuthentication(context: SocketContext, code: ErrorCode, message: string): void {
    if (context.closed) {
      return;
    }
    this.sendError(context, code, message);
    this.close(context, AUTH_FAILED_CLOSE_CODE, 'Authentication failed');
  }

  private close(context: SocketContext, code: number, reason: string): void {
    context.closed = true;
    this.clearAuthTimer(context);
    try {
      context.socket.close(code, reason);
    } catch {
      context.socket.terminate();
    }
  }

  private sendError(context: SocketContext, code: ErrorCode, message: string): void {
    this.send(context, { type: 'error', data: { code, message } });
  }

  private send(context: SocketContext, event: ServerEvent): void {
    if (context.closed || context.socket.readyState !== WS_OPEN) {
      return;
    }
    try {
      context.socket.send(JSON.stringify(event));
    } catch (error) {
      this.logger.error(errorMessageOf(error), 'BlackjackGateway');
    }
  }

  private broadcastState(roomId: string, view: GameView): void {
    const users = this.presence.get(roomId);
    if (!users) {
      return;
    }
    for (const sockets of users.values()) {
      for (const socket of sockets) {
        const context = this.contexts.get(socket);
        if (context) {
          this.send(context, { type: 'state', data: view });
        }
      }
    }
  }

  private connectedUserIds(roomId: string): readonly string[] {
    const users = this.presence.get(roomId);
    if (!users) {
      return [];
    }
    return [...users.entries()].filter(([, sockets]) => sockets.size > 0).map(([userId]) => userId);
  }

  private isConnected(roomId: string, userId: string): boolean {
    return (this.presence.get(roomId)?.get(userId)?.size ?? 0) > 0;
  }

  private addPresence(roomId: string, userId: string, socket: WebSocket): void {
    let users = this.presence.get(roomId);
    if (!users) {
      users = new Map();
      this.presence.set(roomId, users);
    }
    let sockets = users.get(userId);
    if (!sockets) {
      sockets = new Set();
      users.set(userId, sockets);
    }
    sockets.add(socket);
  }

  private removePresence(roomId: string, userId: string, socket: WebSocket): boolean {
    const users = this.presence.get(roomId);
    const sockets = users?.get(userId);
    if (!users || !sockets) {
      return false;
    }

    sockets.delete(socket);
    if (sockets.size > 0) {
      return false;
    }

    users.delete(userId);
    if (users.size === 0) {
      this.presence.delete(roomId);
    }
    return true;
  }
}

function parseFrame(raw: RawData): unknown {
  if (typeof raw === 'string') {
    return JSON.parse(raw);
  }
  if (Array.isArray(raw)) {
    return JSON.parse(Buffer.concat(raw).toString('utf8'));
  }
  if (raw instanceof ArrayBuffer) {
    return JSON.parse(Buffer.from(raw).toString('utf8'));
  }
  return JSON.parse(raw.toString('utf8'));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
