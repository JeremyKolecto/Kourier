import { JiraClient } from './jira.client.js';

describe('JiraClient', () => {
  const fetchMock = vi.spyOn(globalThis, 'fetch');
  const client = new JiraClient({ KOLECTO_DIR: '/x', JIRA_EMAIL: 'dev@kolecto.fr', JIRA_API_TOKEN: 'tok' });

  beforeEach(() => {
    fetchMock.mockReset();
  });

  afterAll(() => {
    fetchMock.mockRestore();
  });

  it('reads an issue with basic auth on the Jira site', async () => {
    fetchMock.mockResolvedValue(
      Response.json({
        key: 'DEP-1',
        fields: {
          summary: 'S',
          status: { name: 'Released' },
          fixVersions: [{ name: 'v' }],
          project: { id: '100', key: 'DEP' },
        },
      }),
    );
    expect(await client.issue('DEP-1')).toEqual({
      key: 'DEP-1',
      summary: 'S',
      status: 'Released',
      fixVersions: ['v'],
      projectId: '100',
      projectKey: 'DEP',
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://kolecto-ca.atlassian.net/rest/api/3/issue/DEP-1?fields=summary,status,fixVersions,project',
      expect.objectContaining({
        headers: expect.objectContaining({ authorization: `Basic ${btoa('dev@kolecto.fr:tok')}` }),
      }),
    );
  });

  it('answers null for an issue Jira does not know', async () => {
    fetchMock.mockResolvedValue(Response.json({ errorMessages: ['Issue does not exist'] }, { status: 404 }));
    expect(await client.issue('SHA-256')).toBe(null);
  });

  it("turns a Jira error into Jira's message", async () => {
    fetchMock.mockResolvedValue(Response.json({ errorMessages: ['Permission refusée'], errors: {} }, { status: 403 }));
    await expect(client.createVersion('100', 'purchase-1.12.0')).rejects.toThrow('Jira 403 : Permission refusée');
  });

  it('says Jira is unreachable when the request does not get through', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    await expect(client.transitions('DEP-1')).rejects.toThrow('Jira injoignable : fetch failed');
  });

  it("checkAuth fails with Jira's message when the token is refused", async () => {
    fetchMock.mockResolvedValue(
      Response.json({ errorMessages: ['Client must be authenticated to access this resource.'] }, { status: 401 }),
    );
    await expect(client.checkAuth()).rejects.toThrow(
      'Jira 401 : Client must be authenticated to access this resource.',
    );
    expect(fetchMock).toHaveBeenCalledWith('https://kolecto-ca.atlassian.net/rest/api/3/myself', expect.anything());
  });

  it('is not configured without both variables', () => {
    expect(new JiraClient({ KOLECTO_DIR: '/x', JIRA_EMAIL: 'dev@kolecto.fr' }).configured).toBe(false);
    expect(client.configured).toBe(true);
  });
});
