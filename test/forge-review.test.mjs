// Regression tests from the Forge and security review.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHandlers } from '../src/forge/handlers.js';
import { createTwgClient, cacheKey } from '../src/forge/twg-client.js';
import { createJiraAdapter } from '../src/forge/jira-adapter.js';
import { createStorage } from '../src/forge/storage.js';
import { canonicalJson, sha256 } from '../src/engine/receipt.js';
import { fakeKvs } from './fake-kvs.mjs';
import { stubForge } from './forge-stubs.mjs';

const POLICY = 'Marketing requests up to $1,000 are auto-approved.\nEverything else goes to Finance.';
const ID = '557058:0a1b2c3d-1111-2222-3333-444455556666';
const reply = (json, status = 200) => ({ ok: status < 400, status, json: async () => json });
const request = {
  id: '10', key: 'PUR-10', summary: 'secret laptop', amount: 500, currency: 'USD', requester: { accountId: ID, displayName: 'R' },
  approver: null, teams: null, teamProvenance: 'UNKNOWN', vendorStatus: null, category: null, recurring: false, emergency: false,
  createdAt: null, decidedAt: null, decisionHours: null, previousOutcome: 'NEEDS_FINANCE', source: 'JIRA_LIVE'
};
function setup() {
  const kvs = fakeKvs();
  const pages = [];
  const handlers = createHandlers({
    storage: createStorage({ kvs }),
    twg: createTwgClient({ kvs, requestTeamworkGraph: async () => reply({}, 429) }),
    jira: { canEditTeams: async () => true, currentUserName: async () => 'R', fetchRequests: async () => ({ requests: [request], source: 'JIRA_LIVE', label: 'Live', fetched: 1, skipped: 0, truncated: false }) },
    confluence: { publish: async (p) => { pages.push(p.section); return { pageId: '7', version: 1, url: 'https://s/secret-title' }; } }
  });
  const call = (name, payload, accountId = ID) => handlers[name]({ payload, context: { accountId } });
  return { call, kvs, pages, handlers };
}

test('only the intended resolver functions are exposed', () => {
  assert.deepEqual(Object.keys(setup().handlers).sort(), [
    'approveRequest', 'compilePolicy', 'disableDigestDelivery', 'enableDigestDelivery', 'getApprovalState', 'getDigestDelivery',
    'getGraphConnector', 'getIssueCheck', 'getNewlyUnlinkedGoals', 'getReceiptHistory', 'getWeeklyDigest', 'getWeeklyDrift',
    'getWorkflowGate', 'getWorkspaceContext', 'listProjects', 'listSpaces', 'publishToConfluence', 'readSentences',
    'retryGraphObjects', 'runRehearsal', 'saveApprovers', 'saveTeamOverride', 'seedSampleJiraRequests', 'sendDigestNow',
    'suggestFixes', 'withdrawApproval'
  ]);
});

test('keys built from colon and hyphen account ids are accepted', async () => {
  const s = setup();
  assert.equal((await s.call('saveTeamOverride', { accountId: ID, teams: ['HR'] })).ok, true);
  assert.equal((await s.call('runRehearsal', { text: POLICY, saveAs: 'mine' })).data.warnings.length, 0);
  await s.kvs.set(cacheKey(ID, ID), { teams: ['A'] });
  assert.ok([...s.kvs.map.keys()].some((k) => k.startsWith('overridelog:')));
});

test('saved rehearsals are private and overrides name their author', async () => {
  const s = setup();
  await s.call('runRehearsal', { text: POLICY, saveAs: 'mine' });
  assert.equal((await s.call('getWorkspaceContext')).data.rehearsals.length, 1);
  assert.equal((await s.call('getWorkspaceContext', {}, 'other')).data.rehearsals.length, 0);
  await s.call('saveTeamOverride', { accountId: ID, teams: ['HR'] }, 'editor');
  assert.equal((await s.call('runRehearsal', { text: POLICY })).data.overrides[0].by, 'editor');
});

test('a failed graph never reads as a complete audience', async () => {
  const out = await setup().call('runRehearsal', { text: POLICY, announcementTeam: 'Marketing' });
  assert.equal(out.data.result.audienceGap.status, 'UNKNOWN');
  assert.match(out.data.warnings[0].message, /not a team decision.*limiting requests/);
});

