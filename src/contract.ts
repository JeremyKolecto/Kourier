import { oc } from '@orpc/contract';
import { z } from 'zod';
import { deploymentsOverviewSchema, deploySchema } from './deployments/deployments.schemas.js';
import { commitSchema } from './git/git.schemas.js';
import { jiraTicketsSchema } from './jira/jira.schemas.js';
import {
  bumpSchema,
  createReleaseOutcomeSchema,
  createReleaseSchema,
  diffQuerySchema,
  pendingQuerySchema,
  releaseDiffSchema,
} from './releases/releases.schemas.js';

/** What the page shows on load: deployed branches, latest runs, release branches and the next version per bump. */
export const appStateSchema = deploymentsOverviewSchema.extend({
  releases: z.array(z.string()),
  nextVersions: z.record(bumpSchema, z.string()),
});
export type AppState = z.infer<typeof appStateSchema>;

/** Every error answers with Nest's body; a validation error has one message per issue. */
export const errorBodySchema = z.object({
  statusCode: z.number(),
  message: z.union([z.string(), z.array(z.string())]),
});

/**
 * The HTTP API, route by route: method, path, input and output.
 * Nest implements it with @Implement and the web app's client is typed from it, so both sides agree by construction.
 * The web app imports this file: keep it to zod schemas, no Nest code.
 */
export const contract = {
  state: oc.route({ method: 'GET', path: '/api/state' }).output(appStateSchema),

  /** Main's purchase commits that `base` doesn't ship yet, oldest first. */
  pending: oc.route({ method: 'GET', path: '/api/pending' }).input(pendingQuerySchema).output(z.array(commitSchema)),

  /** The commits `head` has and `base` doesn't, with GitHub's compare link. */
  diff: oc.route({ method: 'GET', path: '/api/diff' }).input(diffQuerySchema).output(releaseDiffSchema),

  /** Cuts the next release branch from `base` with the selected commits. 200 either way: the body says which. */
  createRelease: oc
    .route({ method: 'POST', path: '/api/releases' })
    .input(createReleaseSchema)
    .output(createReleaseOutcomeSchema),

  /** The Jira tickets of the commits `head` adds to `base`, against the version `head` gets in Jira. */
  jiraTickets: oc.route({ method: 'GET', path: '/api/jira/tickets' }).input(diffQuerySchema).output(jiraTicketsSchema),

  /** Gives the tickets of the prod release their version and moves them to Released. `head` must be prod's release. */
  jiraRelease: oc.route({ method: 'POST', path: '/api/jira/release' }).input(diffQuerySchema).output(jiraTicketsSchema),

  /** Starts the deploy workflow. 202: GitHub Actions runs it; the page follows it by polling `state`. */
  deploy: oc.route({ method: 'POST', path: '/api/deploy', successStatus: 202 }).input(deploySchema),
};
