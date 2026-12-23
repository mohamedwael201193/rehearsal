// Local harness, not a live Forge run: the real entry points in src/index.js run against mocked
// platform responses. @forge/api and @forge/kvs are swapped at import time, so Jira, Confluence and
// Teamwork Graph are answered at the HTTP boundary and storage is an in-memory fake.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeKvs } from './fake-kvs.mjs';
import { stubForge } from './forge-stubs.mjs';

const platform = { kvs: null, issues: [], teams: {}, requests: [] };
globalThis.__harness = platform;

const realApi = import.meta.resolve('@forge/api');
const stubs = {
  '@forge/api': `import real from '${realApi}';
const h = () => globalThis.__harness;
export const route = real.route;
const product = {
  requestJira: (url, init) => h().requestJira(url, init),
  requestConfluence: (url, init) => h().requestConfluence(url, init),
  requestTeamworkGraph: (q, v, op) => h().requestTeamworkGraph(q, v, op),
};
export default { asUser: () => product, asApp: () => product };`,
  '@forge/kvs': `export const kvs = {
  get: (...a) => globalThis.__harness.kvs.get(...a),
  set: (...a) => globalThis.__harness.kvs.set(...a),
  getSecret: (...a) => globalThis.__harness.kvs.getSecret(...a),
  setSecret: (...a) => globalThis.__harness.kvs.setSecret(...a),
  delete: (...a) => globalThis.__harness.kvs.delete(...a),
  query: () => globalThis.__harness.kvs.query(),
};
export const WhereConditions = { beginsWith: (v) => ({ condition: 'BEGINS_WITH', values: [v] }) };`,
};
stubForge(stubs);
const app = await import('../src/index.js');

const res = (json, status = 200) => ({ ok: status < 400, status, json: async () => json });
const issue = (n, amount, status = 'Finance Approved') => ({
  id: String(n), key: `PUR-${n}`,
  fields: {
    summary: `Request ${n}`, reporter: { accountId: `rep${n}`, displayName: `Rep ${n}` },
    created: '2026-10-01T00:00:00Z', status: { name: status }, labels: ['purchase-request'],
    description: { type: 'doc', content: amount ? [{ type: 'paragraph', content: [{ type: 'text', text: `Amount: ${amount}` }] }] : [] },
  },
  changelog: { histories: [] },
});
Object.assign(platform, {
  requestJira: async (url, init) => {
    platform.requests.push(`${init?.method ?? 'GET'} ${url.value}`);
    if (url.value === '/rest/api/3/search/jql') return res({ issues: platform.issues, isLast: true });
    const key = /^\/rest\/api\/3\/issue\/([A-Z]+-\d+)/.exec(url.value)?.[1];
    if (key) {
      const found = platform.issues.find((i) => i.key === key);
      return found ? res(found) : res({}, 404);
    }
    return res([]);
  },
  requestConfluence: async () => res({}, 404),
  requestTeamworkGraph: async (_q, v, op) => {
    const field = { rehearsal_userTeams: 'atlassianUserInTeams', rehearsal_requestGoals: 'jiraWorkItemGoals', rehearsal_goalUpdates: 'atlassianGoalUpdates' }[op]
      ?? 'atlassianTeamMembers';
    const nodes = op === 'rehearsal_userTeams'
      ? (platform.teams[v.userId.split('/')[1]] ?? []).map((displayName) => ({ displayName })) : [];
    return res({ data: { [field]: { edges: nodes.map((node) => ({ node })), pageInfo: {} } } });
  },
});

const RULE = 'Purchases over $1,000 need VP approval.\nEverything else goes to Finance.';
const CONTEXT = { principal: { accountId: 'viewer' }, installContext: 'ari:cloud:jira::site/11111111-2222-3333-4444-555555555555' };

