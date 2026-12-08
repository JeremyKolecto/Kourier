import { z } from 'zod';

export const commitSchema = z.object({
  sha: z.string(),
  subject: z.string(),
  date: z.string(),
  body: z.string(),
});
export type Commit = z.infer<typeof commitSchema>;
