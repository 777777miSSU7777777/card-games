import type { RoomMember, RoomRole } from './rooms-api.js';

/** WebSocket endpoint, relative to the API base URL configured by `VITE_API_URL`. */
export const ROOMS_WS_SUFFIX = '/rooms/ws';

/** Same-origin API base used when `VITE_API_URL` is absent, matching `api/client.ts`. */
const DEFAULT_API_BASE_URL = '/api/v1';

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
    readonly members: RoomMember[];
  };
}

/** Users with at least one open room socket, in the order they authenticated. */
export interface PresenceServerEvent {
  readonly type: 'presence';
  readonly data: {
    readonly roomId: string;
    readonly onlineUserIds: string[];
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
 * The path is absolute (`/api/v1/rooms/ws`); in dev and preview the Vite proxy forwards the
 * upgrade with `ws: true`, so the token still stays out of the URL.
 */
export function buildRoomsWebSocketUrl(): string {
  const configuredBaseUrl = import.meta.env.VITE_API_URL;
  const baseUrl =
    typeof configuredBaseUrl === 'string' && configuredBaseUrl.trim().length > 0
      ? configuredBaseUrl.trim().replace(/\/+$/, '')
      : DEFAULT_API_BASE_URL;
  const url = new URL(`${baseUrl}${ROOMS_WS_SUFFIX}`, window.location.href);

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

function parseMembers(value: unknown): RoomMember[] | null {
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

function parseUserIds(value: unknown): string[] | null {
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
