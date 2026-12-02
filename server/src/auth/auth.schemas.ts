import { z } from 'zod';

/** Request body of `POST /api/v1/auth/register`. */
export const registerBodySchema = z.object({
  name: z.string().trim().min(1).max(32),
});

/** Request body of `POST /api/v1/auth/login`. */
export const loginBodySchema = z.object({
  recoveryCode: z.string().trim().min(1).max(64),
});

export type RegisterBody = z.infer<typeof registerBodySchema>;
export type LoginBody = z.infer<typeof loginBodySchema>;
