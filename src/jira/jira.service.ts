import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { DeploymentsService } from '../deployments/deployments.service.js';
import { GitService } from '../git/git.service.js';
import type { Commit, PullRequest } from '../git/git.schemas.js';
import { dropShipped, prNumber } from '../releases/release-rules.js';
import {
  CANCELLED,
  jiraVersionName,
  RELEASED,
  takesVersion,
  ticketKeys,
  ticketState,
  ticketUrl,
} from './jira-rules.js';
import { PURCHASE_PATH, versionOf } from '../releases/releases.schemas.js';
import { JiraClient } from './jira.client.js';
import type { JiraIssue, JiraTicket, JiraTickets, JiraVersion } from './jira.schemas.js';

interface Collected {
  version: string;
  /** In the order of the commits that name them; issue is null when Jira doesn't know the key. */
  entries: { key: string; issue: JiraIssue | null }[];
  commitsWithoutTicket: Commit[];
}

@Injectable()
export class JiraService {
  /** PR number → its branch and title, which don't change once merged. Only found PRs stay cached. */
  private readonly pullRequests = new Map<string, Promise<PullRequest | null>>();

  constructor(
    private readonly git: GitService,
    private readonly deployments: DeploymentsService,
    private readonly jira: JiraClient,
  ) {}

  async tickets(base: string, head: string): Promise<JiraTickets> {
    if (!this.jira.configured) return { configured: false };
    const { version, entries, commitsWithoutTicket } = await this.collect(base, head);
    return {
      configured: true,
      version,
      tickets: entries.map(({ key, issue }) => toTicket(key, issue, version)),
      commitsWithoutTicket,
    };
  }

  /**
   * Gives the tickets of the prod release the version and moves them to Released; then, per project whose tickets
   * all went through, marks the version released. Safe to run again: what is done is left alone.
   */
  async release(base: string, head: string): Promise<JiraTickets> {
    if (!this.jira.configured) {
      throw new BadRequestException('Jira non configuré : ajoutez JIRA_EMAIL et JIRA_API_TOKEN');
    }
    // The page asks; the runs decide: only what prod runs now, against what it ran before.
    const { prod } = await this.deployments.overview();
    const deployed = prod.deployed?.headBranch ?? null;
    if (head !== deployed || base !== prod.previous) {
      const name = (branch: string | null): string => (branch ? versionOf(branch) : 'inconnue');
      throw new ConflictException(
        `Seule la version en prod peut passer en Released (prod : ${name(deployed)}, précédente : ${name(prod.previous)})`,
      );
    }

    const { version, entries, commitsWithoutTicket } = await this.collect(base, head);
    const tickets = new Map(entries.map(({ key, issue }) => [key, toTicket(key, issue, version)]));
    const found = entries.flatMap(({ issue }) => (issue ? [issue] : []));
    const withVersion = found.filter(takesVersion);
    const statusOnly = found.filter((issue) => !takesVersion(issue) && ticketState(issue, version) === 'todo');
    const results = await Promise.all([
      withVersion[0] ? this.releaseInProject(withVersion[0].projectId, version, withVersion) : [],
      Promise.all(statusOnly.map((issue) => this.releaseIssue(issue, version))),
    ]);
    for (const ticket of results.flat()) tickets.set(ticket.key, ticket);
    return { configured: true, version, tickets: [...tickets.values()], commitsWithoutTicket };
  }

  /**
   * The project's tickets still to do, then its version: marked released once every ticket of the project is done,
   * including on a later run when that failed before. A failure stays on the tickets; the other projects go on.
   */
  private async releaseInProject(projectId: string, version: string, issues: JiraIssue[]): Promise<JiraTicket[]> {
    const todo = issues.filter((issue) => ticketState(issue, version) === 'todo');
    let jiraVersion: JiraVersion;
    try {
      jiraVersion = await this.projectVersion(projectId, version);
    } catch (error) {
      return todo.map((issue) => ({ ...toTicket(issue.key, issue, version), error: errorMessage(error) }));
    }
    const released = await Promise.all(todo.map((issue) => this.releaseIssue(issue, version)));
    if (jiraVersion.released || released.some((ticket) => ticket.state !== 'done')) return released;
    try {
      await this.jira.releaseVersion(jiraVersion.id, today());
      return released;
    } catch (error) {
      const message = `Version ${version} non marquée livrée : ${errorMessage(error)}`;
      const done = issues
        .filter((issue) => ticketState(issue, version) === 'done')
        .map((issue) => toTicket(issue.key, issue, version));
      return [...done, ...released].map((ticket) => ({ ...ticket, error: message }));
    }
  }

