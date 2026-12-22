import test from 'node:test';
import assert from 'node:assert/strict';
import { compilePolicy, createHistory } from '../src/engine/policy-compiler.js';
import { replay, evaluateRequest, computeGraphImpact } from '../src/engine/replay-engine.js';
import { createReceipt, verifyReceipt } from '../src/engine/receipt.js';
import { suggestFixes } from '../src/engine/smallest-fix.js';
import { Q4_FINANCE_LEDGER, SAMPLE_POLICIES } from '../src/data/q4-finance-ledger.js';
import { applySampleGoalLinks, SAMPLE_SPACE_TEAMS } from '../src/data/sample-graph.js';
import { createTwgClient } from '../src/forge/twg-client.js';
import { createStorage } from '../src/forge/storage.js';
import { createDriftService } from '../src/forge/drift.js';
import { createHandlers } from '../src/forge/handlers.js';

const mockRes = (json, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => json,
});

function makeMemKvs() {
  const map = new Map();
  return {
    get: async (k) => map.get(k),
    set: async (k, v) => { map.set(k, v); },
    query: () => {
      let prefix = '';
      let lim = 50;
      return {
        where(_field, cond) { prefix = cond?.values?.[0] ?? ''; return this; },
        limit(n) { lim = n; return this; },
        cursor() { return this; },
        async getMany() {
          const results = [...map.entries()]
            .filter(([k]) => k.startsWith(prefix))
            .slice(0, lim)
            .map(([key, value]) => ({ key, value }));
          return { results, nextCursor: null };
        },
      };
    },
  };
}

// =========================================================================
// Upgrade #1: Goal-linked policy clauses, 3-valued goal_link, TWG safety rules,
// "Remove this edge" ablation math, receipt digest isolation, CW-9 empty polish
// =========================================================================

test('compiler understands "linked to a goal" and "not linked to a goal"', () => {
  const text = [
    'Purchases over $1,000 not linked to a goal need VP approval.',
    'Marketing requests under $2,000 linked to a goal from approved vendors are auto-approved.',
    'Everything else goes to Finance.',
  ].join('\n');
  const ast = compilePolicy(text);
  assert.deepEqual(ast.diagnostics.filter((d) => d.severity === 'error'), []);
  assert.equal(ast.clauses[0].conditions.goalLinked, false);
  assert.equal(ast.clauses[1].conditions.goalLinked, true);
  assert.equal(ast.clauses[2].kind, 'fallback');
});

test('3-valued goal_link: true, false, and unknown (missing) behave safely', () => {
  const ast = compilePolicy([
    'Purchases over $1,000 not linked to a goal need VP approval.',
    'Everything else goes to Finance.',
  ].join('\n'));

  const linked = evaluateRequest(ast, { id: 'r1', amount: 1500, currency: 'USD', goalLinked: true });
  assert.equal(linked.verdict, 'NEEDS_FINANCE');

  const unlinked = evaluateRequest(ast, { id: 'r2', amount: 1500, currency: 'USD', goalLinked: false });
  assert.equal(unlinked.verdict, 'NEEDS_VP');

  const unknown = evaluateRequest(ast, { id: 'r3', amount: 1500, currency: 'USD', goalLinked: null });
  assert.equal(unknown.verdict, 'UNDECIDED');
  assert.ok(unknown.missingFacts.includes('goal_link'));
});

test('removing the goals edge makes exactly the goal-dependent requests undecided', () => {
  const goalDraft = SAMPLE_POLICIES.find((p) => p.id === 'goal-backed');
  const ast = compilePolicy(goalDraft.text);
  const withGoals = applySampleGoalLinks(Q4_FINANCE_LEDGER, { enabled: true });
  const withoutGoals = applySampleGoalLinks(Q4_FINANCE_LEDGER, { enabled: false });

  const full = replay({ draft: ast, requests: withGoals, spaceTeams: SAMPLE_SPACE_TEAMS.teams });
  const ablated = replay({ draft: ast, requests: withoutGoals, spaceTeams: SAMPLE_SPACE_TEAMS.teams });
  const impact = computeGraphImpact({ draft: ast, requests: withGoals, spaceTeams: SAMPLE_SPACE_TEAMS.teams });

  assert.ok(impact.goals.answersDecided > 0, 'Goal-backed draft must have goal-decided answers');
  assert.equal(ablated.summary.undecided - full.summary.undecided, impact.goals.answersDecided);
  assert.ok(impact.space.missedTeams.length > 0, 'Space audience edge must detect missed teams');
});