test('publication digest covers owner decisions, and history holds no details', async () => {
  const s = setup();
  const out = await s.call('publishToConfluence', { text: POLICY, spaceId: '9', undecidedDecisions: { 10: 'REFUSED' } });
  const { receipt, publication } = out.data;
  assert.equal(publication.ownerDecisionsHash, sha256(canonicalJson({ 10: 'REFUSED' })));
  assert.equal(publication.publicationDigest, sha256(canonicalJson({ receiptHash: receipt.receiptHash, ownerDecisionsHash: publication.ownerDecisionsHash })));
  assert.ok(s.pages[0].includes(publication.publicationDigest));
  assert.ok(s.pages[0].includes('not decisions made by a team'));
  const history = JSON.stringify((await s.call('getReceiptHistory', {})).data);
  assert.doesNotMatch(history, /PUR-10|secret/);
});

test('reserved keys are rejected', async () => {
  const s = setup();
  for (const accountId of ['__proto__', 'constructor', 'prototype']) {
    assert.equal((await s.call('saveTeamOverride', { accountId, teams: [] })).error.code, 'BAD_INPUT');
  }
  const undecidedDecisions = JSON.parse('{"__proto__":"REFUSED","10":"REFUSED"}');
  const out = await s.call('publishToConfluence', { text: POLICY, spaceId: '9', undecidedDecisions });
  assert.equal(out.error.code, 'BAD_INPUT');
});

test('cache entries carry a TTL', async () => {
  const kvs = fakeKvs();
  const edges = [{ node: { displayName: 'A' } }];
  const client = createTwgClient({ kvs, requestTeamworkGraph: async () => reply({ data: { atlassianUserInTeams: { edges } } }) });
  await client.resolveTeams([ID], { viewerId: ID });
  assert.deepEqual(kvs.options.get(cacheKey(ID, ID)), { ttl: { value: 1, unit: 'HOURS' } });
});

test('an unreadable team makes the list unknown, and consent errors are rethrown', async () => {
  const edges = [{ node: { displayName: 'A' } }, { node: {} }];
  const partial = createTwgClient({ requestTeamworkGraph: async () => reply({ data: { atlassianUserInTeams: { edges } } }) });
  assert.equal((await partial.resolveTeams(['a'], { viewerId: 'v' })).byAccount.a.teams, null);
  const consent = async () => { throw Object.assign(new Error('x'), { name: 'NeedsAuthenticationError' }); };
  await assert.rejects(createTwgClient({ requestTeamworkGraph: consent }).resolveTeams(['a'], { viewerId: 'v' }), { name: 'NeedsAuthenticationError' });
});

test('401, 403 and 429 explain themselves', async () => {
  for (const [status, words] of [[401, /not authorised/], [403, /permission/], [429, /limiting/]]) {
    const jira = createJiraAdapter({ requestJira: async () => reply({}, status) });
    await assert.rejects(jira.fetchRequests({ jql: 'x' }), words);
  }
});

test('a slow Jira search stops paging and says it was truncated', async () => {
  let time = 0;
  const issue = { id: '1', key: 'P-1', fields: { reporter: { accountId: 'a' } } };
  const jira = createJiraAdapter({
    now: () => (time += 6000),
    requestJira: async (url) => reply(url.value.endsWith('/search/jql') ? { issues: [issue], nextPageToken: 'n' } : [])
  });
  assert.equal((await jira.fetchRequests({ jql: 'x' })).truncated, true);
});

test('index.js loads and exports the resolver', async () => {
  stubForge();
  const module = await import('../src/index.js');
  assert.equal(typeof module.uiResolver, 'function');
});

test('a rule is published for the whole site or for one project, and a wrong key publishes nothing', async () => {
  const s = setup();
  const rule = { text: 'Everything goes to Finance.', spaceId: '1' };
  assert.equal((await s.call('publishToConfluence', { ...rule, projectKey: 'not a key' })).error.code, 'BAD_INPUT');
  assert.equal(s.pages.length, 0);
  const one = await s.call('publishToConfluence', { ...rule, projectKey: 'pur' });
  assert.equal(one.ok, true, JSON.stringify(one.error));
  assert.deepEqual([one.data.activated, one.data.projectKey], [true, 'PUR']);
  assert.equal((await s.call('publishToConfluence', rule)).data.projectKey, null);
});