beforeEach(() => {
  Object.assign(platform, {
    kvs: fakeKvs(), requests: [],
    issues: [issue(1, '$500'), issue(2, '$4,000')],
    teams: { rep1: ['Marketing'], rep2: ['Sales'] },
  });
});

// Saves the rule and the drift records the way the app does: through storage and the event trigger.
async function publishedRule() {
  const { createStorage } = await import('../src/forge/storage.js');
  const { kvs, WhereConditions } = await import('@forge/kvs');
  await createStorage({ kvs, beginsWith: WhereConditions.beginsWith }).saveActiveRule({
    policyText: RULE, knownTeams: [], digest: 'd1', pageId: '9', projectKey: null,
    publishedAt: '2026-12-01T00:00:00.000Z', publishedBy: 'owner',
  });
}

test('rehearse-policy-draft returns exact counts, and reports missing or bad input', async () => {
  const out = await app.rehearsePolicyDraft({ policyText: RULE }, CONTEXT);
  assert.equal(out.ok, true);
  assert.equal(out.source, 'JIRA_LIVE');
  assert.equal(out.requests, 2);
  assert.equal(out.changed, 1);
  assert.equal(out.changedDollarsUSD, 4000);
  assert.deepEqual(out.largestChanges, [{
    key: 'PUR-2', summary: 'Request 2', amount: 4000, currency: 'USD', before: 'NEEDS_FINANCE', after: 'NEEDS_VP',
    decidingSentence: 'Purchases over $1,000 need VP approval.',
  }]);
  assert.deepEqual(out.notUnderstood, []);
  assert.deepEqual(await app.rehearsePolicyDraft({}, CONTEXT), { ok: false, error: { code: 'BAD_INPUT', message: 'policyText is required.' } });
});

test('rehearse-policy-draft keeps an unknown amount undecided', async () => {
  platform.issues = [issue(3, null)];
  const out = await app.rehearsePolicyDraft({ policyText: RULE }, CONTEXT);
  assert.equal(out.undecided.count, 1);
  assert.deepEqual(out.undecided.missingFacts, { amount: 1 });
  assert.deepEqual(out.undecided.examples, [{ key: 'PUR-3', summary: 'Request 3', amount: null, currency: 'USD', missingFacts: ['amount'] }]);
});

test('check-issue-policy: no rule, missing issue, unknown issue and a verdict', async () => {
  assert.equal((await app.checkIssuePolicy({ issueKey: 'PUR-2' }, CONTEXT)).published, false);
  await publishedRule();
  assert.deepEqual(await app.checkIssuePolicy({}, CONTEXT), {
    ok: false, error: { code: 'BAD_INPUT', message: 'Which issue? Give an issue key such as ABC-123, or ask from the issue itself.' },
  });
  assert.deepEqual(await app.checkIssuePolicy({ issueKey: 'PUR-404' }, CONTEXT), {
    ok: true, source: 'JIRA_LIVE', published: true, issueKey: 'PUR-404', verdict: null,
    message: 'This issue could not be read as a purchase request.',
  });
  const out = await app.checkIssuePolicy({ context: { jira: { issueKey: 'PUR-2' } } }, CONTEXT);
  assert.equal(out.issueKey, 'PUR-2');
  assert.equal(out.verdict, 'NEEDS_VP');
  assert.equal(out.amount, 4000);
  assert.equal(out.decidingSentence, 'Purchases over $1,000 need VP approval.');
  assert.deepEqual(out.missingFacts, []);
  assert.deepEqual(out.requesterTeams, ['Sales']);
  assert.deepEqual(out.goals, []);
  assert.deepEqual(out.approval, { stillNeeded: ['VP'], signed: [] });
  assert.equal([...platform.kvs.map.keys()].some((k) => k.startsWith('gatefacts:')), false, 'asking records nothing');
});

