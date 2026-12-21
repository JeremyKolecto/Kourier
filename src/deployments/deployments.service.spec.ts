import { BadRequestException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DeploymentsService } from './deployments.service.js';
import { GitService } from '../git/git.service.js';
import type { GhRun } from './deployments.schemas.js';

const run = (displayTitle: string, headBranch: string, conclusion: string): GhRun => ({
  databaseId: 1,
  displayTitle,
  headBranch,
  status: 'completed',
  conclusion,
  url: 'u',
  createdAt: '2026-12-01T00:00:00Z',
});
const branch = 'release/purchase/1.11.2';
const dispatch = (env: string) => [
  'workflow',
  'run',
  'workflow-deploy-ecs-service.yml',
  '--ref',
  branch,
  '-f',
  'service_path=services/purchase',
  '-f',
  `deployment_environment=${env}`,
];

describe('DeploymentsService', () => {
  const repo = { gh: vi.fn<GitService['gh']>() } satisfies Pick<GitService, 'gh'>;
  let service: DeploymentsService;

  beforeEach(async () => {
    vi.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [DeploymentsService, { provide: GitService, useValue: repo }],
    }).compile();
    service = moduleRef.get(DeploymentsService);
  });

  it('overview gives, per env, the newest successful purchase run and the newest one', async () => {
    repo.gh.mockResolvedValue(
      JSON.stringify([
        run('Trigger CD: services/purchase → prod', 'release/purchase/1.11.2', 'failure'),
        run('Trigger CD: services/sales → prod', 'release/sales/1.22.0', 'success'),
        run('Trigger CD: services/purchase → staging', 'release/purchase/1.11.2', 'success'),
        run('Trigger CD: services/purchase → prod', 'release/purchase/1.11.1', 'success'),
      ]),
    );
    const overview = await service.overview();
    expect(overview.prod.deployed?.headBranch).toBe('release/purchase/1.11.1');
    expect(overview.prod.latest?.conclusion).toBe('failure');
    expect(overview.staging.deployed?.headBranch).toBe('release/purchase/1.11.2');
    expect(overview.staging.latest).toBe(overview.staging.deployed);
    expect(overview.runs.map((r) => r.headBranch)).not.toContain('release/sales/1.22.0');
    expect(overview.runs.map((r) => r.env)).toEqual(['prod', 'staging', 'prod']);
  });

  it('overview lists the 10 newest staging and prod runs, without dev ones', async () => {
    const dev = run('Trigger CD: services/purchase → dev', 'main', 'success');
    const staging = run('Trigger CD: services/purchase → staging', branch, 'success');
    repo.gh.mockResolvedValue(JSON.stringify([...Array<GhRun>(12).fill(dev), ...Array<GhRun>(12).fill(staging)]));
    const { runs } = await service.overview();
    expect(runs).toHaveLength(10);
    expect(runs.map((r) => r.env)).toEqual(Array(10).fill('staging'));
  });

  it('overview has no run before the first deploy', async () => {
    repo.gh.mockResolvedValue('[]');
    expect(await service.overview()).toEqual({
      prod: { deployed: null, latest: null, previous: null },
      staging: { deployed: null, latest: null, previous: null },
      runs: [],
    });
  });

  it('overview gives the branch each env ran before the deployed one', async () => {
    repo.gh.mockResolvedValue(
      JSON.stringify([
        run('Trigger CD: services/purchase → prod', 'release/purchase/1.12.0', 'success'),
        run('Trigger CD: services/purchase → prod', 'release/purchase/1.12.0', 'success'), // redeploy
        run('Trigger CD: services/purchase → prod', 'release/purchase/1.11.2', 'failure'),
        run('Trigger CD: services/purchase → prod', 'release/purchase/1.11.1', 'success'),
        run('Trigger CD: services/purchase → staging', 'release/purchase/1.12.0', 'success'),
      ]),
    );
    const overview = await service.overview();
    expect(overview.prod.previous).toBe('release/purchase/1.11.1');
    expect(overview.staging.previous).toBe(null);
  });

  it('deploys to staging without confirmation', async () => {
    repo.gh.mockResolvedValue('');
    await service.deploy({ branch, env: 'staging' });
    expect(repo.gh).toHaveBeenCalledWith(dispatch('staging'));
  });

  it('deploys to prod once the version is retyped', async () => {
    repo.gh.mockResolvedValue('');
    await service.deploy({ branch, env: 'prod', confirm: '1.11.2' });
    expect(repo.gh).toHaveBeenCalledWith(dispatch('prod'));
  });

  it('refuses a prod deploy without the retyped version', async () => {
    await expect(service.deploy({ branch, env: 'prod' })).rejects.toThrow(BadRequestException);
    await expect(service.deploy({ branch, env: 'prod', confirm: '1.11.1' })).rejects.toThrow(
      'Confirmation requise : retapez la version 1.11.2',
    );
    expect(repo.gh).not.toHaveBeenCalled();
  });
});
