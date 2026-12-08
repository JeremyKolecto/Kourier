import { tmpdir } from 'node:os';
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