test('twg-client requestGoals safety rule: empty/denied never produces confident false', async () => {
  // Missing scope returns empty edges silently for every issue -> anyGoalFound must be false
  const emptyClient = createTwgClient({
    requestTeamworkGraph: async () => mockRes({ data: { jiraWorkItemGoals: { edges: [], pageInfo: { hasNextPage: false } } } }),
  });
  const emptyRes = await emptyClient.requestGoals(['101', '102'], { cloudId: 'cloud-1' });
  assert.equal(emptyRes.status, 'empty');
  assert.equal(emptyRes.anyGoalFound, false);
  assert.equal(emptyRes.complete, false);

  // When at least one issue has a goal, anyGoalFound is true so unlinked issues can be marked false
  const liveClient = createTwgClient({
    requestTeamworkGraph: async (_q, vars) => {
      if (vars.id.endsWith('/101')) {
        return mockRes({
          data: {
            jiraWorkItemGoals: {
              edges: [{ node: { __typename: 'AtlassianGoal', id: 'g1', key: 'GOAL-1', name: 'Launch', archived: false } }],
              pageInfo: { hasNextPage: false },
            },
          },
        });
      }
      return mockRes({ data: { jiraWorkItemGoals: { edges: [], pageInfo: { hasNextPage: false } } } });
    },
  });
  const liveRes = await liveClient.requestGoals(['101', '102'], { cloudId: 'cloud-1' });
  assert.equal(liveRes.status, 'live');
  assert.equal(liveRes.anyGoalFound, true);
  assert.equal(liveRes.rows['101'].length, 1);
  assert.equal(liveRes.rows['102'].length, 0);
});

test('twg-client teamRoster marks complete=false on truncated/errored pagination', async () => {
  const halfPaged = createTwgClient({
    requestTeamworkGraph: async () => mockRes({
      data: {
        atlassianTeamMembers: {
          edges: [{ node: { __typename: 'AtlassianUser', accountId: 'u1', name: 'User 1' } }],
          pageInfo: { hasNextPage: true, endCursor: 'c1' },
        },
      },
    }),
  });
  const res = await halfPaged.teamRoster([{ id: 'ari:cloud:identity::team/t1', displayName: 'Marketing' }]);
  assert.equal(res.complete, false);
  assert.equal(res.rows['ari:cloud:identity::team/t1'].complete, false);
});

test('twg-client spaceTeams returns linked team names', async () => {
  const client = createTwgClient({
    requestTeamworkGraph: async () => mockRes({
      data: {
        atlassianTeamsBySpace: {
          edges: [{ node: { __typename: 'AtlassianTeam', id: 't1', displayName: 'Finance' } }],
          pageInfo: { hasNextPage: false },
        },
      },
    }),
  });
  const res = await client.spaceTeams(['ari:cloud:confluence:cloud-1:space/123']);
  assert.equal(res.status, 'live');
  assert.deepEqual(res.teams, ['Finance']);
});

