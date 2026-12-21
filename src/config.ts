import { registerAs } from '@nestjs/config';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

const envSchema = z.object({
  KOLECTO_DIR: z.string().min(1).default(join(homedir(), 'Developer/kolecto')),
  // Optional: without both, Kourier leaves Jira alone. An empty one counts as missing.
  JIRA_EMAIL: z.string().optional(),
  JIRA_API_TOKEN: z.string().optional(),
});

export const appConfig = registerAs('config', () => envSchema.parse(process.env));
