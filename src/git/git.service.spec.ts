import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { GitService, parseLog, run } from './git.service.js';

describe('run', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('runs commands without GITHUB_TOKEN or GH_TOKEN', async () => {
    vi.stubEnv('GITHUB_TOKEN', 'ghp_packages_only');
    vi.stubEnv('GH_TOKEN', 'ghp_packages_only');

    const childEnv = await run('env', [], tmpdir());

    expect(childEnv).not.toMatch(/^(GITHUB_TOKEN|GH_TOKEN)=/m);
    expect(childEnv).toMatch(/^GIT_TERMINAL_PROMPT=0$/m);
  });
});

describe('parseLog', () => {
  it('splits LOG_FORMAT records', () => {
    const output = 'aaa\x1ffeat: x (#1)\x1f2026-12-01\x1fbody line\n\x1e\nbbb\x1ffix: y\x1f2026-12-02\x1f\x1e\n';
    expect(parseLog(output)).toEqual([
      { sha: 'aaa', subject: 'feat: x (#1)', date: '2026-12-01', body: 'body line' },
      { sha: 'bbb', subject: 'fix: y', date: '2026-12-02', body: '' },
    ]);
    expect(parseLog('')).toEqual([]);
  });
});

describe('GitService.commitsBetween', () => {
  it('keeps only the commits that touch the given paths', async () => {
    const repo = mkdtempSync(join(tmpdir(), 'kourier-git-'));
    const git = (...args: string[]): string =>
      execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 'test');
    git('config', 'user.email', 'test@example.com');
    git('config', 'commit.gpgsign', 'false');
    const write = (path: string, content: string): void => {
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), content);
    };

    write('services/purchase/a.txt', 'a\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'init purchase');
    const base = git('rev-parse', 'HEAD');
    write('services/billing/b.txt', 'b\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'feat(billing): OFP-1');
    write('services/purchase/a.txt', 'a2\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'feat(purchase): DEP-1');
    const head = git('rev-parse', 'HEAD');

    const service = new GitService({ KOLECTO_DIR: repo });
    const purchase = await service.commitsBetween(base, head, ['services/purchase']);
    const all = await service.commitsBetween(base, head);

    expect(purchase.map((commit) => commit.subject)).toEqual(['feat(purchase): DEP-1']);
    expect(all.map((commit) => commit.subject)).toEqual(['feat(purchase): DEP-1', 'feat(billing): OFP-1']);
  });
});

describe('GitService.fetch', () => {
  it('shares the fetch in progress', async () => {
    const git = new GitService({ KOLECTO_DIR: tmpdir() }); // not a repo: the fetch fails fast

    const first = git.fetch();
    expect(git.fetch()).toBe(first);
    await expect(first).rejects.toThrow();

    const next = git.fetch();
    expect(next).not.toBe(first);
    await expect(next).rejects.toThrow();
  });
});
