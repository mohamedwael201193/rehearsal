import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateRequest, gateOutcome, replay } from '../src/engine/replay-engine.js';
import { createReceipt, verifyReceipt } from '../src/engine/receipt.js';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { suggestFixes } from '../src/engine/smallest-fix.js';

const DAY = 86400000;
const END = Date.parse('2026-11-14T09:00:00.000Z');
const conditions = (extra) => ({ amount: null, teams: [], vendorStatus: [], categories: [], recurring: null, emergency: null, ...extra });
const cap = (extra = {}) => ({ min: 100, max: null, minInclusive: false, maxInclusive: true, period: 'month', scope: 'team', ...extra });
const policy = (capExtra, extra = {}) => ({
  source: 'cap', clauses: [
    { id: 'c1', index: 0, kind: 'rule', enabled: true, verdict: 'NEEDS_VP', approver: 'CFO', rawText: 'cap', exceptions: [], tokens: [], conditions: conditions({ cap: cap(capExtra), ...extra }) },
    { id: 'c2', index: 1, kind: 'fallback', enabled: true, verdict: 'AUTO_APPROVED', rawText: 'rest', exceptions: [], tokens: [], conditions: conditions() },
  ],
});
const req = (id, ago, amount, extra = {}) => ({
  id, amount, currency: 'USD', teams: ['Marketing'], createdAt: new Date(END - ago).toISOString(), ...extra,
});
const ask = (history, request = req('z', 0, 60), ast = policy()) => evaluateRequest(ast, request, { history });

test('the window includes its far edge and drops one millisecond before it', () => {
  for (const [period, days] of [['week', 7], ['month', 30], ['quarter', 90], ['year', 365]]) {
    const ast = policy({ period });
    assert.equal(ask([req('a', days * DAY, 50)], undefined, ast).verdict, 'NEEDS_VP', period);
    assert.equal(ask([req('a', days * DAY + 1, 50)], undefined, ast).verdict, 'AUTO_APPROVED', period);
  }
});

test('the trace and explanation state the total', () => {
  const out = ask([req('a', DAY, 16140)], req('z', 0, 60), policy({ min: 15000 }));
  assert.deepEqual(out.periodSpend, {
    clauseId: 'c1', scope: 'team', key: 'Marketing', period: 'month', days: 30, total: 16200, limit: 15000, currency: 'USD', requests: 2, lowerBound: false,
  });
  assert.match(out.explanation, /Marketing reached \$16,200 in the 30 days to 14 Nov, over \$15,000\./);
});

test('refused requests do not count and no history is unknown', () => {
  assert.equal(ask([req('a', DAY, 50, { previousOutcome: 'REFUSED' })]).verdict, 'AUTO_APPROVED');
  assert.deepEqual(evaluateRequest(policy(), req('z', 0, 60)).missingFacts, ['period_spend']);
});

test('an unknown earlier amount or team gives a lower bound', () => {
  for (const extra of [{ amount: null }, { teams: null }]) {
    const odd = req('a', DAY, 50, extra);
    assert.deepEqual(ask([odd]).missingFacts, ['period_spend']);
    const over = ask([odd, req('b', DAY, 50)]);
    assert.deepEqual([over.verdict, over.periodSpend.lowerBound], ['NEEDS_VP', true]);
  }
});

test('missing own facts are named', () => {
  assert.deepEqual(ask([], req('z', 0, 60, { createdAt: undefined })).missingFacts, ['created_at']);
  assert.deepEqual(ask([], req('z', 0, null)).missingFacts, ['amount']);
  assert.deepEqual(ask([], req('z', 0, 60, { teams: null })).missingFacts, ['team_membership']);
  assert.deepEqual(ask([], req('z', 0, 60), policy({ scope: 'vendor' })).missingFacts, ['vendor']);
});

test('the highest of several team totals decides and is shown', () => {
  const out = ask([req('a', DAY, 50, { teams: ['Sales'] }), req('b', DAY, 10)], req('z', 0, 60, { teams: ['Marketing', 'Sales'] }));
  assert.deepEqual([out.verdict, out.periodSpend.key, out.periodSpend.total], ['NEEDS_VP', 'Sales', 110]);
});

test('ties in time are ordered by id and input order does not matter', () => {
  const requests = [req('a', 0, 60), req('b', 0, 60), req('c', DAY, 10)];
  const one = replay({ draft: policy(), requests });
  assert.deepEqual(one.traces.map((t) => t.rehearsedOutcome), ['AUTO_APPROVED', 'NEEDS_VP', 'AUTO_APPROVED']);
  assert.deepEqual(replay({ draft: policy(), requests: [...requests].reverse() }), one);
});

