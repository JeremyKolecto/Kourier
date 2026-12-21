import { ConflictException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DeploymentsService } from '../deployments/deployments.service.js';
import { GitService } from '../git/git.service.js';
import type { DeployRun } from '../deployments/deployments.schemas.js';
import type { Commit } from '../git/git.schemas.js';
import { PURCHASE_PATH } from '../releases/releases.schemas.js';
import { JiraClient } from './jira.client.js';
import type { JiraIssue } from './jira.schemas.js';
import { JiraService } from './jira.service.js';

const base = 'release/purchase/1.11.1';
const head = 'release/purchase/1.12.0';

const c = (sha: string, subject: string, body = ''): Commit => ({ sha, subject, date: '2026-12-01', body });
const prodRun: DeployRun = {
  databaseId: 1,
  displayTitle: 'Trigger CD: services/purchase → prod',
  headBranch: head,
  status: 'completed',
  conclusion: 'success',
  url: 'u',
  createdAt: '2026-12-08T10:00:00Z',
  env: 'prod',
};
const issue = (key: string, status: string, fixVersions: string[], projectId = '100'): JiraIssue => ({
  key,
  summary: `S ${key}`,
  status,
  fixVersions,
  projectId,
  projectKey: key.split('-')[0] ?? '',
});

describe('JiraService', () => {
  const git = {
    commitsBetween: vi.fn<GitService['commitsBetween']>(),
    pullRequest: vi.fn<GitService['pullRequest']>(),
  };
  const deployments = { overview: vi.fn<DeploymentsService['overview']>() };
  const jira = {
    configured: true,
    checkAuth: vi.fn<JiraClient['checkAuth']>(),
    issue: vi.fn<JiraClient['issue']>(),
    versions: vi.fn<JiraClient['versions']>(),
    createVersion: vi.fn<JiraClient['createVersion']>(),
    releaseVersion: vi.fn<JiraClient['releaseVersion']>(),
    addFixVersion: vi.fn<JiraClient['addFixVersion']>(),
    transitions: vi.fn<JiraClient['transitions']>(),
    transition: vi.fn<JiraClient['transition']>(),
  };
  let service: JiraService;

  /** head adds one commit per key: its subject carries the key. */
  function headAdds(...keys: string[]): void {
    git.commitsBetween.mockImplementation(async (_from, to) =>
      to === `origin/${head}` ? keys.map((key, i) => c(`sha${i}`, `feat: ${key} work`)) : [],
    );
  }

  beforeEach(async () => {
    vi.resetAllMocks();
    jira.configured = true;
    jira.checkAuth.mockResolvedValue();
    git.pullRequest.mockRejectedValue(new Error('no pull requests found'));
    const moduleRef = await Test.createTestingModule({
      providers: [
        JiraService,
        { provide: GitService, useValue: git },
        { provide: DeploymentsService, useValue: deployments },
        { provide: JiraClient, useValue: jira },
      ],
    }).compile();
    service = moduleRef.get(JiraService);
  });

  describe('tickets', () => {
    it('lists the tickets of the commits head adds, from commit messages and PR branches', async () => {
      git.commitsBetween.mockImplementation(async (_from, to) =>
        to === `origin/${head}`
          ? [
              c('a', 'feat(purchase): add can view (#23690)'),
              c('b', 'fix(purchase): circular deps (#23642)'),
              c('d', 'feat: [DEP-1] in title (#3)'),
              c('s', 'feat: shipped (#7)'),
            ]
          : [c('x', 'feat: shipped, adapted (#7)')],
      );
      const prs: Record<string, { headRefName: string; title: string }> = {
        '23690': { headRefName: 'DEP-1101/add-can-view-fusion', title: 'add can view' },
        '23642': { headRefName: 'DEP-XXX/fix-circular-deps', title: 'circular deps' },
        '3': { headRefName: 'feat/x', title: 'BUG-9 typo' },
      };
      git.pullRequest.mockImplementation(async (n) => prs[n] ?? Promise.reject(new Error('not found')));
      const issues: Record<string, JiraIssue> = {
        'DEP-1101': issue('DEP-1101', 'Terminé / Next release', []),
        'DEP-1': issue('DEP-1', 'Released', ['purchase-1.12.0']),
      };
      jira.issue.mockImplementation(async (key) => issues[key] ?? null);

      const result = await service.tickets(base, head);

      assert(result.configured);
      expect(result.version).toBe('purchase-1.12.0');
      expect(result.tickets.map((t) => [t.key, t.state])).toEqual([
        ['DEP-1101', 'todo'],
        ['DEP-1', 'done'],
        ['BUG-9', 'not-found'],
      ]);
      expect(result.tickets[0]).toEqual({
        key: 'DEP-1101',
        url: 'https://kolecto-ca.atlassian.net/browse/DEP-1101',
        summary: 'S DEP-1101',
        status: 'Terminé / Next release',
        state: 'todo',
      });
      expect(result.tickets[2]).toMatchObject({ summary: null, status: null });
      expect(result.commitsWithoutTicket.map((commit) => commit.sha)).toEqual(['b']);
    });

    it('still reads the commit message when gh cannot find its PR', async () => {
      git.commitsBetween.mockImplementation(async (_from, to) =>
        to === `origin/${head}` ? [c('a', 'feat: DEP-5 x (#999)')] : [],
      );
      jira.issue.mockResolvedValue(issue('DEP-5', 'Terminé / Next release', []));
      const result = await service.tickets(base, head);
      assert(result.configured);
      expect(result.tickets.map((t) => t.key)).toEqual(['DEP-5']);
    });

    it('asks gh about each PR once', async () => {
      git.commitsBetween.mockImplementation(async (_from, to) =>
        to === `origin/${head}` ? [c('a', 'feat: x (#1)')] : [],
      );
      git.pullRequest.mockResolvedValue({ headRefName: 'DEP-2/x', title: 'x' });
      jira.issue.mockResolvedValue(null);
      await service.tickets(base, head);
      await service.tickets(base, head);
      expect(git.pullRequest).toHaveBeenCalledTimes(1);
    });

    it("fails with Jira's message when the token is refused, rather than listing every ticket as introuvable", async () => {
      headAdds('DEP-1');
      jira.checkAuth.mockRejectedValue(new Error('Jira 401 : Client must be authenticated'));
      await expect(service.tickets(base, head)).rejects.toThrow('Jira 401 : Client must be authenticated');
      expect(jira.issue).not.toHaveBeenCalled();
    });

    it('asks git only for the commits that touch the purchase service', async () => {
      headAdds('DEP-1');
      jira.issue.mockResolvedValue(issue('DEP-1', 'Terminé / Next release', []));

      await service.tickets(base, head);

      expect(git.commitsBetween).toHaveBeenCalledWith(`origin/${base}`, `origin/${head}`, [PURCHASE_PATH]);
      expect(git.commitsBetween).toHaveBeenCalledWith(`origin/${head}`, `origin/${base}`, [PURCHASE_PATH]);
    });

    it('answers not configured without touching git', async () => {
      jira.configured = false;
      expect(await service.tickets(base, head)).toEqual({ configured: false });
      expect(git.commitsBetween).not.toHaveBeenCalled();
    });
  });

  describe('release', () => {
    const version = 'purchase-1.12.0';
    const issues = (...list: JiraIssue[]): void => {
      jira.issue.mockImplementation(async (key) => list.find((i) => i.key === key) ?? null);
    };

    beforeEach(() => {
      deployments.overview.mockResolvedValue({
        prod: { deployed: prodRun, latest: prodRun, previous: base },
        staging: { deployed: null, latest: null, previous: null },
        runs: [],
      });
      jira.transitions.mockResolvedValue([{ id: '31', to: 'Released' }]);
    });

    it('refuses anything but the prod release and the one before it', async () => {
      headAdds('DEP-1');
      await expect(service.release('release/purchase/1.11.0', head)).rejects.toThrow(ConflictException);
      await expect(service.release(base, 'release/purchase/1.12.1')).rejects.toThrow(ConflictException);
      expect(jira.addFixVersion).not.toHaveBeenCalled();
    });

    it('refuses when Jira is not configured', async () => {
      jira.configured = false;
      await expect(service.release(base, head)).rejects.toThrow(
        'Jira non configuré : ajoutez JIRA_EMAIL et JIRA_API_TOKEN',
      );
    });

    it('creates the version, adds it, moves to Released except Annulé, then releases the version', async () => {
      headAdds('DEP-1', 'DEP-2', 'DEP-3');
      issues(
        issue('DEP-1', 'Terminé / Next release', []),
        issue('DEP-2', 'Annulé', []),
        issue('DEP-3', 'Released', [version]),
      );
      jira.versions.mockResolvedValue([]);
      jira.createVersion.mockResolvedValue({ id: '10', name: version, released: false });

      const result = await service.release(base, head);

      expect(jira.createVersion).toHaveBeenCalledWith('100', version);
      // Tickets go in parallel: no order between them.
      expect(jira.addFixVersion.mock.calls.toSorted(([x], [y]) => x.localeCompare(y))).toEqual([
        ['DEP-1', version],
        ['DEP-2', version],
      ]);
      expect(jira.transition.mock.calls).toEqual([['DEP-1', '31']]);
      expect(jira.releaseVersion).toHaveBeenCalledWith('10', expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
      assert(result.configured);
      expect(result.tickets.map((t) => [t.key, t.state, t.status])).toEqual([
        ['DEP-1', 'done', 'Released'],
        ['DEP-2', 'done', 'Annulé'],
        ['DEP-3', 'done', 'Released'],
      ]);
    });

    it('reuses the version another page just created', async () => {
      headAdds('DEP-1');
      issues(issue('DEP-1', 'Terminé / Next release', []));
      jira.versions.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: '10', name: version, released: false }]);
      jira.createVersion.mockRejectedValue(new Error('Jira 400 : A version with this name already exists'));
      await service.release(base, head);
      expect(jira.addFixVersion).toHaveBeenCalledWith('DEP-1', version);
      expect(jira.releaseVersion).toHaveBeenCalledWith('10', expect.any(String));
    });

    it('reports a ticket it cannot move and keeps the version unreleased', async () => {
      headAdds('DEP-1', 'DEP-2');
      issues(issue('DEP-1', 'En cours', []), issue('DEP-2', 'Terminé / Next release', []));
      jira.versions.mockResolvedValue([{ id: '10', name: version, released: false }]);
      jira.transitions.mockImplementation(async (key) => (key === 'DEP-1' ? [] : [{ id: '31', to: 'Released' }]));

      const result = await service.release(base, head);

      assert(result.configured);
      expect(result.tickets).toEqual([
        expect.objectContaining({
          key: 'DEP-1',
          state: 'todo',
          error: 'Transition vers Released impossible depuis En cours',
        }),
        expect.objectContaining({ key: 'DEP-2', state: 'done' }),
      ]);
      expect(jira.releaseVersion).not.toHaveBeenCalled();
      // No version for it: the version means Kourier is done with the ticket, so the next load tries it again.
      expect(jira.addFixVersion.mock.calls).toEqual([['DEP-2', version]]);
    });

    it("leaves alone a ticket reopened after its release, and keeps the version's release date", async () => {
      headAdds('DEP-1');
      issues(issue('DEP-1', 'En cours', [version]));
      jira.versions.mockResolvedValue([{ id: '10', name: version, released: true }]);
      const result = await service.release(base, head);
      assert(result.configured);
      expect(result.tickets.map((t) => [t.key, t.state])).toEqual([['DEP-1', 'done']]);
      expect(jira.transition).not.toHaveBeenCalled();
      expect(jira.addFixVersion).not.toHaveBeenCalled();
      expect(jira.releaseVersion).not.toHaveBeenCalled();
    });

    it('marks released a version whose tickets are all done (a retry after a failed release)', async () => {
      headAdds('DEP-1');
      issues(issue('DEP-1', 'Released', [version]));
      jira.versions.mockResolvedValue([{ id: '10', name: version, released: false }]);
      await service.release(base, head);
      expect(jira.releaseVersion).toHaveBeenCalledWith('10', expect.any(String));
    });

    it('reports a version it cannot mark released on its tickets, and goes on with BUG', async () => {
      headAdds('DEP-1', 'BUG-5');
      issues(issue('DEP-1', 'Terminé / Next release', []), issue('BUG-5', 'Terminé / Next release', [], '200'));
      jira.versions.mockResolvedValue([{ id: '10', name: version, released: false }]);
      jira.releaseVersion.mockRejectedValue(new Error('Jira 403 : Permission refusée'));

      const result = await service.release(base, head);

      assert(result.configured);
      expect(result.tickets).toEqual([
        expect.objectContaining({
          key: 'DEP-1',
          state: 'done',
          error: expect.stringContaining('Jira 403 : Permission refusée'),
        }),
        expect.objectContaining({ key: 'BUG-5', state: 'done', status: 'Released' }),
      ]);
      expect(result.tickets[1]?.error).toBeUndefined();
    });

    it('moves a BUG ticket waiting for a release to Released, without any version', async () => {
      headAdds('BUG-5');
      issues(issue('BUG-5', 'Terminé / Next release', [], '200'));

      const result = await service.release(base, head);

      assert(result.configured);
      expect(result.tickets).toEqual([expect.objectContaining({ key: 'BUG-5', state: 'done', status: 'Released' })]);
      expect(jira.transition).toHaveBeenCalledWith('BUG-5', '31');
      expect(jira.versions).not.toHaveBeenCalled();
      expect(jira.createVersion).not.toHaveBeenCalled();
      expect(jira.addFixVersion).not.toHaveBeenCalled();
      expect(jira.releaseVersion).not.toHaveBeenCalled();
    });

    it('leaves a BUG ticket that does not wait for a release where it is', async () => {
      headAdds('BUG-6', 'BUG-7');
      issues(issue('BUG-6', 'En cours de résolution', [], '200'), issue('BUG-7', 'Released', [], '200'));

      const listed = await service.tickets(base, head);
      const result = await service.release(base, head);

      assert(listed.configured && result.configured);
      expect(listed.tickets.map((t) => [t.key, t.state])).toEqual([
        ['BUG-6', 'skipped'],
        ['BUG-7', 'done'],
      ]);
      expect(result.tickets.map((t) => [t.key, t.state])).toEqual([
        ['BUG-6', 'skipped'],
        ['BUG-7', 'done'],
      ]);
      expect(jira.transitions).not.toHaveBeenCalled();
    });

    it('reports every ticket of a project where the version cannot be created', async () => {
      headAdds('DEP-1', 'DEP-2');
      issues(issue('DEP-1', 'Terminé / Next release', []), issue('DEP-2', 'Terminé / Next release', []));
      jira.versions.mockResolvedValue([]);
      jira.createVersion.mockRejectedValue(new Error('Jira 403 : Permission refusée'));

      const result = await service.release(base, head);

      assert(result.configured);
      expect(result.tickets.map((t) => [t.key, t.state, t.error])).toEqual([
        ['DEP-1', 'todo', 'Jira 403 : Permission refusée'],
        ['DEP-2', 'todo', 'Jira 403 : Permission refusée'],
      ]);
      expect(jira.addFixVersion).not.toHaveBeenCalled();
      expect(jira.releaseVersion).not.toHaveBeenCalled();
    });
  });
});
