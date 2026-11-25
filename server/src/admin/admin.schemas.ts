import { z } from 'zod';

export const createInvitesSchema = z.object({
  count: z.coerce.number().int().min(1).max(20).default(1),
});

export type CreateInvitesInput = z.infer<typeof createInvitesSchema>;
