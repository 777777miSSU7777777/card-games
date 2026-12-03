import { z } from 'zod';
import { MAX_HANDS_PER_PLAYER } from './blackjack.types.js';

/** First WS frame payload; the token is the raw bearer token and is never put in a URL. */
export const blackjackAuthDataSchema = z.object({
  token: z.string().min(1),
  roomId: z.uuid(),
});

export type BlackjackAuthData = z.infer<typeof blackjackAuthDataSchema>;

/** `set_dealer` payload: the id of a room member to select as the dealer-player. */
export const blackjackSetDealerDataSchema = z.object({
  userId: z.uuid(),
});

export type BlackjackSetDealerData = z.infer<typeof blackjackSetDealerDataSchema>;

/** `set_ready` payload: the caller's readiness for the next round. */
export const blackjackSetReadyDataSchema = z.object({
  ready: z.boolean(),
});

export type BlackjackSetReadyData = z.infer<typeof blackjackSetReadyDataSchema>;

/** `set_hands` payload: how many hands the caller wants to play in the next round. */
export const blackjackSetHandsDataSchema = z.object({
  hands: z.number().int().min(0).max(MAX_HANDS_PER_PLAYER),
});

export type BlackjackSetHandsData = z.infer<typeof blackjackSetHandsDataSchema>;
