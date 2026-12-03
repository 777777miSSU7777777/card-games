import {
  HttpException,
  Inject,
  type LoggerService,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { OnGatewayConnection, OnGatewayDisconnect } from '@nestjs/websockets';
import { WebSocketGateway } from '@nestjs/websockets';
import type { RawData, WebSocket } from 'ws';
import { AuthService } from '../auth/auth.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { LOGGER } from '../infra/logger/pino-logger.service.js';
import { type RoomEvent, RoomEventsService } from './room-events.service.js';
import {
  ROOM_SOCKET_AUTH_FAILED_CLOSE_CODE,
  ROOM_SOCKET_AUTH_TIMEOUT_MS,
  ROOMS_WS_PATH,
  type RoomSocketErrorCode,
  type RoomSocketServerEvent,
} from './room-socket.types.js';
import { roomSocketAuthDataSchema } from './rooms.schemas.js';
import { RoomsService } from './rooms.service.js';
import type { RoomMember } from './rooms.types.js';

const WS_OPEN = 1;
const WS_INTERNAL_ERROR = 1011;

interface RoomSocketContext {
  readonly socket: WebSocket;
  user: AuthUser | null;
  roomId: string | null;
  authTimer: ReturnType<typeof setTimeout> | null;
  closed: boolean;
  queue: Promise<void>;
}

/**
 * Real-time room membership and presence channel.
 *
 * The first frame must be `auth` within `ROOM_SOCKET_AUTH_TIMEOUT_MS`; after that the socket
 * only receives frames. The gateway reloads the public member list from the rooms service after
 * every membership event and broadcasts the same list to all subscribers. Presence is kept in
 * process memory, like the blackjack gateway, so the server is still single-instance.
 */
@WebSocketGateway({ path: ROOMS_WS_PATH })
export class RoomsGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit, OnModuleDestroy
{
  private readonly contexts = new Map<WebSocket, RoomSocketContext>();
  private readonly presence = new Map<string, Map<string, Set<WebSocket>>>();
  private unsubscribeRoomEvents: (() => void) | null = null;

  constructor(
    private readonly authService: AuthService,
    private readonly roomsService: RoomsService,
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
    const context: RoomSocketContext = {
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

    if (this.removePresence(roomId, userId, socket)) {
      this.broadcastPresence(roomId);
    }
  }

  private handleRoomEvent(event: RoomEvent): void {
    switch (event.type) {
      case 'member_joined':
        void this.refreshMembers(event.roomId);
        return;
      case 'member_removed':
        this.revokeUserSockets(event.roomId, event.userId, 'Room access revoked');
        void this.refreshMembers(event.roomId);
        return;
      case 'room_deleted':
        this.revokeRoom(event.roomId, 'Room was deleted');
    }
  }

  private async dispatch(context: RoomSocketContext, raw: RawData): Promise<void> {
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
        this.failAuthentication(context, 'ERR_ROOM_INVALID_ACTION', 'Authentication is required');
        return;
      }

      const parsed = roomSocketAuthDataSchema.safeParse(frame.data);
      if (!parsed.success) {
        this.failAuthentication(context, 'ERR_UNAUTHORIZED', 'Invalid auth frame');
        return;
      }
      await this.authenticate(context, parsed.data.token, parsed.data.roomId);
      return;
    }

    this.sendError(
      context,
      'ERR_ROOM_INVALID_ACTION',
      frame.event === 'auth' ? 'Already authenticated' : 'Unknown event',
    );
  }

  private async authenticate(
    context: RoomSocketContext,
    token: string,
    roomId: string,
  ): Promise<void> {
    let user: AuthUser;
    try {
      user = await this.authService.authenticate(token);
    } catch (error) {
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
      const { room } = await this.roomsService.get(user, roomId);
      if (context.closed) {
        return;
      }

      context.user = user;
      context.roomId = room.id;
      this.clearAuthTimer(context);
      this.addPresence(room.id, user.id, context.socket);
      this.send(context, { type: 'auth_ok', data: { userId: user.id } });
      this.sendMembers(context, room.id, room.members);
      this.broadcastPresence(room.id);
    } catch (error) {
      if (context.closed) {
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
      this.handleSocketFailure(context, error);
    }
  }

  private async refreshMembers(roomId: string): Promise<void> {
    try {
      const members = await this.roomsService.getMembers(roomId);
      this.broadcast(roomId, { type: 'members', data: { roomId, members } });
    } catch (error) {
      this.logger.error(errorMessageOf(error), 'RoomsGateway');
    }
  }

  /** Closes every socket of a user whose membership has ended and updates presence now. */
  private revokeUserSockets(roomId: string, userId: string, message: string): void {
    const sockets = this.presence.get(roomId)?.get(userId);
    if (!sockets) {
      return;
    }

    for (const socket of [...sockets]) {
      const context = this.contexts.get(socket);
      if (context && !context.closed) {
        this.sendError(context, 'ERR_ROOM_NOT_FOUND', message);
        this.close(context, ROOM_SOCKET_AUTH_FAILED_CLOSE_CODE, message);
      }
    }

    this.presence.get(roomId)?.delete(userId);
    this.dropEmptyRoom(roomId);
    this.broadcastPresence(roomId);
  }

  private revokeRoom(roomId: string, message: string): void {
    const users = this.presence.get(roomId);
    if (!users) {
      return;
    }

    for (const sockets of users.values()) {
      for (const socket of [...sockets]) {
        const context = this.contexts.get(socket);
        if (context && !context.closed) {
          this.sendError(context, 'ERR_ROOM_NOT_FOUND', message);
          this.close(context, ROOM_SOCKET_AUTH_FAILED_CLOSE_CODE, message);
        }
      }
    }

    this.presence.delete(roomId);
  }

  private handleSocketFailure(context: RoomSocketContext, error: unknown): void {
    if (context.closed) {
      return;
    }
    this.logger.error(errorMessageOf(error), 'RoomsGateway');
    this.close(context, WS_INTERNAL_ERROR, 'Internal error');
  }

  private handleMalformedFrame(context: RoomSocketContext): void {
    if (context.user) {
      this.sendError(context, 'ERR_ROOM_INVALID_ACTION', 'Malformed event');
      return;
    }
    this.failAuthentication(context, 'ERR_ROOM_INVALID_ACTION', 'Authentication is required');
  }

  private startAuthTimer(context: RoomSocketContext): void {
    const timer = setTimeout(() => {
      if (!context.closed && !context.user) {
        this.failAuthentication(context, 'ERR_UNAUTHORIZED', 'Authentication timeout');
      }
    }, ROOM_SOCKET_AUTH_TIMEOUT_MS);
    timer.unref?.();
    context.authTimer = timer;
  }

  private clearAuthTimer(context: RoomSocketContext): void {
    if (context.authTimer) {
      clearTimeout(context.authTimer);
      context.authTimer = null;
    }
  }

  private failAuthentication(
    context: RoomSocketContext,
    code: RoomSocketErrorCode,
    message: string,
  ): void {
    if (context.closed) {
      return;
    }
    this.sendError(context, code, message);
    this.close(context, ROOM_SOCKET_AUTH_FAILED_CLOSE_CODE, 'Authentication failed');
  }

  private close(context: RoomSocketContext, code: number, reason: string): void {
    context.closed = true;
    this.clearAuthTimer(context);
    try {
      context.socket.close(code, reason);
    } catch {
      context.socket.terminate();
    }
  }

  private sendError(context: RoomSocketContext, code: RoomSocketErrorCode, message: string): void {
    this.send(context, { type: 'error', data: { code, message } });
  }

  private sendMembers(
    context: RoomSocketContext,
    roomId: string,
    members: readonly RoomMember[],
  ): void {
    this.send(context, { type: 'members', data: { roomId, members } });
  }

  private send(context: RoomSocketContext, event: RoomSocketServerEvent): void {
    if (context.closed || context.socket.readyState !== WS_OPEN) {
      return;
    }
    try {
      context.socket.send(JSON.stringify(event));
    } catch (error) {
      this.logger.error(errorMessageOf(error), 'RoomsGateway');
    }
  }

  private broadcast(roomId: string, event: RoomSocketServerEvent): void {
    const users = this.presence.get(roomId);
    if (!users) {
      return;
    }
    for (const sockets of users.values()) {
      for (const socket of sockets) {
        const context = this.contexts.get(socket);
        if (context) {
          this.send(context, event);
        }
      }
    }
  }

  private broadcastPresence(roomId: string): void {
    const users = this.presence.get(roomId);
    if (!users) {
      return;
    }
    this.broadcast(roomId, {
      type: 'presence',
      data: { roomId, onlineUserIds: [...users.keys()] },
    });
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
    this.dropEmptyRoom(roomId);
    return true;
  }

  private dropEmptyRoom(roomId: string): void {
    if (this.presence.get(roomId)?.size === 0) {
      this.presence.delete(roomId);
    }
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

function errorCodeOf(error: unknown): RoomSocketErrorCode | null {
  if (!(error instanceof HttpException)) {
    return null;
  }

  const response = error.getResponse();
  if (typeof response !== 'object' || response === null || !('code' in response)) {
    return null;
  }

  const code = (response as { code?: unknown }).code;
  if (code === 'ERR_UNAUTHORIZED' || code === 'ERR_ROOM_NOT_FOUND') {
    return code;
  }
  return null;
}

function errorMessageOf(error: unknown): string {
  if (error instanceof HttpException) {
    const response = error.getResponse();
    if (typeof response === 'object' && response !== null && 'message' in response) {
      const message = (response as { message?: unknown }).message;
      if (typeof message === 'string') {
        return message;
      }
    }
    return error.message;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'Internal server error';
}
