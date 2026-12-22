// The same request gets the same answer alone or in any batch, and both Jira views count the same requests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHandlers } from '../src/forge/handlers.js';
import { createTwgClient } from '../src/forge/twg-client.js';
import { createJiraAdapter } from '../src/forge/jira-adapter.js';
import { createStorage } from '../src/forge/storage.js';
import { createDriftService } from '../src/forge/drift.js';
import { createDigestJob } from '../src/forge/digest.js';
import { fakeKvs } from './fake-kvs.mjs';

const res = (json, status = 200) => ({ ok: status < 400, status, json: async () => json });
const NOW = Date.parse('2026-12-22T00:00:00Z');
const RULE = [
  'Marketing requests up to $1,000 are auto-approved.',
  'Purchases up to $5,000 linked to an on-track goal are auto-approved.',
  'Purchases over $2,000 not linked to a goal need VP approval.',
  'Everything else goes to Finance.',
].join('\n');
const context = { accountId: 'viewer', cloudId: 'cloud' };
const goalAri = (n) => `ari:cloud:townsquare:c:goal/${n}`;

const issue = (n, amount, extra = {}) => ({
  id: String(n), key: `PUR-${n}`,
  fields: {
    summary: `Request ${n}`, reporter: { accountId: `rep${n}`, displayName: `Rep ${n}` }, created: '2026-12-20T00:00:00Z',
    status: { name: 'Finance Approved' }, labels: ['purchase-request'], project: { key: 'PUR', name: 'Office' }, issuetype: { name: 'Task' },
    description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: `Amount: $${amount}` }] }] },
    ...extra,
  },
  changelog: { histories: [] },
});

/* One mocked site. `selects` stands for the search the preview sends. */
function site(issues, graph, selects = () => true) {
  const jira = createJiraAdapter({
    requestJira: async (url) => {
      if (url.value === '/rest/api/3/search/jql') return res({ issues: issues.filter(selects), isLast: true });
      const key = /^\/rest\/api\/3\/issue\/([A-Z]+-\d+)/.exec(url.value)?.[1];
      if (!key) return res([]);
      const found = issues.find((i) => i.key === key);
      return found ? res(found) : res({}, 404);
    }
  });
  const storage = createStorage({ kvs: fakeKvs(), now: () => NOW });
  const parts = () => {
    const twg = createTwgClient({ requestTeamworkGraph: graph });
    const drift = createDriftService({ storage, appJira: jira, userJira: jira, twg, now: () => NOW });
    return { drift, handlers: createHandlers({ twg, jira, storage, drift, confluence: {}, now: () => NOW }) };
  };
  return { jira, storage, parts };
}

