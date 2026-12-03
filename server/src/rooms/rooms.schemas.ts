import { z } from 'zod';
import { GAME_TYPES } from './rooms.types.js';

/** Request body of `POST /api/v1/rooms`. */
export const createRoomBodySchema = z.object({
  game: z.enum(GAME_TYPES),
});

/** Request body of `POST /api/v1/rooms/join`; the code is normalized by the service. */
export const joinRoomBodySchema = z.object({
  inviteCode: z.string().trim().min(1).max(64),
});

/** Path params of endpoints addressed by room id. */
export const roomIdParamsSchema = z.object({
  id: z.uuid(),
});

/** Path params of `DELETE /api/v1/rooms/:id/members/:userId`. */
export const roomMemberParamsSchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
});

/** First frame of the room WebSocket; the token is never put into the URL. */
export const roomSocketAuthDataSchema = z.object({
  token: z.string().min(1),
  roomId: z.uuid(),
});

export type CreateRoomBody = z.infer<typeof createRoomBodySchema>;
export type JoinRoomBody = z.infer<typeof joinRoomBodySchema>;
export type RoomIdParams = z.infer<typeof roomIdParamsSchema>;
export type RoomMemberParams = z.infer<typeof roomMemberParamsSchema>;
export type RoomSocketAuthData = z.infer<typeof roomSocketAuthDataSchema>;
