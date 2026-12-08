import type { Commit } from '../git/git.schemas.js';
import { RELEASE_BRANCH } from './releases.schemas.js';
import type { Bump } from './releases.schemas.js';

type Version = [major: number, minor: number, patch: number];

const CHERRY_PICKED_FROM = /\(cherry picked from commit ([0-9a-f]{40})\)/g;

/** The PR number of a squash-merged commit: the last `(#NNN)` of its subject. */
export function prNumber(subject: string): string | null {
  const matches = [...subject.matchAll(/\(#(\d+)\)/g)];
  return matches.at(-1)?.[1] ?? null;
}

/** The commits a `git cherry-pick -x` copy was picked from, read from its `(cherry picked from commit …)` lines. */
export function pickedFrom(commit: Commit): string[] {
  return [...commit.body.matchAll(CHERRY_PICKED_FROM)].flatMap(([, sha]) => (sha ? [sha] : []));
}

/**
 * Drops the candidates `base` already ships: same PR number in a base subject, or the same commit, as is or as a `-x`
 * copy on either side (two releases cut from prod each carry their own copy).
 */
export function dropShipped(candidates: Commit[], base: Commit[]): Commit[] {
  const shippedPrs = new Set<string>();
  const shippedShas = new Set<string>();
  for (const commit of base) {
    const pr = prNumber(commit.subject);
    if (pr) shippedPrs.add(pr);
    for (const sha of [commit.sha, ...pickedFrom(commit)]) shippedShas.add(sha);
  }
  const isShipped = (commit: Commit): boolean => {
    const pr = prNumber(commit.subject);
    const sameCommit = [commit.sha, ...pickedFrom(commit)].some((sha) => shippedShas.has(sha));
    return sameCommit || (pr !== null && shippedPrs.has(pr));
  };
  return candidates.filter((commit) => !isShipped(commit));
}

export function parseVersion(branch: string): Version | null {
  const match = RELEASE_BRANCH.exec(branch);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

/** Release branches, highest version first; other names are dropped. */
export function sortReleaseBranches(branches: string[]): string[] {
  const versioned = branches.flatMap((branch) => {
    const version = parseVersion(branch);
    return version ? [{ branch, version }] : [];
  });
  versioned.sort((x, y) => compareVersions(y.version, x.version));
  return versioned.map(({ branch }) => branch);
}

/** The version after the highest release branch. */
export function nextVersion(branches: string[], bump: Bump): string {
  const [major, minor, patch] = highestVersion(branches);
  if (bump === 'major') return `${major + 1}.0.0`;
  if (bump === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

function highestVersion(branches: string[]): Version {
  let highest: Version = [0, 0, 0];
  for (const branch of branches) {
    const version = parseVersion(branch);
    if (version && compareVersions(version, highest) > 0) highest = version;
  }
  return highest;
}

// Numeric, not alphabetical: 1.11 comes after 1.9.
function compareVersions(x: Version, y: Version): number {
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}
