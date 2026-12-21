import { z } from 'zod';
import { commitSchema } from '../git/git.schemas.js';

export const RELEASE_PREFIX = 'release/purchase/';

/** The service this release deploys. Commits outside it are on the branch, and stay out of prod. */
export const PURCHASE_PATH = 'services/purchase';

export const RELEASE_BRANCH = /^release\/purchase\/(\d+)\.(\d+)\.(\d+)$/;

export const releaseBranchSchema = z.string().regex(RELEASE_BRANCH, 'Branche de release invalide');

export function versionOf(branch: string): string {
  return branch.startsWith(RELEASE_PREFIX) ? branch.slice(RELEASE_PREFIX.length) : branch;
}

export const bumpSchema = z.enum(['patch', 'minor', 'major'], {
  error: 'Niveau de version invalide',
});
export type Bump = z.infer<typeof bumpSchema>;

export const pendingQuerySchema = z.object({ base: releaseBranchSchema });

export const diffQuerySchema = z.object({
  base: releaseBranchSchema,
  head: releaseBranchSchema,
});

export const releaseDiffSchema = z.object({
  commits: z.array(commitSchema),
  compareUrl: z.string(),
});
export type ReleaseDiff = z.infer<typeof releaseDiffSchema>;

export const createReleaseSchema = z.object({
  base: releaseBranchSchema,
  bump: bumpSchema,
  shas: z.array(z.string().regex(/^[0-9a-f]{40}$/, 'Commit invalide')).min(1, 'Sélectionnez au moins un commit'),
});
export type CreateRelease = z.infer<typeof createReleaseSchema>;

export const createReleaseOutcomeSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), branch: z.string() }),
  z.object({
    ok: z.literal(false),
    blocking: commitSchema,
    files: z.array(z.string()),
    suggestions: z.array(commitSchema),
    message: z.string(),
  }),
]);
export type CreateReleaseOutcome = z.infer<typeof createReleaseOutcomeSchema>;
