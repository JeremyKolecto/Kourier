import { z } from 'zod';
import { commitSchema } from '../git/git.schemas.js';

export const jiraTicketSchema = z.object({
  key: z.string(),
  url: z.string(),
  /** null when Jira doesn't know the key, or the account can't see it. */
  summary: z.string().nullable(),
  status: z.string().nullable(),
  state: z.enum(['done', 'todo', 'skipped', 'not-found']),
  /** Why the update left it to do. */
  error: z.string().optional(),
});
export type JiraTicket = z.infer<typeof jiraTicketSchema>;

/** The tickets of the commits a release adds, against the version it gets in Jira. */
export const jiraTicketsSchema = z.discriminatedUnion('configured', [
  z.object({ configured: z.literal(false) }),
  z.object({
    configured: z.literal(true),
    version: z.string(),
    tickets: z.array(jiraTicketSchema),
    commitsWithoutTicket: z.array(commitSchema),
  }),
]);
export type JiraTickets = z.infer<typeof jiraTicketsSchema>;

export interface JiraIssue {
  key: string;
  summary: string;
  status: string;
  fixVersions: string[];
  projectId: string;
  projectKey: string;
}

export interface JiraVersion {
  id: string;
  name: string;
  released: boolean;
}

export interface JiraTransition {
  id: string;
  /** The status it leads to. */
  to: string;
}
