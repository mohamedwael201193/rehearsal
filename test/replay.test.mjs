import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateRequest, replay } from '../src/engine/replay-engine.js';

/* Hand-built ASTs, so these tests do not depend on the compiler's phrasing. */
const conditions = (extra = {}) => ({
  amount: null, teams: [], vendorStatus: [], categories: [], recurring: null, emergency: null, ...extra,
});
const range = (min, max, minInclusive = false, maxInclusive = true) => ({ min, max, minInclusive, maxInclusive });
const rule = (id, verdict, extra = {}, more = {}) => ({
  id, index: Number(id.slice(1)) - 1, enabled: true, kind: 'rule', absolute: verdict === 'REFUSED',
  rawText: `${id} text`, span: { start: 0, end: 0 }, conditions: conditions(extra), exceptions: [], verdict, tokens: [],
  ...more,
});
const fallback = (id, verdict = 'NEEDS_FINANCE') => rule(id, verdict, {}, { kind: 'fallback', absolute: false });
const ast = (...clauses) => ({ version: 1, source: '', clauses, diagnostics: [] });
const request = (extra = {}) => ({
  id: 'R-1', amount: 100, currency: 'USD', requester: { accountId: 'u1', displayName: 'U One' },
  approver: { accountId: 'a1', displayName: 'A One' }, teams: ['Sales'], teamProvenance: 'DEMO_LEDGER',
  vendorStatus: 'approved', category: 'office', recurring: false, emergency: false,
  decisionHours: null, previousOutcome: 'NEEDS_FINANCE', ...extra,
});
const one = (draft, extra, options = {}) => replay({ draft, requests: [request(extra)], ...options }).traces[0];
const always = (verdict) => ast(fallback('c1', verdict));

for (const [before, after, expected] of [
  ['NEEDS_FINANCE', 'AUTO_APPROVED', 'LOOSENED'],
  ['AUTO_APPROVED', 'NEEDS_VP', 'TIGHTENED'],
  ['NEEDS_VP', 'REFUSED', 'NEWLY_BLOCKED'],
  ['REFUSED', 'NEEDS_FINANCE', 'LOOSENED'],
  ['NEEDS_VP', 'NEEDS_VP', 'UNCHANGED'],
  [null, 'REFUSED', 'UNRESOLVED'],
  ['UNDECIDED', 'AUTO_APPROVED', 'UNRESOLVED'],
]) {
  test(`${before} to ${after} is ${expected}`, () => {
    const trace = one(always(after), { previousOutcome: before });
    assert.equal(trace.flipDirection, expected);
    assert.equal(trace.flipped, !['UNCHANGED', 'UNRESOLVED'].includes(expected));
  });
}

const gate = (extra) => ast(rule('c1', 'AUTO_APPROVED', extra), fallback('c2'));
for (const [name, draft, extra, fact] of [
  ['amount', gate({ amount: range(null, 500) }), { amount: null }, 'amount'],
  ['currency', gate({ amount: range(null, 500) }), { currency: 'EUR' }, 'currency'],
  ['team (null)', gate({ teams: ['Sales'] }), { teams: null }, 'team_membership'],
  ['team (empty list)', gate({ teams: ['Sales'] }), { teams: [] }, 'team_membership'],
  ['vendor status', gate({ vendorStatus: ['approved'] }), { vendorStatus: null }, 'vendor_status'],
  ['category', gate({ categories: ['office'] }), { category: null }, 'category'],
]) {
  test(`a missing ${name} that matters leaves the request undecided`, () => {
    const outcome = evaluateRequest(draft, request(extra));
    assert.equal(outcome.verdict, 'UNDECIDED');
    assert.deepEqual(outcome.missingFacts, [fact]);
    assert.equal(outcome.matchedClauseId, 'c1');
  });
}

test('a missing fact that cannot change the verdict leaves the request decided', () => {
  const draft = ast(rule('c1', 'NEEDS_FINANCE', { teams: ['Sales'] }), fallback('c2'));
  const outcome = evaluateRequest(draft, request({ teams: null }));
  assert.equal(outcome.verdict, 'NEEDS_FINANCE');
  assert.deepEqual(outcome.missingFacts, []);
});

test('a known false condition outweighs an unknown one', () => {
  const draft = gate({ teams: ['Sales'], amount: range(null, 50) });
  assert.equal(evaluateRequest(draft, request({ teams: null })).verdict, 'NEEDS_FINANCE');
});

