import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHandlers } from '../src/forge/handlers.js';
import { createTwgClient } from '../src/forge/twg-client.js';
import { createJiraAdapter, mapIssue, amountFromSummary } from '../src/forge/jira-adapter.js';
import { createConfluenceAdapter } from '../src/forge/confluence-adapter.js';
import { createStorage } from '../src/forge/storage.js';
import { createDriftService } from '../src/forge/drift.js';
import { createPolicyValidator } from '../src/forge/validator.js';
import { SAMPLE_POLICIES } from '../src/data/q4-finance-ledger.js';
import { fakeKvs } from './fake-kvs.mjs';

const res = (json, status = 200) => ({ ok: status < 400, status, json: async () => json });
const doc = (t) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
const live = (n, summary, rep, amount, goal) => ({
  id: String(10000 + n), key: `PUR-${n}`,
  fields: {
    summary, reporter: { accountId: rep, displayName: rep }, created: `2026-12-0${n}T00:00:00Z`, status: { name: 'To Do' },
    project: { key: 'PUR' }, labels: [], description: doc(`Amount: $${amount}`),
  },
  changelog: { histories: [] }, _goal: goal,
});
const GOALS = {
  'GOAL-1': { id: 'ari:cloud:townsquare:cid:goal/GOAL-1', key: 'GOAL-1', name: 'Q1 Margin Discipline' },
  'GOAL-2': { id: 'ari:cloud:townsquare:cid:goal/GOAL-2', key: 'GOAL-2', name: 'Enterprise Expansion' },
};

function liveSite({ issues }) {
  const kvs = fakeKvs();
  const storage = createStorage({ kvs });
  const teams = { 'u-fin': ['Finance'], 'u-ops': ['Operations'], viewer: ['Finance'] };
  const goalsByIssue = Object.fromEntries(issues.map((i) => [i.id, i._goal ? [GOALS[i._goal]] : []]));
  const twg = createTwgClient({
    kvs,
    requestTeamworkGraph: async (_q, v, op) => {
      if (op === 'rehearsal_requestGoals') {
        const id = v.id.split('/').pop();
        return res({ data: { jiraWorkItemGoals: { edges: (goalsByIssue[id] || []).map((g) => ({ node: { __typename: 'AtlassianGoal', ...g, url: null, archived: false } })), pageInfo: { hasNextPage: false } } } });
      }
      if (op === 'rehearsal_goalUpdates') return res({ data: { atlassianGoalUpdates: { edges: [{ node: { __typename: 'AtlassianGoalUpdate', newState: 'AT_RISK', createdAt: '2026-12-20T00:00:00Z' } }] } } });
      if (op === 'rehearsal_teamRoster') return res({ data: { atlassianTeamMembers: { edges: [], pageInfo: {} } } });
      if (op === 'rehearsal_spaceTeams') return res({ data: { atlassianTeamsBySpace: { edges: [], pageInfo: {} } } });
      const id = (v.userId || '').split('/').pop();
      return res({ data: { atlassianUserInTeams: { edges: (teams[id] || []).map((displayName) => ({ node: { displayName } })), pageInfo: {} } } });
    },
  });
  const jira = createJiraAdapter({
    requestJira: async (url) => (url.value === '/rest/api/3/search/jql' ? res({ issues, isLast: true })
      : url.value.startsWith('/rest/api/3/mypermissions') ? res({ permissions: { ADMINISTER: { havePermission: true } } })
        : res([])),
  });
  const confluence = createConfluenceAdapter({ requestConfluence: async () => res({}) });
  const drift = createDriftService({ storage, appJira: jira, userJira: jira, twg });
  const handlers = createHandlers({ twg, jira, confluence, storage, drift });
  const context = { accountId: 'viewer', cloudId: 'cid', extension: { type: 'jira:globalPage' } };
  return { storage, call: (name, payload = {}) => handlers[name]({ payload, context }) };
}

const LIVE_ISSUES = [
  live(1, 'Finance laptop refresh — $3,200', 'u-fin', '3,200', 'GOAL-1'),
  live(2, 'Ops offsite venue — $8,400', 'u-ops', '8,400', 'GOAL-2'),
  live(3, 'Ops monitoring renewal — $1,100', 'u-ops', '1,100', 'GOAL-2'),
];

test('Forge workspace load with live Teams and live Goals returns every field the Jira UI reads', async () => {
  const site = liveSite({ issues: LIVE_ISSUES });
  const ctx = await site.call('getWorkspaceContext');
  assert.equal(ctx.ok, true);
  assert.equal(ctx.data.extensionType, 'jira:globalPage');
  assert.ok(Array.isArray(ctx.data.samplePolicies) && ctx.data.samplePolicies.length > 0);

  const run = await site.call('runRehearsal', { text: SAMPLE_POLICIES.find((p) => p.id === 'goal-backed').text, announcementTeam: 'Operations' });
  assert.equal(run.ok, true);
  const d = run.data;
  assert.equal(d.mode, 'jira');
  assert.equal(d.requests.length, 3);
  assert.deepEqual(d.knownTeams, ['Finance', 'Operations']);
  assert.deepEqual([...new Set(d.requests.flatMap((r) => r.teams))].sort(), ['Finance', 'Operations']);
  const goals = d.requests.flatMap((r) => r.goals);
  assert.deepEqual([...new Set(goals.map((g) => g.key))].sort(), ['GOAL-1', 'GOAL-2']);
  assert.ok(d.requests.every((r) => r.goalProvenance === 'TEAMWORK_GRAPH_LIVE'));
  assert.ok(goals.every((g) => typeof g.id === 'string' && (g.state === null || typeof g.state === 'string')));
  assert.ok(goals.some((g) => g.state === 'AT_RISK'));
  for (const key of ['teams', 'goals', 'space', 'goalUpdates']) assert.equal(typeof d.graphEdges[key].status, 'string');
  assert.ok(Array.isArray(d.graphEdges.space.linkedTeams));
  assert.ok(Array.isArray(d.warnings));
  assert.ok(d.result && Array.isArray(d.result.traces) && d.result.summary);

  const drift = await site.call('getWeeklyDrift');
  assert.equal(drift.ok, true);
  assert.equal(drift.data.hasActiveRule, false);
  assert.equal(typeof drift.data.dollarsAtRisk, 'number');
  const gate = await site.call('getWorkflowGate');
  assert.equal(gate.ok, true);
});

