// The digest on screen must be the one the server publishes for the same inputs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectOf, projectsOf } from '../src/engine/project-filter.js';
import { createHandlers } from '../src/forge/handlers.js';
import { createReceipt } from '../src/engine/receipt.js';
import { compilePolicy, toggleClause } from '../src/engine/policy-compiler.js';
import { Q4_FINANCE_LEDGER, SAMPLE_POLICIES } from '../src/data/q4-finance-ledger.js';
import { applyTeams, compileDraft, localReplay, publishInput, teamNames } from '../web/src/rehearsalModel.js';

const LEDGER_TEAMS = [...new Set(Q4_FINANCE_LEDGER.flatMap((q) => q.teams ?? []))].sort();
const someone = Q4_FINANCE_LEDGER[0].requester.accountId;
const policy = SAMPLE_POLICIES[0];

const handlers = createHandlers({
  storage: { getOverrides: async () => ({}), saveReceipt: async () => {} },
  confluence: { publish: async () => ({ pageId: '1', version: 1, url: 'u' }) },
});

const cases = {
  'as loaded': {},
  'a sentence disabled': { off: 1 },
  'the fallback disabled': { off: -1 },
  'empty graph': { simulateEmpty: true },
  'empty graph with a team set by hand': { simulateEmpty: true, overrides: { [someone]: ['Legal'] } },
};

for (const [name, { off, simulateEmpty = false, overrides = {} }] of Object.entries(cases)) {
  test(`screen and server digests agree: ${name}`, async () => {
    const knownTeams = teamNames(LEDGER_TEAMS, overrides);
    let stored = compilePolicy(policy.text, { knownTeams: LEDGER_TEAMS });
    if (off !== undefined) stored = toggleClause(stored, stored.clauses.at(off).id, false);
    const ast = compileDraft(stored, knownTeams);
    const requests = applyTeams(Q4_FINANCE_LEDGER, overrides, simulateEmpty);
    const result = localReplay({ ast, requests, announcementTeam: policy.announcementTeam, overrides, simulateEmpty });
    const ownerDecisions = Object.fromEntries(result.traces
      .filter((t) => t.rehearsedOutcome === 'UNDECIDED').map((t) => [t.requestId, 'NEEDS_FINANCE']));
    const payload = publishInput({
      ast, result, source: { mode: 'jira' }, mode: 'ledger', announcementTeam: policy.announcementTeam,
      simulateEmpty, knownTeams, ownerDecisions, target: { spaceId: '1' },
    });
    const server = createHandlers({
      storage: {
        getOverrides: async () => Object.fromEntries(Object.entries(overrides).map(([id, teams]) => [id, { teams }])),
        saveReceipt: async () => {},
      },
      confluence: { publish: async () => ({ pageId: '1', version: 1, url: 'u' }) },
    });
    const out = await (Object.keys(overrides).length ? server : handlers)
      .publishToConfluence({ payload, context: { accountId: 'viewer' } });
    assert.equal(out.ok, true, out.error?.message);
    const local = createReceipt({ ast, requests, result, timestamp: '2026-12-22T00:00:00.000Z', mode: 'ledger' });
    assert.equal(local.contentHash, out.data.receipt.contentHash);
  });
}

test('a rule previewed on one project is published on the same requests', async () => {
  const row = (id, key, amount) => ({
    id, key, summary: key, amount, currency: 'USD', requester: { accountId: 'u', displayName: 'U' }, approver: null, teams: null, teamProvenance: 'UNKNOWN',
    vendorStatus: null, category: null, recurring: false, emergency: false, createdAt: null, decidedAt: null, decisionHours: null, previousOutcome: 'NEEDS_FINANCE', source: 'JIRA_LIVE',
  });
  const all = [row('1', 'RGT-1', 900), row('2', 'RGT-2', 90), row('3', 'OPS_2-3', null)];
  assert.deepEqual(projectsOf([...all, { id: 'x' }]), ['OPS_2', 'RGT']);
  let page = '';
  const server = createHandlers({
    storage: { getOverrides: async () => ({}), saveReceipt: async () => {}, getActiveRule: async () => null },
    twg: { resolveTeams: async () => ({ byAccount: {}, teamAris: [], status: 'empty', errors: [] }) },
    jira: { canEditTeams: async () => false, fetchRequests: async () => ({ requests: all, source: 'JIRA_LIVE', label: 'Live Jira', fetched: 3, skipped: 0, truncated: false }) },
    confluence: { publish: async ({ section }) => { page = section; return { pageId: '1', version: 1, url: 'u' }; } },
  });
  const run = async (onlyProject) => {
    const requests = onlyProject ? all.filter((q) => projectOf(q) === onlyProject) : all;
    const ast = compilePolicy('Purchases over $500 need VP approval.\nEverything else goes to Finance.', { knownTeams: [] });
    const result = localReplay({ ast, requests, announcementTeam: null });
    const payload = publishInput({ ast, result, source: { mode: 'jira' }, mode: 'jira', announcementTeam: null, knownTeams: [], ownerDecisions: {}, onlyProject, target: { spaceId: '1' } });
    return { out: await server.publishToConfluence({ payload, context: { accountId: 'viewer' } }), result };
  };
  const one = await run('RGT');
  assert.equal(one.out.ok, true, one.out.error?.message);
  assert.equal(one.result.traces.length, 2);
  assert.deepEqual(one.out.data.receipt.summaryCounts, createReceipt({ ast: compilePolicy('Purchases over $500 need VP approval.\nEverything else goes to Finance.', { knownTeams: [] }), requests: all.slice(0, 2), result: one.result, timestamp: 't', mode: 'jira' }).summaryCounts);
  assert.match(page, /project RGT only/);
  assert.equal((await run(null)).out.error.code, 'PUBLISH_REFUSED', 'the other project still holds an undecided request');
  assert.equal((await server.runRehearsal({ payload: { text: 'Everything goes to Finance.', onlyProject: 'not a key' }, context: { accountId: 'viewer' } })).error.code, 'BAD_INPUT');
});
