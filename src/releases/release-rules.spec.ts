import { dropShipped, nextVersion, parseVersion, pickedFrom, prNumber, sortReleaseBranches } from './release-rules.js';
import { versionOf } from './releases.schemas.js';
import type { Commit } from '../git/git.schemas.js';

const commit = (sha: string, subject: string, body = ''): Commit => ({
  sha,
  subject,
  date: '2026-12-01',
  body,
});

describe('commits', () => {
  it('prNumber reads the last (#NNN) of a subject', () => {
    expect(prNumber('feat(purchase): [DEP-1038] link (#23444)')).toBe('23444');
    expect(prNumber('feat(purchase): Grant select ACC-1012')).toBe(null);
  });

  it('pickedFrom reads the source shas of the -x lines', () => {
    const source = 'a'.repeat(40);
    const picked = { sha: 'b'.repeat(40), subject: 'feat: x (#1)', date: '2026-12-01', body: '' };
    expect(pickedFrom({ ...picked, body: `feat: x\n\n(cherry picked from commit ${source})` })).toEqual([source]);
    expect(pickedFrom(picked)).toEqual([]);
  });

  it('dropShipped removes commits in the base by PR number (subject) or -x source sha (body)', () => {
    const candidates = [
      commit('a'.repeat(40), 'feat: one (#1)'),
      commit('b'.repeat(40), 'feat: two'),
      commit('d'.repeat(40), 'feat: three (#3)'),
    ];
    const base = [
      commit('1'.repeat(40), 'feat: one adapted (#1)'),
      commit('2'.repeat(40), 'feat: two', `(cherry picked from commit ${'b'.repeat(40)})`),
      commit('3'.repeat(40), 'revert: something', 'Reverts (#3)'), // PR numbers in bodies do not count
    ];
    expect(dropShipped(candidates, base).map((c) => c.sha)).toEqual(['d'.repeat(40)]);
  });

  it('dropShipped removes a cherry-pick of a commit the base has, as is or cherry-picked, without a PR number', () => {
    const source = 'c'.repeat(40);
    const pickedIntoStaging = commit('e'.repeat(40), 'feat: no pr', `(cherry picked from commit ${source})`);
    const pickedIntoNewRelease = commit('f'.repeat(40), 'feat: no pr', `(cherry picked from commit ${source})`);
    expect(dropShipped([pickedIntoStaging], [pickedIntoNewRelease])).toEqual([]);
    expect(dropShipped([pickedIntoStaging], [commit(source, 'feat: no pr')])).toEqual([]);
  });
});

describe('versions', () => {
  it('parseVersion accepts only release/purchase/X.Y.Z', () => {
    expect(parseVersion('release/purchase/1.11.1')).toEqual([1, 11, 1]);
    expect(parseVersion('release/purchase/1.10.x')).toBe(null);
    expect(parseVersion('release/sales/1.2.3')).toBe(null);
  });

  it('nextVersion bumps the highest existing release, numerically', () => {
    const branches = [
      'release/purchase/1.9.3',
      'release/purchase/1.11.1',
      'release/purchase/1.10.5',
      'release/purchase/1.10.x',
    ];
    expect(nextVersion(branches, 'patch')).toBe('1.11.2');
    expect(nextVersion(branches, 'minor')).toBe('1.12.0');
    expect(nextVersion(branches, 'major')).toBe('2.0.0');
    expect(nextVersion([], 'patch')).toBe('0.0.1');
    expect(sortReleaseBranches(branches)).toEqual([
      'release/purchase/1.11.1',
      'release/purchase/1.10.5',
      'release/purchase/1.9.3',
    ]);
  });

  it('versionOf drops the release prefix', () => {
    expect(versionOf('release/purchase/1.11.2')).toBe('1.11.2');
  });

  it('versionOf keeps any other branch whole', () => {
    expect(versionOf('main')).toBe('main');
    expect(versionOf('tests/assigned-owner-on-inbound-invoice')).toBe('tests/assigned-owner-on-inbound-invoice');
  });
});
