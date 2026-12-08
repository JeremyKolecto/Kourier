import { registerAs } from '@nestjs/config';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

const envSchema = z.object({
  KOLECTO_DIR: z.string().min(1).default(join(homedir(), 'Developer/kolecto')),
});

export const appConfig = registerAs('config', () => envSchema.parse(process.env));
