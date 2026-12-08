import { ConflictException, Injectable } from '@nestjs/common';
import type { AppState } from '../contract.js';
import { DeploymentsService } from '../deployments/deployments.service.js';
import { GitService } from '../git/git.service.js';
import type { Commit } from '../git/git.schemas.js';
import { dropShipped, nextVersion, sortReleaseBranches } from './release-rules.js';
import { RELEASE_PREFIX } from './releases.schemas.js';
import type { CreateRelease, CreateReleaseOutcome, ReleaseDiff } from './releases.schemas.js';

const PURCHASE = 'services/purchase';

interface CherryPickConflict {
  sha: string;
  message: string;
}

@Injectable()
export class ReleasesService {
  constructor(
    private readonly git: GitService,
    private readonly deployments: DeploymentsService,
  ) {}

  async state(): Promise<AppState> {
    await this.git.fetch();
    const [deployments, releases] = await Promise.all([this.deployments.overview(), this.releaseBranches()]);
    return {
      ...deployments,
      releases,
      nextVersions: {
        patch: nextVersion(releases, 'patch'),
        minor: nextVersion(releases, 'minor'),
        major: nextVersion(releases, 'major'),
      },
    };
  }

  pending(base: string): Promise<Commit[]> {
    return this.pendingTouching(base, [PURCHASE]);
  }

  async diff(base: string, head: string): Promise<ReleaseDiff> {
    return {
      commits: await this.git.commitsBetween(`origin/${base}`, `origin/${head}`),
      compareUrl: `https://github.com/kolecto/kolecto/compare/${base}...${head}`,
    };
  }

  async create(request: CreateRelease): Promise<CreateReleaseOutcome> {
    await this.git.fetch();
    const branch = RELEASE_PREFIX + nextVersion(await this.releaseBranches(), request.bump);
    if (await this.git.branchExists(branch)) {
      throw new ConflictException(`La branche ${branch} existe déjà`);
    }
    const worktree = await this.git.addWorktree(branch, `origin/${request.base}`);
    try {
      const conflict = await this.cherryPickAll(worktree, await this.inMainOrder(request.base, request.shas));
      if (conflict) return await this.reportConflict(worktree, request, conflict);
      await this.git.push(worktree, branch);
      return { ok: true, branch };
    } finally {
      await this.git.removeWorktree(worktree, branch);
    }
  }

  /** origin's release branches, highest version first. */
  private async releaseBranches(): Promise<string[]> {
    return sortReleaseBranches(await this.git.remoteBranches(RELEASE_PREFIX));
  }

  /** Main's commits on `paths` that `base` doesn't ship yet, oldest first. */
  private async pendingTouching(base: string, paths: string[]): Promise<Commit[]> {
    const [candidates, pickedIntoBase] = await Promise.all([
      this.git.commitsToPick({ from: 'origin/main', into: `origin/${base}`, paths }),
      this.git.commitsBetween('origin/main', `origin/${base}`),
    ]);
    return dropShipped(candidates, pickedIntoBase);
  }

  private async inMainOrder(base: string, shas: string[]): Promise<string[]> {
    const mainOrder = await this.git.shasInOrder(`origin/${base}`, 'origin/main');
    const inMain = mainOrder.filter((sha) => shas.includes(sha));
    const notInMain = shas.filter((sha) => !mainOrder.includes(sha));
    return [...inMain, ...notInMain];
  }

  /** The first commit that doesn't apply, or null once they all do. */
  private async cherryPickAll(worktree: string, shas: string[]): Promise<CherryPickConflict | null> {
    for (const sha of shas) {
      try {
        await this.git.cherryPick(worktree, sha);
      } catch (error) {
        return { sha, message: error instanceof Error ? error.message : String(error) };
      }
    }
    return null;
  }

  /** Aborts the cherry-pick and names the pending commits the blocking one likely needs. */
  private async reportConflict(
    worktree: string,
    request: CreateRelease,
    conflict: CherryPickConflict,
  ): Promise<CreateReleaseOutcome> {
    const files = await this.git.conflictedFiles(worktree);
    await this.git.abortCherryPick(worktree);
    return {
      ok: false,
      blocking: await this.git.commit(conflict.sha),
      files,
      suggestions: await this.missingCommits(request, conflict.sha, files),
      message: conflict.message,
    };
  }

  /**
   * Pending commits that touched the conflicting files before the blocking one, and are not selected.
   * Only purchase ones, the page's list: a shared file (a lockfile) is also touched by other services' commits.
   */
  private async missingCommits(request: CreateRelease, blockingSha: string, files: string[]): Promise<Commit[]> {
    if (files.length === 0) return [];
    const [touchingFiles, pending] = await Promise.all([
      this.pendingTouching(request.base, files),
      this.pending(request.base),
    ]);
    const blockingIndex = touchingFiles.findIndex((commit) => commit.sha === blockingSha);
    const before = blockingIndex === -1 ? touchingFiles : touchingFiles.slice(0, blockingIndex);
    return before.filter(
      (commit) => pending.some((listed) => listed.sha === commit.sha) && !request.shas.includes(commit.sha),
    );
  }
}