function random(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('1,000 random batches: every answer equals the single check', async () => {
  const rand = random(49);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const numbers = Array.from({ length: 72 }, (_, i) => i + 1);
  const facts = Object.fromEntries(numbers.map((n) => [n, {
    team: pick(['Marketing', 'Marketing', 'Finance', null, 'error']),
    goal: n > 16 ? 'linked' : pick(['none', 'none', 'none', 'error', 'hidden', 'cut']),
    health: pick(['ON_TRACK', 'ON_TRACK', 'AT_RISK', null, 'error']),
  }]));
  const fail = () => res({ errors: [{ message: 'no' }] });
  const connection = (field, nodes, pageInfo = {}) => res({ data: { [field]: { edges: nodes.map((node) => ({ node })), pageInfo } } });
  const graph = async (_q, v, op) => {
    if (op === 'rehearsal_userTeams') {
      const { team } = facts[v.userId.split('rep')[1]];
      return team === 'error' ? fail() : connection('atlassianUserInTeams', team ? [{ id: `team-${team}`, displayName: team }] : []);
    }
    if (op === 'rehearsal_requestGoals') {
      const n = v.id.split('/').at(-1);
      const { goal } = facts[n];
      if (goal === 'error') return fail();
      if (goal === 'hidden') return connection('jiraWorkItemGoals', [null]);
      if (goal === 'cut') return connection('jiraWorkItemGoals', [], { hasNextPage: true, endCursor: 'x' });
      return connection('jiraWorkItemGoals', goal === 'linked' ? [{ id: goalAri(n), name: `Goal ${n}` }] : []);
    }
    if (op === 'rehearsal_goalUpdates') {
      const { health } = facts[v.g.split('/').at(-1)];
      return health === 'error' ? fail() : connection('atlassianGoalUpdates', health ? [{ newState: health }] : []);
    }
    return connection('atlassianTeamMembers', [{ accountId: 'rep1' }, { accountId: 'rep2' }]);
  };
  const s = site(numbers.map((n) => issue(n, pick([500, 1500, 3000, 8000]))), graph);
  await s.storage.saveActiveRule({ policyText: RULE, digest: 'd', knownTeams: ['Marketing'] });

  const single = new Map();
  for (const n of numbers) {
    const check = await s.parts().drift.getIssueCheck({ issueKey: `PUR-${n}`, viewerId: 'viewer', cloudId: 'cloud' });
    single.set(`PUR-${n}`, [check.verdict, check.missingFacts]);
  }
  assert.ok(new Set([...single.values()].map(([v]) => v)).size >= 4, 'the mix reaches several answers');

  let large = 0;
  for (let batch = 0; batch < 1000; batch++) {
    // Mostly small, sometimes past the 40 goals one health lookup takes.
    const size = batch % 25 === 0 ? 45 + Math.floor(rand() * 6) : 1 + Math.floor(rand() * 8);
    const keys = numbers.map((n) => [rand(), n]).sort((a, b) => a[0] - b[0]).slice(0, size).map(([, n]) => `PUR-${n}`);
    const out = await s.parts().handlers.runRehearsal({ payload: { text: RULE, issueKeys: keys }, context });
    assert.equal(out.ok, true, JSON.stringify(out.error));
    const byId = new Map(out.data.requests.map((r) => [r.id, r.key]));
    for (const t of out.data.traces) {
      const key = byId.get(t.requestId);
      assert.deepEqual([t.rehearsedOutcome, t.missingFacts], single.get(key), `batch ${batch}, ${key}`);
    }
    if (out.data.requests.filter((r) => r.goalLinked).length > 40) large += 1;
  }
  assert.ok(large > 0, 'some batches went past one chunk of goals');
});

const noGraph = async (_q, _v, op) => res({ data: { [{ rehearsal_userTeams: 'atlassianUserInTeams', rehearsal_requestGoals: 'jiraWorkItemGoals', rehearsal_spaceTeams: 'atlassianTeamsBySpace' }[op] ?? 'atlassianTeamMembers']: { edges: [], pageInfo: {} } } });

test('the preview, the weekly check and the digest count the same requests', async () => {
  const issues = [
    issue(1, 500),
    issue(2, 800, { labels: [], project: { key: 'PUR', name: 'Purchasing' } }),
    issue(3, 900, { labels: [], issuetype: { name: 'Purchase request' } }),
    issue(4, 700, { labels: [] }), // unmarked
    issue(5, 600, { reporter: null }), // marked but cannot be read as a request
  ];
  const marked = (i) => i.key !== 'PUR-4';
  const s = site(issues, noGraph, marked);
  await s.storage.saveActiveRule({ policyText: RULE, digest: 'd' });
  // A record stored before this rule of selection existed.
  await s.storage.saveDriftRecord('PUR-4', { comparison: 'DIFFERS', amount: 700 });
  const { drift, handlers } = s.parts();
  for (const i of issues) await drift.onRequestEvent({ issue: { key: i.key } });
  const preview = await handlers.runRehearsal({ payload: { text: RULE }, context });
  const week = await handlers.getWeeklyDrift({ payload: {}, context });
  assert.equal(preview.data.requests.length, 3);
  assert.equal(week.data.total, 3);
  assert.deepEqual([...week.data.issueKeys].sort(), ['PUR-1', 'PUR-2', 'PUR-3']);
  assert.ok(!JSON.stringify(week.data).includes('PUR-4'));
  assert.equal((await createDigestJob({ storage: s.storage, appJira: s.jira, now: () => NOW })()).requests, 3);
});

test('an issue no sentence covers says so', async () => {
  const s = site([issue(1, 500)], noGraph);
  await s.storage.saveActiveRule({ policyText: 'Purchases over $2,000 need VP approval.', digest: 'd' });
  const check = await s.parts().drift.getIssueCheck({ issueKey: 'PUR-1', viewerId: 'viewer', cloudId: 'cloud' });
  assert.deepEqual([check.verdict, check.notCovered], ['UNDECIDED', true]);
  assert.match(check.message, /No sentence/);
});

test('announcement space: no teams, not chosen, failed and disabled are told apart', async () => {
  const run = async (payload, graph = noGraph) => {
    const out = await site([issue(1, 500)], graph).parts().handlers.runRehearsal({ payload: { text: RULE, announcementTeam: 'Finance', ...payload }, context });
    return [out.data.graphEdges.space.status, out.data.audienceGap.status, out.data.graphEdges.space.disabled];
  };
  const [empty, emptyGap] = await run({ spaceId: '9' });
  assert.equal(empty, 'empty');
  assert.notEqual(emptyGap, 'COMPLETE');
  assert.equal((await run({ spaceId: '9', useSampleGraph: true }))[0], 'empty');
  assert.equal((await run({}))[0], 'not_chosen');
  const broken = async (q, v, op) => (op === 'rehearsal_spaceTeams' ? res({}, 500) : noGraph(q, v, op));
  assert.equal((await run({ spaceId: '9' }, broken))[0], 'unavailable');
  assert.equal((await run({ spaceId: '9', disabledEdges: ['space'] }))[2], true);
});
