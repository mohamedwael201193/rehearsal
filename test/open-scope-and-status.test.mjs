import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { replay, evaluateRequest, gateOutcome } from '../src/engine/replay-engine.js';
import { policyStatus } from '../src/engine/policy-status.js';
import { testOpenScope } from '../src/engine/open-scope.js';
import { suggestFixes } from '../src/engine/smallest-fix.js';
import { createHandlers } from '../src/forge/handlers.js';
import { createRovoActions } from '../src/forge/rovo-actions.js';
import { TOOLS } from '../mcp/tools.mjs';

const UNREAD = 'Purple elephants sing loudly.';
const request = (id, amount, extra = {}) => ({ id, amount, currency: 'USD', previousOutcome: 'NEEDS_FINANCE', ...extra });
const clause = (id, extra = {}) => ({
  id, index: Number(id.slice(1)) - 1, enabled: true, kind: 'rule', verdict: 'NEEDS_VP', rawText: `Sentence ${id}.`, exceptions: [], tokens: [], ...extra,
  conditions: { amount: null, teams: [], vendorStatus: [], categories: [], recurring: null, emergency: null, ...extra.conditions },
});
const over = (min) => ({ min, max: null, minInclusive: false, maxInclusive: false, currency: 'USD' });
const ast = (...clauses) => ({ version: 1, source: '', clauses, diagnostics: [] });

test('an uncovered request keeps today\'s answer and names no approver', () => {
  const draft = ast(clause('c1', { approver: 'CFO', conditions: { amount: over(1000) } }));
  const out = replay({ draft, requests: [request('a', 10), request('b', 20, { previousOutcome: null }), request('c', 5000)] });
  const [a, b] = out.traces;
  assert.deepEqual([a.rehearsedOutcome, a.flipDirection, a.notCovered, a.missingFacts, a.approver], ['NEEDS_FINANCE', 'UNCHANGED', true, [], undefined]);
  assert.deepEqual([b.rehearsedOutcome, b.notCovered, b.missingFacts], ['UNDECIDED', true, ['policy_coverage']]);
  assert.deepEqual(out.summary.notCovered, { count: 2, kept: 1 });
  const single = evaluateRequest(draft, request('a', 10));
  assert.deepEqual([single.verdict, single.notCovered, single.missingFacts], ['UNDECIDED', true, ['policy_coverage']]);
  assert.equal(gateOutcome(draft, request('a', 10), new Set(['NEEDS_VP'])).certain, false);
  const unknown = evaluateRequest(draft, request('d', null));
  assert.deepEqual([unknown.missingFacts, unknown.notCovered], [['amount'], undefined]);
});

test('limiting words: a mention leaves it open, silence does not apply it, and both are stated', () => {
  const draft = ast(clause('c1', { conditions: { scopeText: ['construction contracts'] } }));
  const out = replay({
    draft,
    requests: [
      request('a', 10, { summary: 'Construction of a mezzanine' }), request('b', 10, { summary: 'Contract renewal' }),
      request('c', 10, { scopes: ['Construction Contracts'] }), request('d', 10, { summary: 'Construction', scopes: [] }),
    ],
  });
  assert.deepEqual(out.traces.map((t) => t.rehearsedOutcome), ['UNDECIDED', 'NEEDS_FINANCE', 'NEEDS_VP', 'NEEDS_FINANCE']);
  assert.deepEqual(out.traces[0].missingFacts, ['scope']);
  assert.deepEqual(out.summary.openScope, [{ clauseId: 'c1', text: 'construction contracts', mentioned: 1, notMentioned: 1 }]);
  assert.equal(testOpenScope({ summary: 'Two vehicles' }, 'company vehicle').state, 'unknown');
  assert.equal(testOpenScope({ summary: 'x' }, 'services').state, false);
  assert.equal(testOpenScope({ summary: 'x' }, 'services', { hasAmount: true }).state, 'unknown');
});

test('several limiting entries must all hold, and an unmentioned exception is reported', () => {
  const both = ast(clause('c1', { conditions: { scopeText: ['construction', 'overseas'] } }));
  assert.equal(replay({ draft: both, requests: [request('a', 1, { summary: 'construction' })] }).traces[0].notCovered, true);
  const excepted = ast(clause('c1', { exceptions: [{ conditions: { scopeText: ['emergency repairs'] } }] }));
  const out = replay({ draft: excepted, requests: [request('a', 1, { summary: 'laptops' })] });
  assert.equal(out.traces[0].rehearsedOutcome, 'NEEDS_VP');
  assert.equal(out.summary.openScope[0].notMentioned, 1);
});

