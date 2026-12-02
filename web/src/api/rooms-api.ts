import { apiRequest } from './client.js';

/** Game chosen when a room is created; the room stores only the choice, not game state. */
export type Game = 'blackjack' | 'durak' | 'texas_holdem';

/** Role of the current user inside a room, or of a room member. */
export type RoomRole = 'owner' | 'invited';

/** Minimal public user representation embedded into room members. */
export interface RoomUser {
  readonly id: string;
  readonly name: string;
}

/** A user who belongs to a room together with their role. */
export interface RoomMember {
  readonly user: RoomUser;
  readonly role: RoomRole;
  readonly joinedAt: string;
}

/** Full room representation returned when a room is opened, created or joined. */
export interface Room {
  readonly id: string;
  readonly game: Game;
  /** Canonical invite code for the owner; null for invited members. */
  readonly inviteCode: string | null;
  /** Role of the requesting user. */
  readonly role: RoomRole;
  readonly createdAt: string;
  readonly members: RoomMember[];
}

/** Short room representation used by the "my rooms" list. */
export interface RoomSummary {
  readonly id: string;
  readonly game: Game;
  readonly role: RoomRole;
  readonly memberCount: number;
  readonly createdAt: string;
}

interface RoomResponse {
  readonly room: Room;
}

interface RoomsResponse {
  readonly rooms: RoomSummary[];
}

/** Creates a room for the given game; the caller becomes its owner. */
export async function createRoom(token: string, game: Game): Promise<Room> {
  const response = await apiRequest<RoomResponse>('/rooms', {
    method: 'POST',
    token,
    body: { game },
  });
  return response.room;
}

/** Lists only the rooms the current user is a member of, newest first. */
export async function listRooms(token: string): Promise<RoomSummary[]> {
  const response = await apiRequest<RoomsResponse>('/rooms', { token });
  return response.rooms;
}

/** Loads one room the current user can access. */
export async function getRoom(token: string, roomId: string): Promise<Room> {
  const response = await apiRequest<RoomResponse>(`/rooms/${encodeURIComponent(roomId)}`, {
    token,
  });
  return response.room;
}

/** Joins a room by its invite code. */
export async function joinRoom(token: string, inviteCode: string): Promise<Room> {
  const response = await apiRequest<RoomResponse>('/rooms/join', {
    method: 'POST',
    token,
    body: { inviteCode },
  });
  return response.room;
}

/** Leaves a room as an invited member. */
export function leaveRoom(token: string, roomId: string): Promise<void> {
  return apiRequest<void>(`/rooms/${encodeURIComponent(roomId)}/leave`, {
    method: 'POST',
    token,
  });
}

/** Deletes a room; only its owner may do this. */
export function deleteRoom(token: string, roomId: string): Promise<void> {
  return apiRequest<void>(`/rooms/${encodeURIComponent(roomId)}`, {
    method: 'DELETE',
    token,
  });
}

/** Removes an invited member from a room; only its owner may do this. */
export function removeRoomMember(token: string, roomId: string, userId: string): Promise<void> {
  return apiRequest<void>(
    `/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(userId)}`,
    { method: 'DELETE', token },
  );
}