test('the gate reads history too', () => {
  const out = gateOutcome(policy(), req('z', 0, 60), new Set(['NEEDS_VP']), { history: [req('a', DAY, 50)] });
  assert.deepEqual([out.verdict, out.certain], ['NEEDS_VP', true]);
});

test('300 seeded histories agree with a plain re-count', () => {
  let seed = 7;
  const rand = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let run = 0; run < 300; run++) {
    const requests = Array.from({ length: 2 + rand(12) }, (_, i) => req(`r${String(i).padStart(2, '0')}`, rand(60) * DAY, 1 + rand(80), {
      teams: [['Marketing', 'Sales'][rand(2)]], ...(rand(6) === 0 && { previousOutcome: 'REFUSED' }),
    }));
    for (const trace of replay({ draft: policy(), requests }).traces) {
      const self = requests.find((r) => r.id === trace.requestId);
      const at = Date.parse(self.createdAt);
      const total = requests.filter((r) => {
        const t = Date.parse(r.createdAt);
        return r === self || (r.teams[0] === self.teams[0] && r.previousOutcome !== 'REFUSED'
          && t >= at - 30 * DAY && (t < at || (t === at && r.id < self.id)));
      }).reduce((sum, r) => sum + r.amount, 0);
      assert.equal(trace.rehearsedOutcome, total > 100 ? 'NEEDS_VP' : 'AUTO_APPROVED', `run ${run} ${self.id}`);
    }
  }
});

test('300 requests under 20 cap clauses stay fast', () => {
  const ast = policy();
  ast.clauses = [...Array.from({ length: 19 }, (_, i) => ({ ...ast.clauses[0], id: `k${i}`, index: i, conditions: conditions({ cap: cap({ min: 1e9 + i }) }) })), ast.clauses[1]];
  const requests = Array.from({ length: 300 }, (_, i) => req(`r${i}`, i * 3600000, 10));
  replay({ draft: ast, requests });
  const start = performance.now();
  replay({ draft: ast, requests });
  assert.ok(performance.now() - start < 50);
});

test('a receipt carries the totals and tampering with one fails', () => {
  const ast = policy();
  const requests = [req('a', DAY, 50, { previousOutcome: 'NEEDS_FINANCE' }), req('z', 0, 60, { previousOutcome: 'NEEDS_FINANCE' })];
  const receipt = createReceipt({ ast, requests, result: replay({ draft: ast, requests }), timestamp: 't', mode: 'sample' });
  assert.equal(receipt.periodTotals[0].total, 110);
  assert.ok(receipt.routing.lanes.some((l) => l.lane === 'CFO' && l.after === 1));
  assert.equal(verifyReceipt(receipt, { ast, requests }).valid, true);
  receipt.periodTotals[0].total = 90;
  assert.ok(verifyReceipt(receipt, { ast, requests }).failures.includes('periodTotals does not match'));
});

test('compiled sentences: a cap threshold can be moved by the smallest fix', () => {
  const draft = compilePolicy('Team monthly spend over $100 needs Legal and CFO approval.\nEverything else goes to Finance.', { knownTeams: ['Marketing'] });
  const requests = [req('a', DAY, 80, { previousOutcome: 'NEEDS_FINANCE' }), req('z', 0, 60, { previousOutcome: 'NEEDS_FINANCE' })];
  assert.deepEqual(replay({ draft, requests }).traces[1].approvers, ['Legal', 'CFO']);
  assert.ok(suggestFixes({ ast: draft, requests, goal: 'fewer_finance' }).suggestions.some((s) => s.unit === 'cap'));
});

test('totals reaching past the oldest request read are lower bounds and never decide "under"', () => {
  const draft = compilePolicy('Total spend over $1,000 per month needs CFO approval.\nEverything else goes to Finance.');
  const request = (id, day, amount, extra) => ({ id, amount, currency: 'USD', createdAt: `2026-11-${day}T00:00:00.000Z`, previousOutcome: 'NEEDS_FINANCE', ...extra });
  const verdicts = (first) => replay({ draft, requests: [request('a', '01', 100, first), request('b', '10', 200), request('c', '20', 900)] }).traces.map((t) => t.rehearsedOutcome);
  assert.deepEqual(verdicts({}), ['NEEDS_FINANCE', 'NEEDS_FINANCE', 'NEEDS_VP']);
  assert.deepEqual(verdicts({ historyStart: true }), ['UNDECIDED', 'UNDECIDED', 'NEEDS_VP']);
});
