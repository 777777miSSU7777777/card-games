import { z } from 'zod';

const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(255));

export const registerSchema = z.object({
  inviteCode: z.string().trim().min(1).max(64),
  email: emailSchema,
  nickname: z.string().trim().min(3).max(32),
  password: z.string().min(10).max(128),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
