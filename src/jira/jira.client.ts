import { Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { z } from 'zod';
import { appConfig } from '../config.js';
import { JIRA_SITE } from './jira-rules.js';
import type { JiraIssue, JiraTransition, JiraVersion } from './jira.schemas.js';

const issueSchema = z.object({
  key: z.string(),
  fields: z.object({
    summary: z.string(),
    status: z.object({ name: z.string() }),
    fixVersions: z.array(z.object({ name: z.string() })),
    project: z.object({ id: z.string(), key: z.string() }),
  }),
});
const versionSchema = z.object({ id: z.string(), name: z.string(), released: z.boolean().default(false) });
const transitionsSchema = z.object({
  transitions: z.array(z.object({ id: z.string(), to: z.object({ name: z.string() }) })),
});
const errorBodySchema = z.object({
  errorMessages: z.array(z.string()).optional(),
  errors: z.record(z.string(), z.string()).optional(),
});

/** Jira Cloud's REST API v3, with the developer's own account (JIRA_EMAIL + JIRA_API_TOKEN). */
@Injectable()
export class JiraClient {
  constructor(
    @Inject(appConfig.KEY)
    private readonly config: ConfigType<typeof appConfig>,
  ) {}

  get configured(): boolean {
    return Boolean(this.config.JIRA_EMAIL && this.config.JIRA_API_TOKEN);
  }

  /**
   * Fails with Jira's message unless the token is accepted. Without it, a refused token can read as an anonymous
   * visitor, for whom every issue answers 404: the page would list them all as introuvable.
   */
  async checkAuth(): Promise<void> {
    await this.json('GET', '/myself');
  }

  /** null when Jira doesn't know the key, or the account can't see it. */
  async issue(key: string): Promise<JiraIssue | null> {
    const response = await this.call('GET', `/issue/${key}?fields=summary,status,fixVersions,project`);
    if (response.status === 404) return null;
    await assertOk(response);
    const { fields } = issueSchema.parse(await response.json());
    return {
      key,
      summary: fields.summary,
      status: fields.status.name,
      fixVersions: fields.fixVersions.map((version) => version.name),
      projectId: fields.project.id,
      projectKey: fields.project.key,
    };
  }

  async versions(projectId: string): Promise<JiraVersion[]> {
    return z.array(versionSchema).parse(await this.json('GET', `/project/${projectId}/versions`));
  }

  async createVersion(projectId: string, name: string): Promise<JiraVersion> {
    return versionSchema.parse(await this.json('POST', '/version', { name, projectId: Number(projectId) }));
  }

  async releaseVersion(id: string, releaseDate: string): Promise<void> {
    await this.json('PUT', `/version/${id}`, { released: true, releaseDate });
  }

  async addFixVersion(key: string, name: string): Promise<void> {
    await this.json('PUT', `/issue/${key}`, { update: { fixVersions: [{ add: { name } }] } });
  }

  async transitions(key: string): Promise<JiraTransition[]> {
    const { transitions } = transitionsSchema.parse(await this.json('GET', `/issue/${key}/transitions`));
    return transitions.map(({ id, to }) => ({ id, to: to.name }));
  }

  async transition(key: string, id: string): Promise<void> {
    await this.json('POST', `/issue/${key}/transitions`, { transition: { id } });
  }

  /** The response body, or null when there is none (204). */
  private async json(method: string, path: string, body?: unknown): Promise<unknown> {
    const response = await this.call(method, path, body);
    await assertOk(response);
    return response.status === 204 ? null : response.json();
  }

  private async call(method: string, path: string, body?: unknown): Promise<Response> {
    const { JIRA_EMAIL, JIRA_API_TOKEN } = this.config;
    const headers: Record<string, string> = {
      accept: 'application/json',
      authorization: `Basic ${Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString('base64')}`,
    };
    if (body !== undefined) headers['content-type'] = 'application/json';
    try {
      return await fetch(`${JIRA_SITE}/rest/api/3${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (error) {
      throw new InternalServerErrorException(
        `Jira injoignable : ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

/** Throws Jira's own messages, which the page shows, unless the response is a success. */
async function assertOk(response: Response): Promise<void> {
  if (response.ok) return;
  const body = errorBodySchema.safeParse(await response.json().catch(() => null));
  const messages = body.success ? [...(body.data.errorMessages ?? []), ...Object.values(body.data.errors ?? {})] : [];
  throw new InternalServerErrorException(`Jira ${response.status} : ${messages.join(' ; ') || response.statusText}`);
}
