import { z } from 'zod';
import { releaseBranchSchema } from '../releases/releases.schemas.js';

export const deployEnvSchema = z.enum(['staging', 'prod'], {
  error: 'Environnement invalide',
});
export type DeployEnv = z.infer<typeof deployEnvSchema>;

export const deploySchema = z.object({
  branch: releaseBranchSchema,
  env: deployEnvSchema,
  confirm: z.string().optional(),
});
export type Deploy = z.infer<typeof deploySchema>;

export const ghRunSchema = z.object({
  databaseId: z.number(),
  displayTitle: z.string(),
  headBranch: z.string(),
  status: z.string(),
  conclusion: z.string(),
  url: z.string(),
  createdAt: z.string(),
});
export type GhRun = z.infer<typeof ghRunSchema>;

export const deployRunSchema = ghRunSchema.extend({ env: z.string() });
export type DeployRun = z.infer<typeof deployRunSchema>;

export const envDeploysSchema = z.object({
  deployed: deployRunSchema.nullable(),
  latest: deployRunSchema.nullable(),
  previous: z.string().nullable(),
});
export type EnvDeploys = z.infer<typeof envDeploysSchema>;

export const deploymentsOverviewSchema = z.object({
  prod: envDeploysSchema,
  staging: envDeploysSchema,
  runs: z.array(deployRunSchema),
});
export type DeploymentsOverview = z.infer<typeof deploymentsOverviewSchema>;