const withException = ast(
  rule('c1', 'AUTO_APPROVED', {}, { exceptions: [{ conditions: conditions({ categories: ['travel'] }), rawText: 'x', span: {} }] }),
  fallback('c2'),
);

test('an exception that applies stops the clause matching', () => {
  assert.equal(evaluateRequest(withException, request({ category: 'travel' })).verdict, 'NEEDS_FINANCE');
  assert.equal(evaluateRequest(withException, request()).verdict, 'AUTO_APPROVED');
});

test('an exception with an unknown fact leaves the request undecided', () => {
  const outcome = evaluateRequest(withException, request({ category: null }));
  assert.equal(outcome.verdict, 'UNDECIDED');
  assert.deepEqual(outcome.missingFacts, ['category']);
});

test('with no fallback, an uncovered request reports policy_coverage', () => {
  const outcome = evaluateRequest(ast(rule('c1', 'REFUSED', { categories: ['gift_cards'] })), request());
  assert.deepEqual([outcome.verdict, outcome.matchedClauseId, outcome.missingFacts], ['UNDECIDED', null, ['policy_coverage']]);
});

test('absolute clauses win over more specific ones, then specificity, then text order', () => {
  const draft = ast(
    rule('c1', 'NEEDS_VP', { categories: ['office'] }),
    rule('c2', 'AUTO_APPROVED', { categories: ['office'], teams: ['Sales'] }),
    rule('c3', 'REFUSED', { vendorStatus: ['unverified'] }),
    fallback('c4'),
  );
  assert.equal(evaluateRequest(draft, request()).matchedClauseId, 'c2');
  assert.equal(evaluateRequest(draft, request({ vendorStatus: 'unverified' })).matchedClauseId, 'c3');
  assert.equal(evaluateRequest(draft, request({ teams: ['HR'] })).matchedClauseId, 'c1');
});

test('inclusive and exclusive bounds are compared in exact cents', () => {
  const draft = gate({ amount: range(null, 0.3) });
  assert.equal(evaluateRequest(draft, request({ amount: 0.1 + 0.2 })).verdict, 'AUTO_APPROVED');
  assert.equal(evaluateRequest(draft, request({ amount: 0.31 })).verdict, 'NEEDS_FINANCE');
  const over = gate({ amount: range(500, null) });
  assert.equal(evaluateRequest(over, request({ amount: 500 })).verdict, 'NEEDS_FINANCE');
  assert.equal(evaluateRequest(over, request({ amount: 500.01 })).verdict, 'AUTO_APPROVED');
});

test('money totals are summed without floating point drift', () => {
  const requests = [0.1, 0.2, 0.7].map((amount, i) => request({ id: `R-${i}`, amount }));
  assert.equal(replay({ draft: always('REFUSED'), requests }).summary.flippedAmount, 1);
});

test('a disabled clause is ignored', () => {
  const draft = ast(rule('c1', 'REFUSED', {}, { enabled: false }), fallback('c2'));
  assert.equal(evaluateRequest(draft, request()).matchedClauseId, 'c2');
});

test('a baseline policy replaces the recorded history', () => {
  const trace = one(always('NEEDS_VP'), { previousOutcome: 'REFUSED' }, { baseline: always('AUTO_APPROVED') });
  assert.deepEqual([trace.previousOutcome, trace.flipDirection], ['AUTO_APPROVED', 'TIGHTENED']);
  assert.equal(one(always('NEEDS_VP'), { previousOutcome: 'REFUSED' }).flipDirection, 'LOOSENED');
});

test('Finance hours are null without recorded decisions', () => {
  const { finance } = replay({ draft: always('AUTO_APPROVED'), requests: [request()] });
  assert.equal(finance.hoursPerReview, null);
  assert.equal(finance.estimatedHoursDelta, null);
  assert.match(finance.basis, /sample size 0/);
});

test('Finance hours use the median of Finance and VP decisions only', () => {
  const requests = [
    request({ id: 'R-1', decisionHours: 2 }),
    request({ id: 'R-2', decisionHours: 10, previousOutcome: 'NEEDS_VP' }),
    request({ id: 'R-3', decisionHours: 100, previousOutcome: 'AUTO_APPROVED' }),
  ];
  const { finance } = replay({ draft: always('AUTO_APPROVED'), requests });
  assert.deepEqual([finance.hoursPerReview, finance.delta, finance.estimatedHoursDelta], [6, -1, -6]);
});

