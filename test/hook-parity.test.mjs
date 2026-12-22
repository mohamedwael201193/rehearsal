// The digest on screen must be the one the server publishes for the same inputs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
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
