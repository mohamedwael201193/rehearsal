import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRovoActions } from '../src/forge/rovo-actions.js';
import { createHandlers } from '../src/forge/handlers.js';
import { createTwgClient } from '../src/forge/twg-client.js';
import { createJiraAdapter, mapIssue } from '../src/forge/jira-adapter.js';
import { createStorage } from '../src/forge/storage.js';
import { createDriftService } from '../src/forge/drift.js';
import { createPolicyValidator } from '../src/forge/validator.js';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { verifyReceipt } from '../src/engine/receipt.js';
import { fakeKvs } from './fake-kvs.mjs';

const res = (json, status = 200) => ({ ok: status < 400, status, json: async () => json });
const connection = (field, nodes) => res({ data: { [field]: { edges: nodes.map((node) => ({ node })), pageInfo: {} } } });
const CONTEXT = { principal: { accountId: 'viewer' }, installContext: 'ari:cloud:jira::site/11111111-2222-3333-4444-555555555555' };
const goalAri = (n) => `ari:cloud:townsquare:c:goal/${n}`;
const HEALTH_POLICY = 'Purchases up to $5,000 linked to an on-track goal are auto-approved.\nEverything else goes to Finance.';
const TEAM_POLICY = 'Marketing requests up to $1,000 are auto-approved.\nEverything else goes to Finance.';

const issue = (n, lines = ['Amount: $500'], extra = {}) => ({
  id: String(n), key: `PUR-${n}`,
  fields: {
    summary: `Request ${n}`, reporter: { accountId: `rep${n}`, displayName: `Rep ${n}` }, created: '2026-10-01T00:00:00Z',
    status: { name: 'Finance Approved' }, labels: ['purchase-request'],
    description: { type: 'doc', content: lines.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) },
    ...extra,
  },
  changelog: { histories: [] },
});

/* goals: {issueId: [goalNumber]}; states: {goalNumber: state}; teams: {accountId: [name]} */
function setup({ issues = [issue(1)], searchStatus = 200, teams = { rep1: ['Marketing'] }, goals = {}, states = {}, graphDown = false, graphError = null } = {}) {
  const kvs = fakeKvs();
  const calls = [];
  const searches = [];
  const requestTeamworkGraph = async (_query, v, op) => {
    calls.push({ op, v });
    if (graphError) throw graphError;
    if (graphDown) return res({ errors: [{ message: 'secret internal detail' }] });
    if (op === 'rehearsal_userTeams') {
      return connection('atlassianUserInTeams', (teams[v.userId.split('/')[1]] || []).map((displayName) => ({ displayName })));
    }
    if (op === 'rehearsal_requestGoals') {
      return connection('jiraWorkItemGoals', (goals[v.id.split('/').at(-1)] || []).map((n) => ({ id: goalAri(n), name: `Goal ${n}` })));
    }
    if (op === 'rehearsal_goalUpdates') {
      const state = states[v.g.split('/').at(-1)];
      return connection('atlassianGoalUpdates', state ? [{ newState: state }] : []);
    }
    return connection('atlassianTeamMembers', []);
  };
  const requestJira = async (url, init) => {
    if (url.value === '/rest/api/3/search/jql') {
      searches.push(JSON.parse(init.body).jql);
      return res({ issues, isLast: true }, searchStatus);
    }
    if (url.value.includes('/mypermissions')) return res({ permissions: { ADMINISTER: { havePermission: true } } });
    const key = /^\/rest\/api\/3\/issue\/([A-Z]+-\d+)/.exec(url.value)?.[1];
    if (key) {
      if (searchStatus >= 400) return res({}, searchStatus);
      const found = issues.find((i) => i.key === key);
      return found ? res(found) : res({}, 404);
    }
    return res([]);
  };
  const storage = createStorage({ kvs });
  const jira = createJiraAdapter({ requestJira });
  const twg = createTwgClient({ requestTeamworkGraph, kvs });
  const drift = createDriftService({ storage, appJira: jira, userJira: jira, twg });
  const writes = [];
  const confluence = { publish: async (input) => { writes.push(input); return { pageId: '77', version: 1, url: null }; } };
  const deps = { twg, jira, storage, drift, confluence };
  return { ...deps, deps, kvs, calls, searches, writes, actions: createRovoActions(deps), handlers: createHandlers(deps) };
}

