import type { RoomRole } from './rooms.types.js';

/** Error codes produced by a denied room action; the service maps them to HTTP errors. */
export type RoomActionError =
  | 'ERR_OWNER_CANNOT_LEAVE'
  | 'ERR_ROOM_FORBIDDEN'
  | 'ERR_MEMBER_NOT_FOUND'
  | 'ERR_CANNOT_KICK_OWNER';

/**
 * Returns the error code for leaving a room, or `null` when the member may leave.
 *
 * Only the owner is bound to the room: the owner has to delete it instead.
 */
export function leaveDenial(role: RoomRole): RoomActionError | null {
  return role === 'owner' ? 'ERR_OWNER_CANNOT_LEAVE' : null;
}

/** Returns the error code for deleting a room, or `null` when the member may delete it. */
export function deleteDenial(role: RoomRole): RoomActionError | null {
  return role === 'owner' ? null : 'ERR_ROOM_FORBIDDEN';
}

/**
 * Returns the error code for kicking a member, or `null` when the kick is allowed.
 *
 * Authorization is checked before the target: an invited member learns nothing about other
 * memberships. `null` target means the user is not a member of the room.
 */
export function kickDenial(
  actorRole: RoomRole,
  targetRole: RoomRole | null,
): RoomActionError | null {
  if (actorRole !== 'owner') {
    return 'ERR_ROOM_FORBIDDEN';
  }

  if (targetRole === null) {
    return 'ERR_MEMBER_NOT_FOUND';
  }

  return targetRole === 'owner' ? 'ERR_CANNOT_KICK_OWNER' : null;
}
