import { Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appConfig } from '../config.js';
import { pullRequestSchema } from './git.schemas.js';
import type { Commit, PullRequest } from './git.schemas.js';

const LOG_FORMAT = '--format=%H%x1f%s%x1f%as%x1f%b%x1e';

const VIA_GH = [
  '-c',
  'url.https://github.com/.insteadOf=git@github.com:',
  '-c',
  'url.https://github.com/.insteadOf=ssh://git@github.com/',
  '-c',
  'credential.helper=',
  '-c',
  'credential.helper=!gh auth git-credential',
];

@Injectable()
export class GitService {
  private fetchInProgress: Promise<void> | undefined;

  constructor(
    @Inject(appConfig.KEY)
    private readonly config: ConfigType<typeof appConfig>,
  ) {}

  fetch(): Promise<void> {
    this.fetchInProgress ??= this.git([...VIA_GH, 'fetch', 'origin', '--prune', '--quiet'])
      .then(() => undefined)
      .finally(() => {
        this.fetchInProgress = undefined;
      });
    return this.fetchInProgress;
  }

  async push(worktree: string, branch: string): Promise<void> {
    await this.git([...VIA_GH, 'push', '--quiet', 'origin', branch], worktree);
  }

  async remoteBranches(prefix: string): Promise<string[]> {
    const names = await this.git(['for-each-ref', '--format=%(refname:lstrip=3)', `refs/remotes/origin/${prefix}`]);
    return names.split('\n').filter(Boolean);
  }

  async branchExists(branch: string): Promise<boolean> {
    const [local, remote] = await Promise.all([
      this.refExists(`refs/heads/${branch}`),
      this.refExists(`refs/remotes/origin/${branch}`),
    ]);
    return local || remote;
  }

  async commitsBetween(from: string, to: string, paths: readonly string[] = []): Promise<Commit[]> {
    const scope = paths.length > 0 ? ['--', ...paths] : [];
    return parseLog(await this.git(['log', LOG_FORMAT, `${from}..${to}`, ...scope]));
  }

  async commitsToPick({ from, into, paths }: { from: string; into: string; paths: string[] }): Promise<Commit[]> {
    const log = await this.git([
      'log',
      LOG_FORMAT,
      '--no-merges',
      '--cherry-pick',
      '--right-only',
      '--reverse',
      `${into}...${from}`,
      '--',
      ...paths,
    ]);
    return parseLog(log);
  }

  async commit(sha: string): Promise<Commit> {
    const [commit] = parseLog(await this.git(['show', '--no-patch', LOG_FORMAT, sha]));
    if (!commit) throw new InternalServerErrorException(`git show ${sha} n'a renvoyé aucun commit`);
    return commit;
  }

  async shasInOrder(from: string, to: string): Promise<string[]> {
    const shas = await this.git(['rev-list', '--topo-order', '--reverse', `${from}..${to}`]);
    return shas.split('\n').filter(Boolean);
  }

  async addWorktree(branch: string, start: string): Promise<string> {
    const worktree = join(tmpdir(), `kourier-${randomUUID()}`);
    await this.git(['worktree', 'add', '--quiet', '-b', branch, worktree, start]);
    return worktree;
  }

  async removeWorktree(worktree: string, branch: string): Promise<void> {
    await this.git(['worktree', 'remove', '--force', worktree]).catch(() => undefined);
    await this.git(['branch', '-D', branch]).catch(() => undefined);
  }

  async cherryPick(worktree: string, sha: string): Promise<void> {
    await this.git(['-c', 'advice.mergeConflict=false', 'cherry-pick', '-x', sha], worktree);
  }

  async conflictedFiles(worktree: string): Promise<string[]> {
    const files = await this.git(['diff', '--name-only', '--diff-filter=U'], worktree);
    return files.split('\n').filter(Boolean);
  }

  async abortCherryPick(worktree: string): Promise<void> {
    await this.git(['cherry-pick', '--abort'], worktree).catch(() => undefined);
  }

  /** A PR's branch and title: the Jira key is usually in the branch name. */
  async pullRequest(number: string): Promise<PullRequest> {
    return pullRequestSchema.parse(JSON.parse(await this.gh(['pr', 'view', number, '--json', 'headRefName,title'])));
  }

  gh(args: string[]): Promise<string> {
    return run('gh', args, this.config.KOLECTO_DIR);
  }

  private refExists(ref: string): Promise<boolean> {
    return this.git(['rev-parse', '--verify', '--quiet', ref]).then(
      () => true,
      () => false,
    );
  }

  private git(args: string[], cwd = this.config.KOLECTO_DIR): Promise<string> {
    return run('git', args, cwd);
  }
}

export function parseLog(output: string): Commit[] {
  return output
    .split('\x1e')
    .map((record) => record.trim())
    .filter(Boolean)
    .map((record) => {
      const [sha = '', subject = '', date = '', body = ''] = record.split('\x1f');
      return { sha, subject, date, body: body.trim() };
    });
}

export function run(command: string, args: string[], cwd: string): Promise<string> {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  delete env.GITHUB_TOKEN;
  delete env.GH_TOKEN;
  return new Promise((resolve, reject) => {
    execFile(command, args, { cwd, env, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (!error) return resolve(stdout);
      const message = stderr.trim() || stdout.trim() || `${command} (${cwd}) : ${error.message}`;
      reject(new InternalServerErrorException(message));
    });
  });
}