const publishRule = (s, policyText, extra = {}) => s.storage.saveActiveRule({ policyText, digest: 'd1', ...extra });
const ops = (s, name) => s.calls.filter((c) => c.op === name);

test('rehearse: live requests give counts, dollars, the deciding sentence and a fix', async () => {
  const s = setup({ issues: [issue(1), issue(2, ['Amount: $900'])] });
  const out = await s.actions.rehearsePolicyDraft({ policyText: TEAM_POLICY, announcementTeam: 'Finance' }, CONTEXT);
  assert.equal(out.ok, true, JSON.stringify(out.error));
  assert.equal(out.source, 'JIRA_LIVE');
  assert.equal(out.note, undefined);
  assert.equal(out.requests, 2);
  assert.equal(out.changed, 1);
  assert.equal(out.changedDollarsUSD, 500);
  assert.equal(out.largestChanges[0].key, 'PUR-1');
  assert.match(out.largestChanges[0].decidingSentence, /Marketing requests up to \$1,000/);
  assert.equal(out.undecided.count, 1);
  assert.deepEqual(out.undecided.examples[0].missingFacts, ['team_membership']);
  assert.ok(out.suggestedSmallestFix);
  assert.equal(out.announcement.team, 'Finance');
  assert.ok(JSON.stringify(out).length < 20000);
  assert.equal([...s.kvs.map.keys()].filter((k) => !k.startsWith('twg:')).length, 0, 'read-only: nothing but the lookup cache');
});