test('receipt digest includes goal facts only when a rule uses goalLinked', () => {
  const noGoalAst = compilePolicy(SAMPLE_POLICIES[0].text);
  const withGoalAst = compilePolicy(SAMPLE_POLICIES.find((p) => p.id === 'goal-backed').text);
  const reqsA = applySampleGoalLinks(Q4_FINANCE_LEDGER, { enabled: true });
  const reqsB = applySampleGoalLinks(Q4_FINANCE_LEDGER, { enabled: false });

  // Without goal clauses: twgSnapshotHash must be identical regardless of goalLinked facts
  const r1 = createReceipt({ ast: noGoalAst, requests: reqsA, result: replay({ draft: noGoalAst, requests: reqsA }), timestamp: '2026-12-22T00:00:00Z', mode: 'ledger' });
  const r2 = createReceipt({ ast: noGoalAst, requests: reqsB, result: replay({ draft: noGoalAst, requests: reqsB }), timestamp: '2026-12-22T00:00:00Z', mode: 'ledger' });
  assert.equal(r1.twgSnapshotHash, r2.twgSnapshotHash);

  // With goal clauses: twgSnapshotHash MUST change when goal facts change, and verifyReceipt passes
  const g1 = createReceipt({ ast: withGoalAst, requests: reqsA, result: replay({ draft: withGoalAst, requests: reqsA }), timestamp: '2026-12-22T00:00:00Z', mode: 'ledger' });
  const g2 = createReceipt({ ast: withGoalAst, requests: reqsB, result: replay({ draft: withGoalAst, requests: reqsB }), timestamp: '2026-12-22T00:00:00Z', mode: 'ledger' });
  assert.notEqual(g1.twgSnapshotHash, g2.twgSnapshotHash);
  assert.equal(verifyReceipt(g1, { ast: withGoalAst, requests: reqsA }).valid, true);
});

test('CW-9 empty-state polish: 0 Jira requests never emits TEAMS_INCOMPLETE warning', async () => {
  const storage = createStorage({ kvs: makeMemKvs() });
  const handlers = createHandlers({
    storage,
    twg: { resolveTeams: async () => ({ byAccount: {}, status: 'empty', errors: [] }) },
    jira: {
      fetchRequests: async () => ({ requests: [], source: 'JIRA_LIVE', label: 'Live Jira: 0 purchase requests', fetched: 0, skipped: 0, truncated: false }),
      currentUserName: async () => 'Test',
      canEditTeams: async () => true,
    },
    confluence: {},
  });
  const res = await handlers.runRehearsal({
    payload: { text: SAMPLE_POLICIES[0].text, mode: 'jira' },
    context: { accountId: 'u-1' },
  });
  assert.equal(res.ok, true);
  assert.equal(res.data.warnings.some((w) => w.code === 'TEAMS_INCOMPLETE'), false);
});

// =========================================================================
// Upgrade #2: Live rule check on every request + weekly drift
// =========================================================================

test('drift onRequestEvent is idempotent on duplicate events and respects privacy boundary', async () => {
  const storage = createStorage({ kvs: makeMemKvs() });
  await storage.saveActiveRule({
    policyText: 'Purchases over $1,000 not linked to a goal need VP approval.\nEverything else goes to Finance.',
    digest: 'dig-123',
    pageId: 'p-1',
    projectKey: 'FIN',
  });

  let twgCalls = 0;
  const fakeIssue = {
    id: '501', key: 'FIN-501', summary: 'New laptops', amount: 2500, currency: 'USD',
    requester: { accountId: 'u-1', displayName: 'Alice' }, previousOutcome: 'AUTO_APPROVED',
  };
  const drift = createDriftService({
    storage,
    appJira: { fetchSingleRequest: async () => fakeIssue },
    userJira: { fetchSingleRequest: async () => fakeIssue },
    twg: {
      resolveTeams: async () => { twgCalls++; return { byAccount: { 'u-1': { teams: ['Engineering'], provenance: 'TEAMWORK_GRAPH_LIVE' } } }; },
      requestGoals: async () => { twgCalls++; return { status: 'live', anyGoalFound: true, rows: { '501': [] } }; },
    },
  });

  // Trigger runs twice for the same issue -> never calls TWG, stores 1 record marked WAITING_FOR_GRAPH
  await drift.onRequestEvent({ issue: { key: 'FIN-501', fields: { project: { key: 'FIN' } } } });
  await drift.onRequestEvent({ issue: { key: 'FIN-501', fields: { project: { key: 'FIN' } } } });
  assert.equal(twgCalls, 0, 'Trigger must never call Teamwork Graph');

  const weekly = await drift.getWeeklyDrift({});
  assert.equal(weekly.total, 1, 'Duplicate events must overwrite into a single record');
  assert.equal(weekly.waitingForGraph, 1);

  // Other project is ignored
  const skip = await drift.onRequestEvent({ issue: { key: 'OTHER-9', fields: { project: { key: 'OTHER' } } } });
  assert.equal(skip.skipped, 'other_project');

  // Opening the issue resolves TWG asUser() and detects DIFFERS (NEEDS_VP vs human AUTO_APPROVED)
  const check = await drift.getIssueCheck({ issueKey: 'FIN-501', viewerId: 'viewer-1', cloudId: 'cloud-1' });
  assert.equal(check.hasActiveRule, true);
  assert.equal(check.verdict, 'NEEDS_VP');
  assert.equal(check.comparison, 'DIFFERS');
  assert.ok(twgCalls > 0);
});

