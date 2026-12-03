import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, count, desc, eq, inArray } from 'drizzle-orm';
import type { AuthUser } from '../auth/auth.types.js';
import { type Database, DB } from '../infra/db/db.module.js';
import { roomMembers, rooms, users } from '../infra/db/schema.js';
import { formatInviteCode, generateInviteCode, normalizeInviteCode } from './invite-code.js';
import { RoomEventsService } from './room-events.service.js';
import { deleteDenial, kickDenial, leaveDenial, type RoomActionError } from './room-permissions.js';
import type { CreateRoomBody, JoinRoomBody } from './rooms.schemas.js';
import type {
  GameType,
  Room,
  RoomMember,
  RoomResult,
  RoomRole,
  RoomSummary,
  RoomsResult,
} from './rooms.types.js';

/** How many invite codes a single create call tries before giving up on a collision. */
const MAX_INVITE_CODE_ATTEMPTS = 5;

const ERR_ROOM_NOT_FOUND = 'ERR_ROOM_NOT_FOUND';
const ERR_ROOM_FORBIDDEN = 'ERR_ROOM_FORBIDDEN';
const ERR_INVALID_INVITE_CODE = 'ERR_INVALID_INVITE_CODE';
const ERR_ALREADY_MEMBER = 'ERR_ALREADY_MEMBER';
const ERR_OWNER_CANNOT_LEAVE = 'ERR_OWNER_CANNOT_LEAVE';
const ERR_MEMBER_NOT_FOUND = 'ERR_MEMBER_NOT_FOUND';
const ERR_CANNOT_KICK_OWNER = 'ERR_CANNOT_KICK_OWNER';

interface RoomRecord {
  readonly id: string;
  readonly game: GameType;
  readonly inviteCode: string;
  readonly createdAt: Date;
}

interface RoomSummaryRecord {
  readonly id: string;
  readonly game: GameType;
  readonly createdAt: Date;
}

interface RoomMemberRecord {
  readonly userId: string;
  readonly name: string;
  readonly role: RoomRole;
  readonly joinedAt: Date;
}

/**
 * Maps a stored room plus its members to the public `Room` view.
 *
 * The invite code is formatted only for the owner; invited members always get `null`.
 * Members are ordered by `joinedAt` ascending with the user id as a deterministic tie-break.
 */
export function toRoom(
  room: RoomRecord,
  members: readonly RoomMemberRecord[],
  viewerRole: RoomRole,
): Room {
  return {
    id: room.id,
    game: room.game,
    inviteCode: viewerRole === 'owner' ? formatInviteCode(room.inviteCode) : null,
    role: viewerRole,
    createdAt: room.createdAt.toISOString(),
    members: toMembers(members),
  };
}

/**
 * Maps stored members to the public list, ordered by `joinedAt` ascending with the user id as
 * a deterministic tie-break.
 */
export function toMembers(members: readonly RoomMemberRecord[]): RoomMember[] {
  const sorted = [...members].sort((left, right) => {
    const byJoinedAt = left.joinedAt.getTime() - right.joinedAt.getTime();
    return byJoinedAt !== 0 ? byJoinedAt : left.userId.localeCompare(right.userId);
  });

  return sorted.map((member) => ({
    user: { id: member.userId, name: member.name },
    role: member.role,
    joinedAt: member.joinedAt.toISOString(),
  }));
}

/** Maps a stored room to the compact `RoomSummary` used by the room list. */
export function toRoomSummary(
  room: RoomSummaryRecord,
  role: RoomRole,
  memberCount: number,
): RoomSummary {
  return {
    id: room.id,
    game: room.game,
    role,
    memberCount,
    createdAt: room.createdAt.toISOString(),
  };
}

/**
 * Owns room creation, membership, and owner-only management.
 *
 * The room stores only the chosen game; no game state or game rules live here.
 */
