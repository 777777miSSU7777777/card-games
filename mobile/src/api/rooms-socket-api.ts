import { API_BASE_URL } from './client';
import type { RoomMember, RoomRole } from './rooms-api';

/** WebSocket endpoint, relative to the API base URL configured by `EXPO_PUBLIC_API_URL`. */
export const ROOMS_WS_SUFFIX = '/rooms/ws';

/** Stable machine-readable error codes of the room channel. */
export type RoomSocketErrorCode =
  | 'ERR_UNAUTHORIZED'
  | 'ERR_ROOM_NOT_FOUND'
  | 'ERR_ROOM_INVALID_ACTION';

/** Successful authentication; followed by a `members` frame and the current presence. */
export interface AuthOkServerEvent {
  readonly type: 'auth_ok';
  readonly data: {
    readonly userId: string;
  };
}

/** Authoritative room member list; it never contains the viewer-specific invite code. */
export interface MembersServerEvent {
  readonly type: 'members';
  readonly data: {
    readonly roomId: string;
    readonly members: readonly RoomMember[];
  };
}

/** Users with at least one open room socket, in the order they authenticated. */
export interface PresenceServerEvent {
  readonly type: 'presence';
  readonly data: {
    readonly roomId: string;
    readonly onlineUserIds: readonly string[];
  };
}

/** Recoverable or terminal error frame; `code` is localized by the UI. */
export interface ErrorServerEvent {
  readonly type: 'error';
  readonly data: {
    readonly code: RoomSocketErrorCode;
    readonly message: string;
  };
}

/** Server-to-client frame of the room channel. */
export type ServerEvent =
  | AuthOkServerEvent
  | MembersServerEvent
  | PresenceServerEvent
  | ErrorServerEvent;

/**
 * Builds the room WebSocket URL from the same API base as HTTP requests.
 *
 * `EXPO_PUBLIC_API_URL` holds the server origin (`http`/`https`); the `ws`/`wss` scheme and
 * `/api/v1/rooms/ws` path are derived here. The session token never becomes part of the URL.
 */
export function buildRoomsWebSocketUrl(): string {
  const httpUrl = `${API_BASE_URL.replace(/\/+$/, '')}${ROOMS_WS_SUFFIX}`;

  if (httpUrl.startsWith('https://')) {
    return `wss://${httpUrl.slice('https://'.length)}`;
  }
  if (httpUrl.startsWith('http://')) {
    return `ws://${httpUrl.slice('http://'.length)}`;
  }

  return httpUrl;
}

/**
 * Parses one server text frame.
 *
 * Invalid JSON, unknown frame types, and malformed payloads return `null`: an unexpected
 * frame must never replace a valid member list or crash the socket.
 */
export function parseServerEvent(payload: string): ServerEvent | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return null;
  }

  if (!isRecord(parsed) || typeof parsed.type !== 'string' || !isRecord(parsed.data)) {
    return null;
  }

  switch (parsed.type) {
    case 'auth_ok': {
      const userId = parsed.data.userId;
      return typeof userId === 'string' ? { type: 'auth_ok', data: { userId } } : null;
    }
    case 'members': {
      const roomId = parsed.data.roomId;
      const members = parseMembers(parsed.data.members);
      return typeof roomId === 'string' && members !== null
        ? { type: 'members', data: { roomId, members } }
        : null;
    }
    case 'presence': {
      const roomId = parsed.data.roomId;
      const onlineUserIds = parseUserIds(parsed.data.onlineUserIds);
      return typeof roomId === 'string' && onlineUserIds !== null
        ? { type: 'presence', data: { roomId, onlineUserIds } }
        : null;
    }
    case 'error': {
      const code = parsed.data.code;
      const message = parsed.data.message;
      return isErrorCode(code) && typeof message === 'string'
        ? { type: 'error', data: { code, message } }
        : null;
    }
    default:
      return null;
  }
}

function parseMembers(value: unknown): readonly RoomMember[] | null {
  if (!Array.isArray(value)) {
    return null;
  }

  const members: RoomMember[] = [];
  for (const item of value) {
    if (!isRecord(item) || !isRecord(item.user)) {
      return null;
    }
    const id = item.user.id;
    const name = item.user.name;
    const role = item.role;
    const joinedAt = item.joinedAt;
    if (
      typeof id !== 'string' ||
      typeof name !== 'string' ||
      !isRoomRole(role) ||
      typeof joinedAt !== 'string'
    ) {
      return null;
    }
    members.push({ user: { id, name }, role, joinedAt });
  }

  return members;
}

function parseUserIds(value: unknown): readonly string[] | null {
  if (!Array.isArray(value) || !value.every((item): item is string => typeof item === 'string')) {
    return null;
  }
  return value;
}

function isRoomRole(value: unknown): value is RoomRole {
  return value === 'owner' || value === 'invited';
}

function isErrorCode(value: unknown): value is RoomSocketErrorCode {
  return (
    value === 'ERR_UNAUTHORIZED' ||
    value === 'ERR_ROOM_NOT_FOUND' ||
    value === 'ERR_ROOM_INVALID_ACTION'
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
