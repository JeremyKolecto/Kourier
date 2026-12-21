import { versionOf } from '../releases/releases.schemas.js';

export const JIRA_SITE = 'https://kolecto-ca.atlassian.net';

/** Jira statuses, as named in the DEP workflow. */
export const RELEASED = 'Released';
export const CANCELLED = 'Annulé';
/** Where a ticket waits for its release. */
export const READY = 'Terminé / Next release';

// Upper case only: DEP-XXX placeholders and words like utf-8 don't match.
const TICKET_KEY = /\b[A-Z][A-Z0-9]+-\d+\b/g;

/** The Jira keys in `texts`, once each, in order of first appearance. */
export function ticketKeys(...texts: string[]): string[] {
  return [...new Set(texts.flatMap((text) => text.match(TICKET_KEY) ?? []))];
}

/** The Jira version of a release branch: `purchase-X.Y.Z`. */
export function jiraVersionName(branch: string): string {
  return `purchase-${versionOf(branch)}`;
}

export function ticketUrl(key: string): string {
  return `${JIRA_SITE}/browse/${key}`;
}

/** The only project whose tickets get the version. The others (BUG…) have none: only their status changes. */
export const VERSIONED_PROJECT = 'DEP';

export function takesVersion(issue: { projectKey: string }): boolean {
  return issue.projectKey === VERSIONED_PROJECT;
}

/**
 * done: nothing left to do; todo: Kourier moves it; skipped: Kourier leaves it where it is.
 * DEP: Kourier adds the version last, once the ticket is Released (or Annulé). A ticket people move out of Released
 * afterwards keeps its version, and Kourier leaves it alone.
 * Other projects have no version to mark what Kourier did, so it only moves the tickets that wait for a release: a
 * ticket reopened after its release is skipped, not moved back.
 */
export function ticketState(
  issue: { projectKey: string; status: string; fixVersions: string[] },
  version: string,
): 'done' | 'todo' | 'skipped' {
  if (takesVersion(issue)) return issue.fixVersions.includes(version) ? 'done' : 'todo';
  if (issue.status === RELEASED || issue.status === CANCELLED) return 'done';
  return issue.status === READY ? 'todo' : 'skipped';
}