test('rehearse: a project key narrows the Jira search', async () => {
  const s = setup();
  const out = await s.actions.rehearsePolicyDraft({ policyText: TEAM_POLICY, projectKey: 'pur' }, CONTEXT);
  assert.equal(out.projectKey, 'PUR');
  assert.match(s.searches[0], /^project = "PUR" AND \(labels in/);
});

test('rehearse: sample quarter only when Jira has no requests, and it says so', async () => {
  const s = setup({ issues: [] });
  const out = await s.actions.rehearsePolicyDraft({ policyText: TEAM_POLICY, projectKey: 'PUR' }, CONTEXT);
  assert.equal(out.source, 'DEMO_LEDGER');
  assert.match(out.note, /invented sample requests/);
  assert.equal(out.requests, 48);
  assert.ok(out.largestChanges.length <= 10);
  assert.ok(s.calls.every((c) => c.v.userId.endsWith('/viewer')), 'invented people are never looked up');
});

test('rehearse: sentences not understood are listed', async () => {
  const out = await setup().actions.rehearsePolicyDraft({ policyText: `Purple elephants sing loudly.\n${TEAM_POLICY}` }, CONTEXT);
  assert.equal(out.status, 'PARTIAL');
  assert.deepEqual(out.notUnderstood.map((n) => [n.sentence, n.suggestion]), [['Purple elephants sing loudly.', null]]);
});

test('rehearse: empty and failing graph leave answers undecided, without raw errors', async () => {
  for (const options of [{ teams: {} }, { graphDown: true }]) {
    const out = await setup(options).actions.rehearsePolicyDraft({ policyText: TEAM_POLICY }, CONTEXT);
    assert.equal(out.ok, true);
    assert.equal(out.undecided.count, 1);
    assert.ok(out.warnings.length);
    assert.doesNotMatch(JSON.stringify(out), /secret internal/);
  }
});

test('rehearse: bad input is refused before anything is read', async () => {
  const s = setup();
  for (const payload of [undefined, {}, { policyText: '   ' }, { policyText: 7 }, { policyText: 'x'.repeat(10001) },
    { policyText: TEAM_POLICY, projectKey: 'A" OR 1=1' }, { policyText: TEAM_POLICY, announcementTeam: 'x'.repeat(101) }]) {
    const out = await s.actions.rehearsePolicyDraft(payload, CONTEXT);
    assert.equal(out.ok, false);
    assert.equal(out.error.code, 'BAD_INPUT');
  }
  assert.equal(s.searches.length, 0);
});

test('a Jira failure is an error, never sample data', async () => {
  const s = setup({ searchStatus: 500 });
  for (const name of ['rehearsePolicyDraft', 'ablateTeamworkGraph']) {
    const out = await s.actions[name]({ policyText: TEAM_POLICY }, CONTEXT);
    assert.equal(out.ok, false);
    assert.equal(out.error.code, 'JIRA_SEARCH_FAILED');
    assert.equal(out.source, undefined);
  }
  await publishRule(s, TEAM_POLICY);
  const check = await s.actions.checkIssuePolicy({ issueKey: 'PUR-1' }, CONTEXT);
  assert.equal(check.error.code, 'JIRA_SEARCH_FAILED');
});

test('no signed-in person, unexpected errors and slow reads never throw; consent does', async () => {
  const s = setup();
  assert.equal((await s.actions.rehearsePolicyDraft({ policyText: TEAM_POLICY }, {})).error.code, 'UNAUTHENTICATED');
  const broken = createRovoActions({ ...s.deps, storage: { getActiveRule: async () => { throw new Error('stack secret'); } } });
  const out = await broken.checkIssuePolicy({ issueKey: 'PUR-1' }, CONTEXT);
  assert.equal(out.error.code, 'INTERNAL');
  assert.doesNotMatch(out.error.message, /secret/);
  const slow = createRovoActions({ ...s.deps, deadlineMs: 5, storage: { getActiveRule: () => new Promise((r) => setTimeout(r, 50, null)) } });
  assert.equal((await slow.checkIssuePolicy({ issueKey: 'PUR-1' }, CONTEXT)).error.code, 'TIMEOUT');
  const consent = Object.assign(new Error('NEEDS_AUTHENTICATION'), { name: 'NeedsAuthenticationError' });
  await assert.rejects(setup({ graphError: consent }).actions.rehearsePolicyDraft({ policyText: TEAM_POLICY }, CONTEXT), /NEEDS_AUTHENTICATION/);
});

test('check: a clear answer when no rule is published', async () => {
  const out = await setup().actions.checkIssuePolicy({ issueKey: 'PUR-1' }, CONTEXT);
  assert.equal(out.ok, true);
  assert.equal(out.published, false);
  assert.match(out.message, /No spending rule has been published/);
});

test('check: live teams, goals and goal health decide the verdict', async () => {
  const s = setup({ goals: { 1: ['a'] }, states: { a: 'ON_TRACK' } });
  await publishRule(s, HEALTH_POLICY);
  const out = await s.actions.checkIssuePolicy({ issueKey: 'pur-1' }, CONTEXT);
  assert.equal(out.verdict, 'AUTO_APPROVED', JSON.stringify(out));
  assert.equal(out.source, 'JIRA_LIVE');
  assert.match(out.decidingSentence, /on-track goal/);
  assert.deepEqual(out.goals, [{ name: 'Goal a', health: 'ON_TRACK' }]);
  assert.deepEqual(out.requesterTeams, ['Marketing']);
});

test('check: unread goal health is undecided, not "not on track"', async () => {
  const s = setup({ goals: { 1: ['a'] } });
  await publishRule(s, HEALTH_POLICY);
  const out = await s.actions.checkIssuePolicy({ issueKey: 'PUR-1' }, CONTEXT);
  assert.equal(out.verdict, 'UNDECIDED');
  assert.deepEqual(out.missingFacts, ['goal_health']);
  assert.equal(out.goals[0].health, null);
});

test('check: the issue comes from the Rovo context when none is given', async () => {
  const s = setup();
  await publishRule(s, TEAM_POLICY);
  for (const jira of [{ issueKey: 'PUR-1' }, { issueKey: 1, projectKey: 'PUR' }, { url: 'https://example.atlassian.net/browse/PUR-1' }]) {
    const out = await s.actions.checkIssuePolicy({ issueKey: 'this one', context: { jira } }, CONTEXT);
    assert.equal(out.issueKey, 'PUR-1');
    assert.equal(out.verdict, 'AUTO_APPROVED');
  }
  assert.equal((await s.actions.checkIssuePolicy({}, CONTEXT)).error.code, 'BAD_INPUT');
  assert.equal((await s.actions.checkIssuePolicy({ issueKey: '../x' }, CONTEXT)).error.code, 'BAD_INPUT');
  const missing = await s.actions.checkIssuePolicy({ issueKey: 'PUR-9' }, CONTEXT);
  assert.equal(missing.verdict, null);
  assert.match(missing.message, /could not be read/);
});

test('check: team names saved with the rule are still read for a requester outside them', async () => {
  const s = setup({ teams: { rep1: ['Sales'] } });
  const policy = 'Zebra Guild requests up to $1,000 are auto-approved.\nEverything else goes to Finance.';
  await publishRule(s, policy, { knownTeams: ['Zebra Guild'] });
  const out = await s.actions.checkIssuePolicy({ issueKey: 'PUR-1' }, CONTEXT);
  assert.equal(out.notUnderstood, undefined);
  assert.equal(out.verdict, 'NEEDS_FINANCE');
});

test('ablate: published rule first, else the sample Goal-backed draft', async () => {
  const s = setup({ goals: { 1: ['a'] }, states: { a: 'ON_TRACK' } });
  const sample = await s.actions.ablateTeamworkGraph({}, CONTEXT);
  assert.equal(sample.policy, 'SAMPLE_DRAFT');
  assert.equal(sample.source, 'JIRA_LIVE');
  await publishRule(s, HEALTH_POLICY);
  const published = await s.actions.ablateTeamworkGraph({}, CONTEXT);
  assert.equal(published.policy, 'PUBLISHED_RULE');
  assert.deepEqual(published.undecided, { fullGraph: 0, withoutTeams: 0, withoutGoals: 1, withoutGoalHealth: 1, withoutGraph: 1 });
  assert.equal((await s.actions.ablateTeamworkGraph({ policyText: TEAM_POLICY }, CONTEXT)).policy, 'YOUR_TEXT');
});

test('ablate: empty and partial graph, sample fallback and bad input', async () => {
  const empty = await setup({ teams: {} }).actions.ablateTeamworkGraph({ policyText: HEALTH_POLICY }, CONTEXT);
  // The read finished and found no goal, so "not linked" is known, with a note that no link was seen at all.
  assert.equal(empty.undecided.fullGraph, 0);
  assert.equal(empty.goalLookup, 'empty');
  assert.match(empty.warnings.join(' '), /No goal link was found on the 1 request/);
  const partial = await setup({
    issues: [issue(1), issue(2)], goals: { 1: ['a'], 2: ['b'] }, states: { a: 'ON_TRACK' },
  }).actions.ablateTeamworkGraph({ policyText: HEALTH_POLICY }, CONTEXT);
  assert.equal(partial.undecided.fullGraph, 1);
  const none = await setup({ issues: [] }).actions.ablateTeamworkGraph({}, CONTEXT);
  assert.equal(none.source, 'DEMO_LEDGER');
  assert.match(none.note, /sample/);
  assert.ok(none.undecided.withoutGraph > none.undecided.fullGraph);
  assert.equal((await setup().actions.ablateTeamworkGraph({ policyText: 5 }, CONTEXT)).error.code, 'BAD_INPUT');
});

test('health is read before the replay, published with the same facts, and removed with goals', async () => {
  const s = setup({ goals: { 1: ['a'] }, states: { a: 'ON_TRACK' } });
  const context = { accountId: 'viewer', installContext: CONTEXT.installContext };
  const run = await s.handlers.runRehearsal({ payload: { text: HEALTH_POLICY }, context });
  assert.equal(run.data.requests[0].goals[0].state, 'ON_TRACK');
  assert.equal(run.data.traces[0].rehearsedOutcome, 'AUTO_APPROVED');
  assert.equal(run.data.graphEdges.goalUpdates.usedByPolicy, true);
  const published = await s.handlers.publishToConfluence({ payload: { text: HEALTH_POLICY, spaceId: '9' }, context });
  assert.equal(published.ok, true, JSON.stringify(published.error));
  const peopleTeams = { rep1: ['Marketing'] };
  assert.deepEqual(verifyReceipt(published.data.receipt, { ast: run.data.ast, requests: run.data.requests, peopleTeams }).failures, []);
  assert.deepEqual((await s.storage.getActiveRule()).knownTeams, []);
  const before = ops(s, 'rehearsal_goalUpdates').length;
  const without = await s.handlers.runRehearsal({ payload: { text: HEALTH_POLICY, disabledEdges: ['goals'] }, context });
  assert.equal(without.data.traces[0].rehearsedOutcome, 'UNDECIDED');
  assert.deepEqual(without.data.requests[0].goals, []);
  assert.equal(ops(s, 'rehearsal_goalUpdates').length, before);
});

test('every goal a health sentence needs is read, however many requests there are', async () => {
  const numbers = Array.from({ length: 45 }, (_, i) => i + 1);
  const s = setup({
    issues: numbers.map((n) => issue(n)), goals: Object.fromEntries(numbers.map((n) => [n, [`g${n}`]])),
    states: Object.fromEntries(numbers.map((n) => [`g${n}`, 'ON_TRACK'])),
  });
  const run = await s.handlers.runRehearsal({ payload: { text: HEALTH_POLICY }, context: { accountId: 'viewer', cloudId: 'c' } });
  assert.equal(ops(s, 'rehearsal_goalUpdates').length, 45);
  assert.equal(run.data.requests.filter((r) => r.goals[0]?.state === null).length, 0);
  assert.equal(run.data.summary.undecided, 0);
});

test('the event path never queries the graph and waits on goal health', async () => {
  const s = setup();
  await publishRule(s, HEALTH_POLICY);
  const out = await s.drift.onRequestEvent({ issue: { key: 'PUR-1' } });
  assert.equal(out.record.status, 'WAITING_FOR_GRAPH');
  assert.equal(s.calls.length, 0);
});

test('new facts are read from description lines and named fields; conflicts and malformed values are unknown', () => {
  const read = (lines, fields = {}, map = {}) => mapIssue(issue(1, lines, fields), map);
  const all = read(['Amount: €900', 'Discount: 18%', 'Days: 12', 'Attendees: 25', 'Category: Offsites']);
  assert.deepEqual([all.amount, all.currency, all.percent, all.days, all.attendees, all.category], [900, 'EUR', 18, 12, 25, 'offsites']);
  for (const c of ['discounts', 'leave', 'access']) assert.equal(read([`Category: ${c}`]).category, c);
  const fields = read(['Amount: $1'], { customfield_1: 5, customfield_2: 40, customfield_3: 7 },
    { customfield_1: 'days', customfield_2: 'attendees', customfield_3: 'percent' });
  assert.deepEqual([fields.days, fields.attendees, fields.percent], [5, 40, 7]);
  assert.equal(read(['Leave days: 3']).days, 3);
  for (const lines of [['Discount: 18%', 'Discount: 20%'], ['Discount: about half'], ['Discount: 180%'], ['Days: soon'],
    ['Attendees: 0'], ['Attendees: 2.5'], ['Days: 3', 'Leave days: 4']]) {
    const r = read(lines);
    assert.equal(r.percent ?? r.days ?? r.attendees ?? null, null, lines.join());
  }
  assert.ok(!Object.hasOwn(read(['Amount: $1']), 'percent'));
});

test('the workflow gate blocks when a new fact is missing, and names it', async () => {
  for (const [policy, fact] of [
    ['Discounts over 15% need VP approval.\nEverything else is auto-approved.', /Missing: .*percent/],
    ['Leave over 10 days needs VP approval.\nEverything else is auto-approved.', /Missing: .*days/],
    ['Purchases over $50 per person need VP approval.\nEverything else is auto-approved.', /Missing: .*(?:attendees|people)/],
    [HEALTH_POLICY, /Missing: .*goal/],
  ]) {
    const s = setup();
    await publishRule(s, policy);
    const gate = createPolicyValidator({ storage: s.storage, appJira: s.jira, log: { error: assert.fail } });
    const out = await gate({ issue: { key: 'PUR-1' } });
    assert.equal(out.result, false, policy);
    assert.match(out.errorMessage, fact);
  }
});
