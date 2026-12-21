import { BadRequestException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { GitService } from '../git/git.service.js';
import { versionOf } from '../releases/releases.schemas.js';
import { deployEnvSchema, ghRunSchema } from './deployments.schemas.js';
import type { Deploy, DeployEnv, DeploymentsOverview, DeployRun, EnvDeploys } from './deployments.schemas.js';

const WORKFLOW = 'workflow-deploy-ecs-service.yml';
const RUN_TITLE_PREFIX = 'Trigger CD: services/purchase → ';
const RECENT_RUNS = 10;

@Injectable()
export class DeploymentsService {
  constructor(private readonly git: GitService) {}

  async overview(): Promise<DeploymentsOverview> {
    const runs = await this.purchaseRuns();
    return {
      prod: envDeploys(runs, 'prod'),
      staging: envDeploys(runs, 'staging'),
      runs: runs.filter((run) => deployEnvSchema.safeParse(run.env).success).slice(0, RECENT_RUNS),
    };
  }

  async deploy({ branch, env, confirm }: Deploy): Promise<void> {
    const version = versionOf(branch);
    if (env === 'prod' && confirm !== version) {
      throw new BadRequestException(`Confirmation requise : retapez la version ${version}`);
    }
    await this.git.gh([
      'workflow',
      'run',
      WORKFLOW,
      '--ref',
      branch,
      '-f',
      'service_path=services/purchase',
      '-f',
      `deployment_environment=${env}`,
    ]);
  }

  private async purchaseRuns(): Promise<DeployRun[]> {
    const output = await this.git.gh([
      'run',
      'list',
      '--workflow',
      WORKFLOW,
      '--limit',
      '300',
      '--json',
      Object.keys(ghRunSchema.shape).join(','),
    ]);
    const runs = z.array(ghRunSchema).parse(JSON.parse(output));
    return runs
      .filter((run) => run.displayTitle.startsWith(RUN_TITLE_PREFIX))
      .map((run) => ({ ...run, env: run.displayTitle.slice(RUN_TITLE_PREFIX.length) }));
  }
}

function envDeploys(runs: DeployRun[], env: DeployEnv): EnvDeploys {
  const successes = runs.filter((run) => run.env === env && run.conclusion === 'success');
  const deployed = successes[0] ?? null;
  return {
    deployed,
    latest: runs.find((run) => run.env === env) ?? null,
    previous: successes.find((run) => run.headBranch !== deployed?.headBranch)?.headBranch ?? null,
  };
}