test('duties are counted and never decide; "X or Y" is one lane', () => {
  const draft = ast(
    clause('c1', { kind: 'requirement', verdict: null, requires: [{ type: 'quotes', count: 3, text: 'three quotes' }], conditions: { amount: over(100) } }),
    clause('c2', { approvers: ['CFO', 'CEO'], approversMode: 'any', requires: [{ type: 'contract', text: 'a contract' }], conditions: { amount: over(1000) } }),
  );
  const out = replay({ draft, requests: [request('a', 500), request('b', 5000), request('c', null)] });
  assert.equal(out.traces[0].notCovered, true);
  assert.equal(out.traces[1].approversMode, 'any');
  assert.ok(out.routing.lanes.some((l) => l.lane === 'CFO or CEO' && l.after === 1));
  assert.deepEqual(out.summary.requirements, [
    { clauseId: 'c1', applies: 2, unknown: 1, amount: 5500 }, { clauseId: 'c2', applies: 1, unknown: 1, amount: 5000 },
  ]);
  assert.deepEqual(out.clauses.map((c) => c.clauseId), ['c2']);
});

test('policy status tells nothing understood from partly understood', () => {
  const none = policyStatus(compilePolicy(UNREAD));
  assert.deepEqual([none.canReplay, none.complete, none.decisionRules], [false, false, 0]);
  assert.equal(none.notUnderstood[0].sentence, UNREAD);
  assert.ok(none.message);
  const part = policyStatus(compilePolicy(`${UNREAD}\nEverything else goes to Finance.`));
  assert.deepEqual([part.canReplay, part.complete], [true, false]);
  assert.equal(policyStatus(compilePolicy('Everything else goes to Finance.')).message, null);
  const fix = suggestFixes({ ast: compilePolicy(UNREAD), requests: [request('a', 1)], goal: 'fewer_finance' });
  assert.doesNotMatch(fix.message, /already meets/);
});

const NO_COUNTS = /"(outcomes|byOutcome|undecided|changed|flipped|requests|total|steps)":/;
const jira = { fetchRequests: async () => ({ requests: [], source: 'JIRA_LIVE', label: '', fetched: 0, skipped: 0, truncated: false }), currentUserName: async () => null };
const storage = { getOverrides: async () => ({}), getActiveRule: async () => null };
const twg = { resolveTeams: async () => ({ byAccount: {}, status: 'empty', errors: [], teamAris: [] }) };

test('resolvers: NEEDS_WORDING has no counts and cannot be published', async () => {
  const handlers = createHandlers({ jira, storage, twg, confluence: {} });
  const context = { accountId: 'v' };
  const { data } = await handlers.runRehearsal({ payload: { text: UNREAD, mode: 'ledger' }, context });
  assert.deepEqual([data.status, data.result, data.summary, data.traces, data.graphImpact], ['NEEDS_WORDING', null, null, null, null]);
  assert.equal(data.requests.length, 48);
  assert.ok(data.ast.clauses.length);
  const fixes = await handlers.suggestFixes({ payload: { text: UNREAD, mode: 'ledger' }, context });
  assert.deepEqual([fixes.data.status, fixes.data.suggestions, fixes.data.baseMetric], ['NEEDS_WORDING', [], null]);
  const published = await handlers.publishToConfluence({ payload: { text: UNREAD, mode: 'ledger', spaceId: '1' }, context });
  assert.equal(published.error.code, 'PUBLISH_REFUSED');
});

test('Rovo actions: NEEDS_WORDING has no counts', async () => {
  const actions = createRovoActions({ jira, storage, twg, confluence: {} });
  const context = { accountId: 'v' };
  for (const out of [await actions.rehearsePolicyDraft({ policyText: UNREAD }, context), await actions.ablateTeamworkGraph({ policyText: UNREAD }, context)]) {
    assert.equal(out.status, 'NEEDS_WORDING', JSON.stringify(out));
    assert.doesNotMatch(JSON.stringify(out), NO_COUNTS);
  }
});

test('MCP tools: every tool answers NEEDS_WORDING without counts', async () => {
  Object.assign(process.env, { JIRA_BASE_URL: 'https://example.atlassian.net', FORGE_EMAIL: 'a@example.com', FORGE_API_TOKEN: 'x' });
  for (const { definition, run } of TOOLS) {
    const out = await run({ policyText: UNREAD });
    assert.equal(out.status, 'NEEDS_WORDING', definition.name);
    assert.doesNotMatch(JSON.stringify({ ...out, clauses: undefined }), NO_COUNTS, definition.name);
    for (const name of definition.outputSchema.required) assert.ok(Object.hasOwn(out, name), `${definition.name} ${name}`);
  }
});