@Injectable()
export class RoomsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly roomEvents: RoomEventsService,
  ) {}

  /** Creates the room and its owner membership in one transaction. */
  async create(user: AuthUser, input: CreateRoomBody): Promise<RoomResult> {
    const created = await this.insertRoom(user, input.game);

    return { room: toRoom(created.room, [created.member], 'owner') };
  }

  /** Lists rooms the user is a member of, newest first. */
  async list(user: AuthUser): Promise<RoomsResult> {
    const rows = await this.db
      .select({
        id: rooms.id,
        game: rooms.game,
        role: roomMembers.role,
        createdAt: rooms.createdAt,
      })
      .from(roomMembers)
      .innerJoin(rooms, eq(roomMembers.roomId, rooms.id))
      .where(eq(roomMembers.userId, user.id))
      .orderBy(desc(rooms.createdAt));

    if (rows.length === 0) {
      return { rooms: [] };
    }

    const counts = await this.db
      .select({ roomId: roomMembers.roomId, memberCount: count(roomMembers.userId) })
      .from(roomMembers)
      .where(
        inArray(
          roomMembers.roomId,
          rows.map((row) => row.id),
        ),
      )
      .groupBy(roomMembers.roomId);
    const countsByRoomId = new Map(counts.map((row) => [row.roomId, row.memberCount]));

    return {
      rooms: rows.map((row) => toRoomSummary(row, row.role, countsByRoomId.get(row.id) ?? 0)),
    };
  }

  /** Returns a room only when the user is a member; otherwise the room is reported missing. */
  async get(user: AuthUser, roomId: string): Promise<RoomResult> {
    return { room: await this.loadRoom(user.id, roomId) };
  }

  /**
   * Returns the public member list of a room without checking a viewer.
   *
   * Only the realtime room channel uses this after a membership event: it must broadcast the
   * same list to every subscriber, while the invite code stays viewer-specific and is never
   * included here.
   */
  async getMembers(roomId: string): Promise<readonly RoomMember[]> {
    return toMembers(await this.loadMembers(roomId));
  }

  /** Adds the user as an invited member by a normalized invite code. */
  async join(user: AuthUser, input: JoinRoomBody): Promise<RoomResult> {
    const inviteCode = normalizeInviteCode(input.inviteCode);
    if (!inviteCode) {
      throw invalidInviteCode();
    }

    const found = await this.db
      .select({ id: rooms.id })
      .from(rooms)
      .where(eq(rooms.inviteCode, inviteCode))
      .limit(1);
    const room = found[0];
    if (!room) {
      throw invalidInviteCode();
    }

    if (await this.findMembership(room.id, user.id)) {
      throw alreadyMember();
    }

    try {
      await this.db
        .insert(roomMembers)
        .values({ roomId: room.id, userId: user.id, role: 'invited' });
    } catch (error) {
      // Two concurrent joins by the same user: the composite primary key rejects the loser.
      if (isUniqueViolation(error)) {
        throw alreadyMember();
      }
      throw error;
    }

    this.roomEvents.emit({ type: 'member_joined', roomId: room.id, userId: user.id });

    return { room: await this.loadRoom(user.id, room.id) };
  }

  /** Removes the invited membership of the user; the owner has to delete the room instead. */
  async leave(user: AuthUser, roomId: string): Promise<void> {
    const role = await this.findMembership(roomId, user.id);
    if (!role) {
      throw roomNotFound();
    }

    throwIfDenied(leaveDenial(role));

    await this.db
      .delete(roomMembers)
      .where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, user.id)));

    this.roomEvents.emit({ type: 'member_removed', roomId, userId: user.id });
  }

  /** Deletes the room and, by cascade, all of its memberships; owner only. */
  async deleteRoom(user: AuthUser, roomId: string): Promise<void> {
    const role = await this.findMembership(roomId, user.id);
    if (!role) {
      throw roomNotFound();
    }

    throwIfDenied(deleteDenial(role));

    await this.db.delete(rooms).where(eq(rooms.id, roomId));

    this.roomEvents.emit({ type: 'room_deleted', roomId });
  }

  /** Removes another member from the room; owner only, and never the owner themself. */
  async kickMember(user: AuthUser, roomId: string, targetUserId: string): Promise<void> {
    const actorRole = await this.findMembership(roomId, user.id);
    if (!actorRole) {
      throw roomNotFound();
    }

    const targetRole = await this.findMembership(roomId, targetUserId);
    throwIfDenied(kickDenial(actorRole, targetRole));

    await this.db
      .delete(roomMembers)
      .where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, targetUserId)));

    this.roomEvents.emit({ type: 'member_removed', roomId, userId: targetUserId });
  }

  private async insertRoom(
    user: AuthUser,
    game: GameType,
  ): Promise<{ room: RoomRecord; member: RoomMemberRecord }> {
    for (let attempt = 1; attempt <= MAX_INVITE_CODE_ATTEMPTS; attempt += 1) {
      const inviteCode = generateInviteCode();

      try {
        return await this.db.transaction(async (tx) => {
          const insertedRooms = await tx
            .insert(rooms)
            .values({ game, inviteCode, ownerId: user.id })
            .returning();
          const room = insertedRooms[0];
          if (!room) {
            throw new Error('Room insert returned no row');
          }

          const insertedMembers = await tx
            .insert(roomMembers)
            .values({ roomId: room.id, userId: user.id, role: 'owner' })
            .returning();
          const membership = insertedMembers[0];
          if (!membership) {
            throw new Error('Room member insert returned no row');
          }

          return {
            room: {
              id: room.id,
              game: room.game,
              inviteCode: room.inviteCode,
              createdAt: room.createdAt,
            },
            member: {
              userId: user.id,
              name: user.name,
              role: membership.role,
              joinedAt: membership.joinedAt,
            },
          };
        });
      } catch (error) {
        // The only unique constraint in this transaction is the invite code, so a collision
        // means "try another code"; anything else is a real failure.
        if (!isUniqueViolation(error) || attempt === MAX_INVITE_CODE_ATTEMPTS) {
          throw error;
        }
      }
    }

    throw new Error('Could not generate a unique invite code');
  }

  private async loadRoom(userId: string, roomId: string): Promise<Room> {
    const found = await this.db
      .select({ room: rooms, role: roomMembers.role })
      .from(rooms)
      .innerJoin(roomMembers, and(eq(roomMembers.roomId, rooms.id), eq(roomMembers.userId, userId)))
      .where(eq(rooms.id, roomId))
      .limit(1);
    const row = found[0];
    if (!row) {
      throw roomNotFound();
    }

    const members = await this.loadMembers(roomId);

    return toRoom(row.room, members, row.role);
  }

  private async loadMembers(roomId: string): Promise<readonly RoomMemberRecord[]> {
    return this.db
      .select({
        userId: roomMembers.userId,
        name: users.name,
        role: roomMembers.role,
        joinedAt: roomMembers.joinedAt,
      })
      .from(roomMembers)
      .innerJoin(users, eq(roomMembers.userId, users.id))
      .where(eq(roomMembers.roomId, roomId));
  }

  private async findMembership(roomId: string, userId: string): Promise<RoomRole | null> {
    const found = await this.db
      .select({ role: roomMembers.role })
      .from(roomMembers)
      .where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, userId)))
      .limit(1);

    return found[0]?.role ?? null;
  }
}

