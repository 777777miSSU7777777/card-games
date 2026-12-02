import { z } from 'zod';

/** First WS frame payload; the token is the raw bearer token and is never put in a URL. */
export const blackjackAuthDataSchema = z.object({
  token: z.string().min(1),
  roomId: z.uuid(),
});

export type BlackjackAuthData = z.infer<typeof blackjackAuthDataSchema>;