test('a Jira search with 0 matching issues answers knownTeams: [] (the UI must fall back without crashing)', async () => {
  const site = liveSite({ issues: [] });
  const run = await site.call('runRehearsal', { text: SAMPLE_POLICIES[0].text });
  assert.equal(run.ok, true);
  assert.equal(run.data.requests.length, 0);
  assert.deepEqual(run.data.knownTeams, []);
});

test('the Jira UI references no identifier that the policy-pack refactor removed', () => {
  const src = readFileSync(new URL('../web/src/useRehearsal.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /\bLEDGER_TEAMS\b/);
  assert.doesNotMatch(src, /\bSAMPLE_POLICIES\b/);
  assert.match(src, /FALLBACK_TEAMS/);
});

test('amount is read from the summary only when nothing else states it and it is unambiguous', () => {
  assert.equal(amountFromSummary('Quarterly vendor renewal — $25,000').amount, 25000);
  assert.equal(amountFromSummary('Renewal USD 1,200.50').amount, 1200.5);
  assert.equal(amountFromSummary('Renewal 900 EUR').amount, 900);
  assert.equal(amountFromSummary('Renewal $100 or $200'), null);
  assert.equal(amountFromSummary('Renewal 25000'), null);
  const base = { id: '10004', key: 'PUR-4', fields: { summary: 'Quarterly vendor renewal — $25,000', reporter: { accountId: 'u1' }, labels: [] } };
  assert.equal(mapIssue({ ...base, fields: { ...base.fields, description: null } }, {}).amount, 25000);
  assert.equal(mapIssue({ ...base, fields: { ...base.fields, description: doc('Amount: $300') } }, {}).amount, 300);
});

async function gateFor(ruleText, issue) {
  const storage = createStorage({ kvs: fakeKvs() });
  if (ruleText) await storage.saveActiveRule({ policyText: ruleText, digest: 'digest-burn' });
  const appJira = createJiraAdapter({
    requestJira: async (url) => (url.value.endsWith('/field') ? res([]) : issue ? res(issue) : res({}, 404)),
  });
  return createPolicyValidator({ storage, appJira, log: { error() {} } });
}
const PUR4 = { id: '10004', key: 'PUR-4', fields: { summary: 'Quarterly vendor renewal — $25,000', reporter: { accountId: 'u1', displayName: 'U' }, created: '2026-12-20T00:00:00Z', status: { name: 'To Do' }, project: { key: 'PUR' }, labels: [], description: null }, changelog: { histories: [] } };

test('rehearsal-policy-gate blocks PUR-4 "Quarterly vendor renewal — $25,000" under every published sample rule', async () => {
  const known = { ...PUR4, fields: { ...PUR4.fields, description: doc('Vendor status: approved\nCategory: hardware') } };
  for (const p of SAMPLE_POLICIES) {
    // Facts an earlier sentence needs come first, and are named.
    assert.match((await (await gateFor(p.text, PUR4))({ issue: { key: 'PUR-4' } })).errorMessage, /Missing: .*the category/);
    const validate = await gateFor(p.text, known);
    const out = await validate({ issue: { key: 'PUR-4' }, transition: { name: 'Done' } });
    assert.equal(out.result, false, p.id);
    assert.match(out.errorMessage, /^Blocked by Rehearsal \(/);
    assert.match(out.errorMessage, /Needs VP approval: Requests over \$10,000 need VP approval\./);
    assert.match(out.errorMessage, /Reference: [0-9a-f]{10}\./);
  }
});

test('rehearsal-policy-gate blocks PUR-4 when no rule is published, and a label changes nothing', async () => {
  assert.match((await (await gateFor(null, PUR4))({ issue: { key: 'PUR-4' } })).errorMessage, /No spending rule is published/);
  const labelled = { ...PUR4, fields: { ...PUR4.fields, description: doc('Vendor status: approved\nCategory: hardware'), labels: ['rehearsal-approved', 'finance-approved'] } };
  assert.match((await (await gateFor(SAMPLE_POLICIES[0].text, labelled))({ issue: { key: 'PUR-4' } })).errorMessage, /Needs VP approval/);
});

test('rehearsal-policy-gate fails closed when a fact an earlier sentence needs is unknown', async () => {
  for (const summary of ['Office snacks — $300', 'Quarterly vendor renewal']) {
    const out = await (await gateFor(SAMPLE_POLICIES[0].text, { ...PUR4, fields: { ...PUR4.fields, summary } }))({ issue: { key: 'PUR-4' } });
    assert.equal(out.result, false, summary);
    assert.match(out.errorMessage, /Missing: /);
  }
});
