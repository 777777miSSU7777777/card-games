import { apiRequest } from './client';

/** Games a room can be created for. */
export const GAMES = ['blackjack', 'durak', 'texas_holdem'] as const;

export type Game = (typeof GAMES)[number];

/** Role of the current user inside a room. */
export type RoomRole = 'owner' | 'invited';

/** Room participant as returned by the API. */
export interface RoomMember {
  readonly user: {
    readonly id: string;
    readonly name: string;
  };
  readonly role: RoomRole;
  readonly joinedAt: string;
}

/**
 * Room representation returned by `GET /rooms/:id`.
 *
 * `inviteCode` is `null` for invited members: only the owner may share the code.
 */
export interface Room {
  readonly id: string;
  readonly game: Game;
  readonly inviteCode: string | null;
  readonly role: RoomRole;
  readonly createdAt: string;
  readonly members: readonly RoomMember[];
}

/** Compact room representation shown in the "my rooms" list. */
export interface RoomSummary {
  readonly id: string;
  readonly game: Game;
  readonly role: RoomRole;
  readonly memberCount: number;
  readonly createdAt: string;
}

/** Response of `POST /rooms` and `GET /rooms/:id` / `POST /rooms/join`. */
export interface RoomResult {
  readonly room: Room;
}

/** Response of `GET /rooms`. */
export interface RoomsResult {
  readonly rooms: readonly RoomSummary[];
}

/** Creates a room for the given game; the creator becomes its owner. */
export function createRoom(sessionToken: string, game: Game): Promise<RoomResult> {
  return apiRequest<RoomResult>('/rooms', { method: 'POST', body: { game }, token: sessionToken });
}

/** Lists rooms the current user belongs to, newest first. */
export function listRooms(sessionToken: string): Promise<RoomsResult> {
  return apiRequest<RoomsResult>('/rooms', { token: sessionToken });
}

/** Loads a single room the current user has access to. */
export function getRoom(sessionToken: string, roomId: string): Promise<RoomResult> {
  return apiRequest<RoomResult>(`/rooms/${encodeURIComponent(roomId)}`, { token: sessionToken });
}

/** Joins a room by its invite code; repeated joins are rejected by the server. */
export function joinRoom(sessionToken: string, inviteCode: string): Promise<RoomResult> {
  return apiRequest<RoomResult>('/rooms/join', {
    method: 'POST',
    body: { inviteCode },
    token: sessionToken,
  });
}

/** Leaves a room as an invited member; owners must delete the room instead. */
export async function leaveRoom(sessionToken: string, roomId: string): Promise<void> {
  await apiRequest<void>(`/rooms/${encodeURIComponent(roomId)}/leave`, {
    method: 'POST',
    token: sessionToken,
  });
}

/** Deletes a room; allowed to its owner only. */
export async function deleteRoom(sessionToken: string, roomId: string): Promise<void> {
  await apiRequest<void>(`/rooms/${encodeURIComponent(roomId)}`, {
    method: 'DELETE',
    token: sessionToken,
  });
}

/** Removes an invited member from a room; allowed to the owner only. */
export async function kickMember(
  sessionToken: string,
  roomId: string,
  userId: string,
): Promise<void> {
  await apiRequest<void>(
    `/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(userId)}`,
    { method: 'DELETE', token: sessionToken },
  );
}