  /** The project's version, created when missing. */
  private async projectVersion(projectId: string, name: string): Promise<JiraVersion> {
    const find = async () => (await this.jira.versions(projectId)).find((version) => version.name === name);
    const existing = await find();
    if (existing) return existing;
    try {
      return await this.jira.createVersion(projectId, name);
    } catch (error) {
      // Another page may have just created it.
      const created = await find();
      if (created) return created;
      throw error;
    }
  }

  /**
   * Moves the ticket to Released, unless it is Annulé, then adds the version in DEP: the version says Kourier is done
   * with it. A failure stays on the ticket, which the next run tries again.
   */
  private async releaseIssue(issue: JiraIssue, version: string): Promise<JiraTicket> {
    try {
      let status = issue.status;
      if (status !== RELEASED && status !== CANCELLED) {
        const transition = (await this.jira.transitions(issue.key)).find(({ to }) => to === RELEASED);
        if (!transition) throw new Error(`Transition vers Released impossible depuis ${status}`);
        await this.jira.transition(issue.key, transition.id);
        status = RELEASED;
      }
      if (!takesVersion(issue)) return toTicket(issue.key, { ...issue, status }, version);
      await this.jira.addFixVersion(issue.key, version);
      return toTicket(issue.key, { ...issue, status, fixVersions: [...issue.fixVersions, version] }, version);
    } catch (error) {
      return { ...toTicket(issue.key, issue, version), error: errorMessage(error) };
    }
  }

  /**
   * The commits `head` adds to `base` that touch the purchase service, and the Jira issues they name.
   * The release branch also carries the rest of main; those commits are not deployed on this ECS.
   */
  private async collect(base: string, head: string): Promise<Collected> {
    await this.jira.checkAuth();
    const purchase = [PURCHASE_PATH];
    const [added, removed] = await Promise.all([
      this.git.commitsBetween(`origin/${base}`, `origin/${head}`, purchase),
      this.git.commitsBetween(`origin/${head}`, `origin/${base}`, purchase),
    ]);
    const commits = dropShipped(added, removed);
    const keysByCommit = await Promise.all(commits.map((commit) => this.commitKeys(commit)));
    const keys = [...new Set(keysByCommit.flat())];
    const issues = await Promise.all(keys.map((key) => this.jira.issue(key)));
    return {
      version: jiraVersionName(head),
      entries: keys.map((key, i) => ({ key, issue: issues[i] ?? null })),
      commitsWithoutTicket: commits.filter((_, i) => keysByCommit[i]?.length === 0),
    };
  }

  /** Read from the commit, then from its PR's branch and title. Never the PR's description. */
  private async commitKeys(commit: Commit): Promise<string[]> {
    const number = prNumber(commit.subject);
    const pr = number ? await this.pullRequest(number) : null;
    return ticketKeys(commit.subject, commit.body, pr?.headRefName ?? '', pr?.title ?? '');
  }

  private pullRequest(number: string): Promise<PullRequest | null> {
    let pr = this.pullRequests.get(number);
    if (!pr) {
      // A failed lookup (gh offline, unknown number) is retried next time rather than hiding a ticket for good.
      pr = this.git.pullRequest(number).catch(() => {
        this.pullRequests.delete(number);
        return null;
      });
      this.pullRequests.set(number, pr);
    }
    return pr;
  }
}

function toTicket(key: string, issue: JiraIssue | null, version: string): JiraTicket {
  const url = ticketUrl(key);
  if (!issue) return { key, url, summary: null, status: null, state: 'not-found' };
  return { key, url, summary: issue.summary, status: issue.status, state: ticketState(issue, version) };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Today in local time, as Jira wants it: YYYY-MM-DD (the sv-SE format). */
function today(): string {
  return new Date().toLocaleDateString('sv-SE');
}