test('a person in several teams counts once, under the team the clause used', () => {
  const draft = ast(rule('c1', 'AUTO_APPROVED', { teams: ['Support'] }), fallback('c2'));
  const result = replay({ draft, requests: [request({ teams: ['Support', 'HR'] })] });
  assert.deepEqual(result.teams.map((t) => [t.team, t.total]), [['Support', 1]]);
  const other = replay({ draft: always('REFUSED'), requests: [request({ teams: ['Support', 'HR'] })] });
  assert.deepEqual(other.teams.map((t) => t.team), ['HR']);
});

test('team totals equal the summary, with an Unknown row', () => {
  const requests = [request({ id: 'R-1' }), request({ id: 'R-2', teams: null }), request({ id: 'R-3', teams: ['HR'] })];
  const { teams, summary } = replay({ draft: always('REFUSED'), requests });
  assert.deepEqual(teams.map((t) => t.team), ['HR', 'Sales', 'Unknown']);
  assert.equal(teams.reduce((n, t) => n + t.total, 0), summary.total);
  assert.equal(teams.reduce((n, t) => n + t.blockedAmount, 0), summary.flippedAmount);
});

const gap = (extra, options) => replay({ draft: always('REFUSED'), requests: [request(extra)], ...options }).audienceGap;

test('audience gap is NOT_REQUESTED without an announcement team', () => {
  assert.equal(gap().status, 'NOT_REQUESTED');
});

test('audience gap is COMPLETE when everyone affected is in the team', () => {
  const result = gap({}, { announcementTeam: 'Sales', peopleTeams: { a1: ['Sales'] } });
  assert.equal(result.status, 'COMPLETE');
  assert.equal(result.covered.length, 2);
});

test('audience gap is PARTIAL and never counts an unknown person as covered', () => {
  const result = gap({}, { announcementTeam: 'Sales' });
  assert.equal(result.status, 'PARTIAL');
  assert.deepEqual(result.covered.map((p) => p.accountId), ['u1']);
  assert.deepEqual(result.unknown.map((p) => p.accountId), ['a1']);
});

test('audience gap is UNKNOWN when nobody affected has a known team', () => {
  const result = gap({ teams: null }, { announcementTeam: 'Sales', peopleTeams: { a1: null } });
  assert.equal(result.status, 'UNKNOWN');
  assert.deepEqual([result.covered, result.missing], [[], []]);
});

test('audience gap lists people outside the team as missing', () => {
  const result = gap({}, { announcementTeam: 'HR', peopleTeams: { a1: ['Sales'] } });
  assert.deepEqual(result.missing.map((p) => p.accountId), ['a1', 'u1']);
});

test('replay does not mutate its inputs', () => {
  const freeze = (value) => {
    if (value && typeof value === 'object') Object.values(value).forEach(freeze);
    return Object.freeze(value);
  };
  const draft = freeze(ast(rule('c1', 'AUTO_APPROVED', { teams: ['Sales'] }), fallback('c2')));
  const requests = freeze([request({ id: 'R-2', teams: ['Sales', 'HR'] }), request({ id: 'R-1' })]);
  replay({ draft, requests, announcementTeam: 'Sales' });
  assert.deepEqual(requests.map((r) => r.id), ['R-2', 'R-1']);
});

test('permuting requests does not change results', () => {
  const requests = [request({ id: 'R-1' }), request({ id: 'R-2', teams: ['HR'], amount: 7 })];
  const draft = gate({ teams: ['HR'] });
  assert.deepEqual(replay({ draft, requests }), replay({ draft, requests: [...requests].reverse() }));
});

test('an empty request list gives zero totals', () => {
  const result = replay({ draft: always('REFUSED'), requests: [], announcementTeam: 'Sales' });
  assert.deepEqual([result.summary.total, result.summary.flippedAmount, result.teams, result.traces], [0, 0, [], []]);
  assert.equal(result.audienceGap.status, 'COMPLETE');
});

test('invalid input throws a TypeError', () => {
  assert.throws(() => replay({ draft: null, requests: [] }), TypeError);
  assert.throws(() => replay({ draft: always('REFUSED'), requests: null }), TypeError);
  assert.throws(() => replay({ draft: always('REFUSED'), requests: [request(), request()] }), TypeError);
});