// =========================================================================
// Upgrade #3: Deterministic "Smallest fix" suggester
// =========================================================================

test('suggestFixes returns accurate, verifiable edits and undo restores original digest', () => {
  const ast = compilePolicy(SAMPLE_POLICIES[0].text);
  const history = createHistory(ast);
  const originalReceipt = createReceipt({
    ast: history.current,
    requests: Q4_FINANCE_LEDGER,
    result: replay({ draft: history.current, requests: Q4_FINANCE_LEDGER }),
    timestamp: '2026-12-22T00:00:00Z',
    mode: 'ledger',
  });

  const out = suggestFixes({ ast, requests: Q4_FINANCE_LEDGER, goal: 'fewer_finance', limit: 3 });
  assert.ok(out.testedCount > 0);
  assert.match(out.honestNote, /^Best of \d+ edits tested$/);
  assert.doesNotMatch(out.honestNote, /optimal/i);
  assert.ok(out.suggestions.length > 0);

  for (const s of out.suggestions) {
    const verified = replay({ draft: s.nextAst, requests: Q4_FINANCE_LEDGER });
    assert.equal(verified.finance.after, s.goalAfter, s.label);
    assert.equal(s.goalBefore - verified.finance.after, s.goalDelta, s.label);
  }

  // Apply first suggestion via history, then Undo -> restores exact original contentHash
  history.push(out.suggestions[0].nextAst);
  history.undo();
  const restoredReceipt = createReceipt({
    ast: history.current,
    requests: Q4_FINANCE_LEDGER,
    result: replay({ draft: history.current, requests: Q4_FINANCE_LEDGER }),
    timestamp: '2026-12-22T00:00:00Z',
    mode: 'ledger',
  });
  assert.equal(restoredReceipt.contentHash, originalReceipt.contentHash);
});

test('suggestFixes says "Wording can\'t fix this. Assign a team." when teams are missing', () => {
  const ast = compilePolicy('Marketing requests under $2,000 are auto-approved.\nEverything else goes to Finance.');
  const unknownTeamReqs = [
    { id: 'r1', amount: 500, currency: 'USD', teams: null, requester: { accountId: 'u1', displayName: 'No Team' }, previousOutcome: 'NEEDS_FINANCE' },
  ];
  const out = suggestFixes({ ast, requests: unknownTeamReqs, goal: 'fewer_undecided', limit: 3 });
  // Disabling the team clause DOES reduce undecided; test with a clause that cannot be fixed by wording when only 1 rule exists and no fallback
  const noFallbackAst = compilePolicy('Marketing requests under $2,000 are auto-approved.');
  const out2 = suggestFixes({ ast: noFallbackAst, requests: unknownTeamReqs, goal: 'fewer_undecided', limit: 3 });
  assert.equal(out2.suggestions.length, 0);
  assert.equal(out2.message, "Wording can't fix this. Assign a team.");
});
