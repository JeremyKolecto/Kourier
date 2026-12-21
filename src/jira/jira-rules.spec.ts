import { jiraVersionName, ticketKeys, ticketState, ticketUrl } from './jira-rules.js';

describe('ticketKeys', () => {
  it('reads upper-case keys from every text, once, in order', () => {
    expect(
      ticketKeys('feat(purchase): [DEP-1038] link (#23444)', 'DEP-1101/add-can-view-fusion', 'fix BUG-12, DEP-1038'),
    ).toEqual(['DEP-1038', 'DEP-1101', 'BUG-12']);
  });

  it('ignores placeholders and lower-case words', () => {
    expect(ticketKeys('DEP-XXX/fix-circular-deps', 'utf-8', 'purchase-redact-log-headers', '')).toEqual([]);
  });
});

it('jiraVersionName prefixes the version with purchase-', () => {
  expect(jiraVersionName('release/purchase/1.12.0')).toBe('purchase-1.12.0');
});

it('ticketUrl points to the ticket on the Jira site', () => {
  expect(ticketUrl('DEP-1101')).toBe('https://kolecto-ca.atlassian.net/browse/DEP-1101');
});

describe('ticketState', () => {
  const v = 'purchase-1.12.0';
  const dep = (status: string, fixVersions: string[]) => ({ projectKey: 'DEP', status, fixVersions });
  const bug = (status: string) => ({ projectKey: 'BUG', status, fixVersions: [] });

  it('DEP: done once the ticket has the version, whatever its status since', () => {
    expect(ticketState(dep('Released', ['next', v]), v)).toBe('done');
    // Reopened after its release: people's call, Kourier leaves it alone.
    expect(ticketState(dep('En cours', [v]), v)).toBe('done');
    expect(ticketState(dep('En cours', ['purchase-1.11.1']), v)).toBe('todo');
  });

  it('other projects have no version: done once Released or Annulé, moved only from Terminé / Next release', () => {
    expect(ticketState(bug('Released'), v)).toBe('done');
    expect(ticketState(bug('Annulé'), v)).toBe('done');
    expect(ticketState(bug('Terminé / Next release'), v)).toBe('todo');
    // Reopened, or not finished: without a version to mark it, Kourier only moves what waits for a release.
    expect(ticketState(bug('En cours de résolution'), v)).toBe('skipped');
  });
});
