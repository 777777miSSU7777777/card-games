import type { RoomMember } from './rooms.types.js';

/** WebSocket endpoint of the room membership and presence channel. */
export const ROOMS_WS_PATH = '/api/v1/rooms/ws';

/** How long a new WebSocket connection may wait for its `auth` frame. */
export const ROOM_SOCKET_AUTH_TIMEOUT_MS = 10000;

/** Close code used when authentication fails, times out, or room access is revoked. */
export const ROOM_SOCKET_AUTH_FAILED_CLOSE_CODE = 4401;

/** Stable machine-readable error codes of the room channel. */
export type RoomSocketErrorCode =
  | 'ERR_UNAUTHORIZED'
  | 'ERR_ROOM_NOT_FOUND'
  | 'ERR_ROOM_INVALID_ACTION';

/** Successful authentication; followed by a `members` frame and the current presence. */
export interface RoomSocketAuthOkEvent {
  readonly type: 'auth_ok';
  readonly data: {
    readonly userId: string;
  };
}

/**
 * Authoritative member list. It is identical for every socket of the room and deliberately
 * excludes the viewer-specific invite code.
 */
export interface RoomSocketMembersEvent {
  readonly type: 'members';
  readonly data: {
    readonly roomId: string;
    readonly members: readonly RoomMember[];
  };
}

/** Users with at least one open room socket, in the order they authenticated. */
export interface RoomSocketPresenceEvent {
  readonly type: 'presence';
  readonly data: {
    readonly roomId: string;
    readonly onlineUserIds: readonly string[];
  };
}

/** Recoverable or terminal error frame; clients localize by `code`. */
export interface RoomSocketErrorEvent {
  readonly type: 'error';
  readonly data: {
    readonly code: RoomSocketErrorCode;
    readonly message: string;
  };
}

/** Server-to-client frame of the room channel. */
export type RoomSocketServerEvent =
  | RoomSocketAuthOkEvent
  | RoomSocketMembersEvent
  | RoomSocketPresenceEvent
  | RoomSocketErrorEvent;
