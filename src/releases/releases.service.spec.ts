import { ConflictException } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { appConfig } from '../config.js';
import { DeploymentsService } from '../deployments/deployments.service.js';
import { GitService } from '../git/git.service.js';
import { ReleasesService } from './releases.service.js';

function gitIn(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

interface Fixture {
  repo: string;
  origin: string;
  A: string;
  B: string;
  C: string;
}

function makeFixture(): Fixture {
  const tmp = mkdtempSync(join(tmpdir(), 'kourier-test-'));
  const origin = join(tmp, 'origin.git');
  const repo = join(tmp, 'repo');
  gitIn(tmp, 'init', '-q', '--bare', '-b', 'main', origin);
  gitIn(tmp, 'clone', '-q', origin, repo);
  gitIn(repo, 'config', 'user.name', 'test');
  gitIn(repo, 'config', 'user.email', 'test@example.com');
  gitIn(repo, 'config', 'commit.gpgsign', 'false');

  const write = (path: string, content: string): void => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), content);
  };
  const commit = (message: string): string => {
    gitIn(repo, 'add', '-A');
    gitIn(repo, 'commit', '-q', '-m', message);
    return gitIn(repo, 'rev-parse', 'HEAD');
  };
  const pushAs = (branch: string): void => {
    gitIn(repo, 'push', '-q', 'origin', `HEAD:refs/heads/${branch}`);
  };

  write('services/purchase/shared.txt', 'line1\n');
  commit('init');
  pushAs('main');
  pushAs('release/purchase/1.0.0');

  write('services/purchase/a.txt', 'a\n');
  const A = commit('feat: a');
  write('services/purchase/shared.txt', 'line1-b\n');
  const B = commit('feat: b (#2)');
  write('services/purchase/shared.txt', 'line1-c\n');
  const C = commit('feat: c (#3)');
  write('packages/x.txt', 'x\n');
  commit('chore: other (#4)');
  pushAs('main');
  gitIn(repo, 'fetch', '-q', 'origin');

  gitIn(repo, 'checkout', '-q', '-b', 'r101', 'origin/release/purchase/1.0.0');
  write('services/purchase/a.txt', 'a-adapted\n');
  commit(`feat: a\n\n(cherry picked from commit ${A})`);
  write('services/purchase/shared.txt', 'line1-b-adapted\n');
  commit('feat: b adapted (#2)');
  pushAs('release/purchase/1.0.1');

  gitIn(repo, 'checkout', '-q', '-b', 'r099', 'origin/release/purchase/1.0.0');
  gitIn(repo, 'cherry-pick', A);
  pushAs('release/purchase/0.9.9');

  gitIn(repo, 'checkout', '-q', 'main');
  gitIn(repo, 'fetch', '-q', 'origin');
  return { repo, origin, A, B, C };
}

async function serviceFor(f: Fixture): Promise<ReleasesService> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      ReleasesService,
      DeploymentsService,
      GitService,
      {
        provide: appConfig.KEY,
        useValue: { KOLECTO_DIR: f.repo } satisfies ConfigType<typeof appConfig>,
      },
    ],
  }).compile();
  return moduleRef.get(ReleasesService);
}

describe('ReleasesService', () => {
  it('pending keeps only unshipped purchase commits', async () => {
    const f = makeFixture();
    const releases = await serviceFor(f);
    expect((await releases.pending('release/purchase/1.0.1')).map((c) => c.subject)).toEqual(['feat: c (#3)']);
  });

  it('create cherry-picks with -x in main order, pushes, cleans up', async () => {
    const f = makeFixture();
    const releases = await serviceFor(f);
    const res = await releases.create({
      base: 'release/purchase/1.0.0',
      bump: 'patch',
      shas: [f.B, f.A],
    });
    expect(res).toEqual({ ok: true, branch: 'release/purchase/1.0.2' });
    expect(gitIn(f.origin, 'log', '--format=%s', '--reverse', '-2', 'release/purchase/1.0.2').split('\n')).toEqual([
      'feat: a',
      'feat: b (#2)',
    ]);
    expect(gitIn(f.origin, 'log', '-1', '--format=%b', 'release/purchase/1.0.2')).toMatch(
      new RegExp(`cherry picked from commit ${f.B}`),
    );
    expect(gitIn(f.repo, 'branch', '--list', 'release/purchase/1.0.2')).toBe('');
    expect(gitIn(f.repo, 'worktree', 'list').split('\n')).toHaveLength(1);
  });

  it('create aborts on conflict and suggests the missing commit', async () => {
    const f = makeFixture();
    const releases = await serviceFor(f);
    const res = await releases.create({
      base: 'release/purchase/1.0.0',
      bump: 'patch',
      shas: [f.C],
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.blocking.sha).toBe(f.C);
    expect(res.files).toEqual(['services/purchase/shared.txt']);
    expect(res.suggestions.map((s) => s.sha)).toEqual([f.B]);
    expect(res.message).not.toMatch(/^hint:/m);
    expect(gitIn(f.origin, 'branch', '--list', 'release/purchase/1.0.2')).toBe('');
    expect(gitIn(f.repo, 'worktree', 'list').split('\n')).toHaveLength(1);
  });

  it('create suggests only pending purchase commits', async () => {
    const f = makeFixture();
    writeFileSync(join(f.repo, 'pnpm-lock.yaml'), 'lock-v1\n');
    gitIn(f.repo, 'add', '-A');
    gitIn(f.repo, 'commit', '-q', '-m', 'chore: sales deps (#5)');
    writeFileSync(join(f.repo, 'pnpm-lock.yaml'), 'lock-v2\n');
    writeFileSync(join(f.repo, 'services/purchase/e.txt'), 'e\n');
    gitIn(f.repo, 'add', '-A');
    gitIn(f.repo, 'commit', '-q', '-m', 'feat: e (#6)');
    const E = gitIn(f.repo, 'rev-parse', 'HEAD');
    gitIn(f.repo, 'push', '-q', 'origin', 'HEAD:main');
    const releases = await serviceFor(f);

    const res = await releases.create({ base: 'release/purchase/1.0.0', bump: 'patch', shas: [E] });

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.files).toEqual(['pnpm-lock.yaml']);
    expect(res.suggestions).toEqual([]);
  });

  it('create reports an empty cherry-pick as blocking', async () => {
    const f = makeFixture();
    const releases = await serviceFor(f);
    const res = await releases.create({
      base: 'release/purchase/0.9.9',
      bump: 'patch',
      shas: [f.A],
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.blocking.sha).toBe(f.A);
    expect(res.files).toEqual([]);
    expect(res.message).not.toBe('');
    expect(gitIn(f.origin, 'branch', '--list', 'release/purchase/1.0.2')).toBe('');
  });

  it('create refuses an existing branch (409) and keeps it', async () => {
    const f = makeFixture();
    const releases = await serviceFor(f);
    gitIn(f.repo, 'branch', 'release/purchase/1.0.2', 'origin/release/purchase/1.0.0');
    const attempt = releases.create({
      base: 'release/purchase/1.0.0',
      bump: 'patch',
      shas: [f.A],
    });
    await expect(attempt).rejects.toThrow(ConflictException);
    await expect(attempt).rejects.toThrow(/release\/purchase\/1\.0\.2/);
    expect(gitIn(f.repo, 'branch', '--list', 'release/purchase/1.0.2')).not.toBe('');
    expect(gitIn(f.origin, 'branch', '--list', 'release/purchase/1.0.2')).toBe('');
  });
});