function throwIfDenied(denial: RoomActionError | null): void {
  if (denial) {
    throw deniedError(denial);
  }
}

function deniedError(denial: RoomActionError): Error {
  switch (denial) {
    case 'ERR_OWNER_CANNOT_LEAVE':
      return new ConflictException({
        code: ERR_OWNER_CANNOT_LEAVE,
        message: 'Room owner cannot leave the room',
      });
    case 'ERR_ROOM_FORBIDDEN':
      return new ForbiddenException({
        code: ERR_ROOM_FORBIDDEN,
        message: 'Only the room owner can perform this action',
      });
    case 'ERR_MEMBER_NOT_FOUND':
      return new NotFoundException({
        code: ERR_MEMBER_NOT_FOUND,
        message: 'Room member not found',
      });
    case 'ERR_CANNOT_KICK_OWNER':
      return new ConflictException({
        code: ERR_CANNOT_KICK_OWNER,
        message: 'Room owner cannot be kicked',
      });
  }
}

function roomNotFound(): NotFoundException {
  return new NotFoundException({ code: ERR_ROOM_NOT_FOUND, message: 'Room not found' });
}

function invalidInviteCode(): NotFoundException {
  return new NotFoundException({
    code: ERR_INVALID_INVITE_CODE,
    message: 'Invalid invite code',
  });
}

function alreadyMember(): ConflictException {
  return new ConflictException({
    code: ERR_ALREADY_MEMBER,
    message: 'Already a member of this room',
  });
}

/** `23505` is Postgres `unique_violation`; pg surfaces it as `code` on the thrown error. */
function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505'
  );
}
