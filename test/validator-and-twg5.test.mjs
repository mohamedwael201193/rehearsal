import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPolicyValidator, BYPASS_LABELS } from '../src/forge/validator.js';
import { createStorage } from '../src/forge/storage.js';
import { createJiraAdapter } from '../src/forge/jira-adapter.js';
import { createTwgClient } from '../src/forge/twg-client.js';
import { suggestFixes } from '../src/engine/smallest-fix.js';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { computeGraphImpact } from '../src/engine/replay-engine.js';
import { Q4_FINANCE_LEDGER, SAMPLE_POLICIES } from '../src/data/q4-finance-ledger.js';
import { applySampleGoalLinks, SAMPLE_SPACE_TEAMS, SAMPLE_GOALS } from '../src/data/sample-graph.js';
import { fakeKvs } from './fake-kvs.mjs';

const POLICY = [
  'Gift cards are always refused.',
  'Purchases over $5,000 need VP approval.',
  'Requests up to $200 from approved vendors are auto-approved.',
  'Everything else needs Finance approval.',
].join('\n');

const doc = (text) => ({ type: 'doc', content: text.split('\n').map((line) => ({ type: 'paragraph', content: [{ type: 'text', text: line }] })) });

function issue(key, lines, labels = []) {
  return {
    id: key.replace(/\D/g, ''), key,
    fields: {
      summary: 'Purchase request', reporter: { accountId: 'rep', displayName: 'Rep' }, created: '2026-10-01T00:00:00Z',
      status: { name: 'Open' }, labels, project: { key: key.split('-')[0] }, description: doc(lines.join('\n')),
    },
    changelog: { histories: [] },
  };
}

const res = (json, status = 200) => ({ ok: status < 400, status, json: async () => json });

async function gate({ rule = { policyText: POLICY, digest: 'digest-1' }, issues = {}, graphCalls = [] } = {}) {
  const storage = createStorage({ kvs: fakeKvs() });
  if (rule) await storage.saveActiveRule(rule);
  const appJira = createJiraAdapter({
    requestJira: async (url) => {
      const u = url.value;
      if (u.endsWith('/field')) return res([]);
      const key = decodeURIComponent(u.match(/issue\/([^?]+)/)?.[1] ?? '');
      return issues[key] ? res(issues[key]) : res({}, 404);
    },
  });
  const validate = createPolicyValidator({ storage, appJira, log: { error() {} } });
  return { validate, graphCalls };
}

test('workflow gate: no published rule allows the transition', async () => {
  const { validate } = await gate({ rule: null, issues: { 'PUR-1': issue('PUR-1', ['Amount: $50', 'Category: gift cards']) } });
  assert.deepEqual(await validate({ issue: { key: 'PUR-1' }, transition: { name: 'Approve' } }), { result: true });
});