test('ablate-teamwork-graph uses the sample draft when nothing is published and never invents goals', async () => {
  const out = await app.ablateTeamworkGraph({}, CONTEXT);
  assert.equal(out.ok, true);
  assert.equal(out.policy, 'SAMPLE_DRAFT');
  assert.equal(out.source, 'JIRA_LIVE');
  assert.equal(out.requests, 2);
  assert.equal(out.goalLookup === 'sample', false);
  assert.deepEqual(Object.keys(out.undecided), ['fullGraph', 'withoutTeams', 'withoutGoals', 'withoutGoalHealth', 'withoutGraph']);
  assert.equal((await app.ablateTeamworkGraph({ policyText: 5 }, CONTEXT)).error.code, 'BAD_INPUT');
});

test('weekly-drift-check: no rule, empty week, differences, hidden issues and bad input', async () => {
  assert.equal((await app.weeklyDriftCheck({}, CONTEXT)).published, false);
  await publishedRule();
  const empty = await app.weeklyDriftCheck({}, CONTEXT);
  assert.equal(empty.requests, 0);
  assert.match(empty.message, /No purchase request events/);

  platform.issues = [issue(1, '$500'), issue(2, '$4,000'), issue(5, '$9,000')];
  for (const key of ['PUR-1', 'PUR-2', 'PUR-5']) await app.onRequestEvent({ issue: { key } });
  platform.issues = platform.issues.slice(0, 2); // PUR-5 is no longer readable by this person
  const out = await app.weeklyDriftCheck({ projectKey: 'pur' }, CONTEXT);
  assert.deepEqual(out, {
    ok: true, source: 'JIRA_LIVE', published: true, projectKey: 'PUR', windowDays: 7, requests: 2,
    decidedDifferently: 1, matching: 1, waitingForTeamOrGoal: 0, differingDollarsUSD: 4000,
    differences: [{
      key: 'PUR-2', summary: 'Request 2', amount: 4000, currency: 'USD', ruleVerdict: 'NEEDS_VP',
      humanDecision: 'NEEDS_FINANCE', decidingSentence: 'Purchases over $1,000 need VP approval.',
    }],
    note: '1 recorded issue(s) you cannot open are left out.',
    rulePublishedAt: '2026-12-01T00:00:00.000Z',
  });
  assert.equal((await app.weeklyDriftCheck({ projectKey: '!!' }, CONTEXT)).error.code, 'BAD_INPUT');
  assert.equal((await app.weeklyDriftCheck({}, {})).error.code, 'UNAUTHENTICATED');
});

test('the manifest wires every action to the agent, a function and an export', () => {
  const manifest = readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8');
  const agent = manifest.split('\n  rovo:agent:\n')[1].split('\n  action:\n')[0];
  const actions = manifest.split('\n  action:\n')[1].split('\n  function:\n')[0];
  const expected = {
    'rehearse-policy-draft': ['rehearsePolicyDraft', ['policyText', 'projectKey', 'announcementTeam']],
    'check-issue-policy': ['checkIssuePolicy', ['issueKey']],
    'ablate-teamwork-graph': ['ablateTeamworkGraph', ['policyText']],
    'weekly-drift-check': ['weeklyDriftCheck', ['projectKey']],
  };
  const blocks = actions.split(/^    - key: /m).slice(1);
  assert.deepEqual(blocks.map((b) => b.split('\n')[0]), Object.keys(expected));
  for (const block of blocks) {
    const [fn, inputs] = expected[block.split('\n')[0]];
    assert.match(block, new RegExp(`function: ${fn}\\n\\s+actionVerb: GET\\n`));
    assert.deepEqual([...block.matchAll(/^        (\w+):$/gm)].map((m) => m[1]), inputs);
    assert.ok(agent.includes(`        - ${block.split('\n')[0]}\n`) || agent.endsWith(`- ${block.split('\n')[0]}`));
    assert.ok(manifest.includes(`    - key: ${fn}\n      handler: index.${fn}\n`));
    assert.equal(typeof app[fn], 'function');
  }
});
