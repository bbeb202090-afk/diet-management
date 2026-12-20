import { z } from "zod";

export const sessionInputSchema = z
  .strictObject({
    timeZone: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

export type SessionInput = z.infer<typeof sessionInputSchema>;