test('workflow gate: REFUSED blocks with the matched clause and a receipt', async () => {
  const { validate } = await gate({ issues: { 'PUR-1': issue('PUR-1', ['Amount: $50', 'Category: gift cards']) } });
  const out = await validate({ issue: { key: 'PUR-1' }, transition: { name: 'Approve' } });
  assert.equal(out.result, false);
  assert.match(out.errorMessage, /^Blocked by Rehearsal policy \(/);
  assert.match(out.errorMessage, /Refused by policy — Gift cards are always refused\./);
  assert.match(out.errorMessage, /Receipt: [0-9a-f]{10}\./);
});

test('workflow gate: VP approval without a bypass label blocks', async () => {
  const { validate } = await gate({ issues: { 'PUR-2': issue('PUR-2', ['Amount: $7,500', 'Vendor status: approved', 'Category: hardware']) } });
  const out = await validate({ issue: { key: 'PUR-2' } });
  assert.equal(out.result, false);
  assert.match(out.errorMessage, /Needs VP approval — Purchases over \$5,000 need VP approval\./);
});

test('workflow gate: Finance review without a bypass label blocks', async () => {
  const { validate } = await gate({ issues: { 'PUR-3': issue('PUR-3', ['Amount: $3,000', 'Vendor status: approved', 'Category: hardware']) } });
  const out = await validate({ issue: { key: 'PUR-3' } });
  assert.equal(out.result, false);
  assert.match(out.errorMessage, /Needs Finance review/);
});

test('workflow gate: rehearsal-approved or finance-approved label allows a blocked request', async () => {
  for (const label of BYPASS_LABELS) {
    const { validate } = await gate({ issues: { 'PUR-2': issue('PUR-2', ['Amount: $7,500', 'Vendor status: approved', 'Category: hardware'], [label]) } });
    assert.deepEqual(await validate({ issue: { key: 'PUR-2' } }), { result: true }, label);
  }
});

test('workflow gate: AUTO_APPROVED allows the transition', async () => {
  const { validate } = await gate({ issues: { 'PUR-4': issue('PUR-4', ['Amount: $400', 'Vendor status: approved'], []) } });
  // Support team is unknown, so use a policy whose auto-approve does not depend on the team.
  const auto = await gate({
    rule: { policyText: 'Requests up to $1,000 from approved vendors are auto-approved.\nEverything else needs Finance approval.', digest: 'd' },
    issues: { 'PUR-4': issue('PUR-4', ['Amount: $400', 'Vendor status: approved']) },
  });
  assert.deepEqual(await auto.validate({ issue: { key: 'PUR-4' } }), { result: true });
  void validate;
});

test('workflow gate: a goal-dependent verdict blocks when every possible goal outcome is blocking', async () => {
  // $1,500: if not linked to a goal it needs VP approval; if linked, "everything else" sends it to Finance.
  // Either way the transition needs an approval, so the gate blocks without reading the graph.
  const { validate } = await gate({
    rule: { policyText: 'Purchases over $1,000 not linked to a goal need VP approval.\nEverything else needs Finance approval.', digest: 'd' },
    issues: { 'PUR-5': issue('PUR-5', ['Amount: $1,500', 'Vendor status: approved']) },
  });
  const out = await validate({ issue: { key: 'PUR-5' } });
  assert.equal(out.result, false);
  assert.match(out.errorMessage, /Needs Finance review/);
});

test('workflow gate: a goal-dependent verdict stays allowed when a goal link could auto-approve it', async () => {
  const { validate } = await gate({
    rule: { policyText: 'Requests linked to a goal are auto-approved.\nEverything else needs Finance approval.', digest: 'd' },
    issues: { 'PUR-6': issue('PUR-6', ['Amount: $1,500', 'Vendor status: approved']) },
  });
  assert.deepEqual(await validate({ issue: { key: 'PUR-6' } }), { result: true });
});

test('workflow gate: unreadable issue or storage failure fails open', async () => {
  const { validate } = await gate({ issues: {} });
  assert.deepEqual(await validate({ issue: { key: 'PUR-404' } }), { result: true });
  assert.deepEqual(await validate({}), { result: true });
  const broken = createPolicyValidator({ storage: { getActiveRule: async () => { throw new Error('down'); } }, appJira: null, log: { error() {} } });
  assert.deepEqual(await broken({ issue: { key: 'PUR-1' } }), { result: true });
});

test('workflow gate: another project is not gated by a project-scoped rule', async () => {
  const { validate } = await gate({
    rule: { policyText: POLICY, digest: 'd', projectKey: 'FIN' },
    issues: { 'PUR-1': issue('PUR-1', ['Amount: $50', 'Category: gift cards']) },
  });
  assert.deepEqual(await validate({ issue: { key: 'PUR-1' } }), { result: true });
});

test('manifest declares the optional workflow validator and its function', () => {
  const manifest = readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8');
  assert.match(manifest, /jira:workflowValidator:\n\s+- key: rehearsal-policy-gate/);
  assert.match(manifest, /function: policyGate/);
  assert.match(manifest, /handler: index\.validatePolicyTransition/);
});

test('fetchGoalUpdates parses atlassianGoalUpdates and names the rehearsal_goalUpdates operation', async () => {
  const calls = [];
  const client = createTwgClient({
    requestTeamworkGraph: async (query, vars, op) => {
      calls.push({ query, vars, op });
      const states = { 'ari:cloud:townsquare:c:goal/a': 'ON_TRACK', 'ari:cloud:townsquare:c:goal/b': 'AT_RISK' };
      return res({ data: { atlassianGoalUpdates: { edges: states[vars.g] ? [{ node: { __typename: 'AtlassianGoalUpdate', newState: states[vars.g], createdAt: '2026-12-01T00:00:00Z' } }] : [] } } });
    },
  });
  const out = await client.fetchGoalUpdates(['ari:cloud:townsquare:c:goal/a', 'ari:cloud:townsquare:c:goal/b', 'ari:cloud:townsquare:c:goal/c']);
  assert.equal(out.status, 'live');
  assert.equal(out.rows['ari:cloud:townsquare:c:goal/a'].state, 'ON_TRACK');
  assert.equal(out.rows['ari:cloud:townsquare:c:goal/b'].state, 'AT_RISK');
  assert.equal(out.rows['ari:cloud:townsquare:c:goal/c'], null);
  assert.ok(calls.every((c) => c.op === 'rehearsal_goalUpdates' && /atlassianGoalUpdates\(goalId: \$g/.test(c.query)));
});

test('fetchGoalUpdates falls back to empty when the scope is missing or the Goals app is absent', async () => {
  const denied = createTwgClient({ requestTeamworkGraph: async () => res({ errors: [{ message: 'scope missing' }] }, 403) });
  const out = await denied.fetchGoalUpdates(['ari:cloud:townsquare:c:goal/a']);
  assert.equal(out.status, 'unavailable');
  assert.equal(out.rows['ari:cloud:townsquare:c:goal/a'], null);
  const empty = createTwgClient({ requestTeamworkGraph: async () => { throw new Error('must not be called'); } });
  assert.deepEqual(await empty.fetchGoalUpdates([]), { status: 'empty', rows: {}, errors: [] });
  assert.deepEqual(await empty.fetchGoalUpdates(['ari:cloud:townsquare:c:goal/a'], { simulateEmpty: true }), { status: 'empty', rows: {}, errors: [] });
});

test('sample goals carry a health state for the goal updates readout', () => {
  assert.ok(SAMPLE_GOALS.every((g) => ['ON_TRACK', 'AT_RISK', 'OFF_TRACK'].includes(g.state)));
});

test('smallest fix suggests whole-dollar thresholds only', () => {
  const fractional = Q4_FINANCE_LEDGER.map((r, i) => ({ ...r, amount: i % 3 === 0 ? r.amount + 0.5 : i % 3 === 1 ? r.amount + 0.99 : r.amount }));
  const sets = [applySampleGoalLinks(Q4_FINANCE_LEDGER, { enabled: true }), applySampleGoalLinks(fractional, { enabled: true })];
  let thresholds = 0;
  for (const requests of sets) {
    for (const p of SAMPLE_POLICIES) {
      for (const goal of ['fewer_undecided', 'fewer_finance', 'no_new_refusals']) {
        const out = suggestFixes({ ast: compilePolicy(p.text), requests, goal, spaceTeams: SAMPLE_SPACE_TEAMS.teams, limit: 5 });
        for (const s of out.suggestions) {
          const m = /Change \$[\d,.]+ to \$([\d,.]+) /.exec(s.label);
          if (!m) continue;
          thresholds++;
          assert.doesNotMatch(m[1], /\./, s.label);
          assert.ok(Number.isInteger(Number(m[1].replace(/,/g, ''))), s.label);
        }
      }
    }
  }
  assert.ok(thresholds > 0);
});

test('graph ablation ladder on the goal-backed draft is 2 -> 6 -> 21 -> 23 undecided', () => {
  const ast = compilePolicy(SAMPLE_POLICIES.find((p) => p.id === 'goal-backed').text);
  const impact = computeGraphImpact({ draft: ast, requests: applySampleGoalLinks(Q4_FINANCE_LEDGER, { enabled: true }), spaceTeams: SAMPLE_SPACE_TEAMS.teams });
  assert.deepEqual(impact.undecided, { full: 2, withoutTeams: 6, withoutGoals: 21, withoutGraph: 23 });
});
