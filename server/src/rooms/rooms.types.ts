/** Games a room can be created for; the server only stores the choice. */
export const GAME_TYPES = ['blackjack', 'durak', 'texas_holdem'] as const;

export type GameType = (typeof GAME_TYPES)[number];

/** Role of the current user inside a room. */
export type RoomRole = 'owner' | 'invited';

/** Public card of a room member; never contains recovery codes, hashes, or tokens. */
export interface RoomMember {
  readonly user: { readonly id: string; readonly name: string };
  readonly role: RoomRole;
  readonly joinedAt: string;
}

/**
 * Full room representation. `inviteCode` is a formatted code for the owner and `null` for
 * invited members, so the code never leaks to everyone who joins.
 */
export interface Room {
  readonly id: string;
  readonly game: GameType;
  readonly inviteCode: string | null;
  readonly role: RoomRole;
  readonly createdAt: string;
  readonly members: readonly RoomMember[];
}

/** Compact room representation for the room list. */
export interface RoomSummary {
  readonly id: string;
  readonly game: GameType;
  readonly role: RoomRole;
  readonly memberCount: number;
  readonly createdAt: string;
}

/** Response of endpoints returning a single room. */
export interface RoomResult {
  readonly room: Room;
}

/** Response of `GET /api/v1/rooms`. */
export interface RoomsResult {
  readonly rooms: readonly RoomSummary[];
}
