import test from 'node:test';
import assert from 'node:assert/strict';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { replay } from '../src/engine/replay-engine.js';
import { Q4_FINANCE_LEDGER as LEDGER, SAMPLE_POLICIES, LEDGER_LABEL } from '../src/data/q4-finance-ledger.js';

/*
Hand working for the default draft "Q1 2027 spending policy (draft)".
Clauses in text order:
  c1 gift cards refused (absolute)          c2 unverified vendor, over $500, refused (absolute)
  c3 Marketing, under $2,000, approved: auto (2 dimensions)
  c4 Support, up to $1,000: auto             c5 travel over $3,000: VP
  c6 approved vendor, up to $750: auto       c7 over $10,000: VP (amount only)
  c8 everything else: Finance
Evaluation order: c1 c2 | c3 | c4 c5 c6 | c7 | c8.
A = auto approved, F = Finance, V = VP, R = refused, U = undecided.
L = loosened, T = tightened, B = newly blocked, - = unchanged, ? = unresolved.

id   amount     clause  was  now  flip
101  1450       c3      F    A    L
102  480        c6      A    A    -
103  640        c4      F    A    L
104  2200       c8      F    F    -
105  4100       c5      F    V    T
106  750        c6      A    A    -     exactly on the c6 limit
107  2000       c8      F    F    -     c3 is "under", so 2,000 is out
108  12500      c7      V    V    -
109  1000       c4      F    A    L     exactly on the c4 limit
110  120        c6      A    A    -
111  300        c1      A    R    B
112  900        c2      F    R    B
113  760        c8      F    F    -
114  751        c8      A    F    T
115  1000.50    c8      F    F    -     50 cents over c4
116  3400       c5      V    V    -
117  3000       c8      F    F    -     not over 3,000
118  500        c8      F    F    -     not over 500; unverified so not c6
119  18500      c7      V    V    -
120  10000      c8      F    F    -     not over 10,000
121  250        c1      F    R    B
122  680        c6      F    A    L
123  1950       c8      A    F    T     Sales, so not c3
124  5400       c8      F    F    -
125  1999.99    c3      F    A    L
126  520        c2      A    R    B
127  3600       c5      F    V    T
128  8200       c8      V    F    L
129  720        c6      F    A    L
130  15750      c7      V    V    -
131  430        c8      A    F    T     new vendor
132  2600       c8      F    F    -
133  890        c2      F    R    B     c2 is absolute, ahead of c4
134  350        c6      A    A    -
135  11200      c7      V    V    -
136  690        c6      F    A    L
137  1200       c8      F    F    -     new vendor
138  145        c6      A    A    -
139  400        c4      A    A    -
140  4750       c8      F    F    -
141  600        c8      R    F    L
142  2950       c8      F    F    -
143  1800       c3?     F    U    ?     team unknown: c3 would be A, else F
144  900        c3?     F    U    ?     team unknown: c3 or c4 would be A, else F
145  600        c2?     F    U    ?     vendor unknown: R, A or F
146  950        c4      F    A    L
147  10000.01   c7      F    V    T     one cent over
148  3200       c5      V    V    -

Outcomes: A 14 (101 102 103 106 109 110 122 125 129 134 136 138 139 146); R 5 (111 112 121 126 133);
V 9 (105 108 116 119 127 130 135 147 148); U 3; F 48 - 31 = 17.
Clause decisions: c1 2, c2 3, c3 2, c4 4, c5 4, c6 8, c7 5, c8 17 = 45; undecided: c3 2, c2 1.
Loosened 10: 1450 + 640 + 1000 + 680 + 1999.99 + 8200 + 720 + 690 + 600 + 950 = 16929.99
Tightened 6: 4100 + 751 + 1950 + 3600 + 430 + 10000.01 = 20831.01
Newly blocked 5: 300 + 900 + 250 + 520 + 890 = 2860
Flipped 21 = 40621.00. Undecided 3 = 1800 + 900 + 600 = 3300. Unchanged 48 - 21 - 3 = 24.
Finance before, over the 45 resolved: past A are 102 106 110 111 114 123 126 131 134 138 139 (11),
past V are 108 116 119 128 130 135 148 (7), past R is 141 (1), so F = 45 - 19 = 26. After = 17.
*/

const HAND = {
  A: [101, 102, 103, 106, 109, 110, 122, 125, 129, 134, 136, 138, 139, 146],
  R: [111, 112, 121, 126, 133],
  V: [105, 108, 116, 119, 127, 130, 135, 147, 148],
  U: [143, 144, 145],
  L: [101, 103, 109, 122, 125, 128, 129, 136, 141, 146],
  T: [105, 114, 123, 127, 131, 147],
  B: [111, 112, 121, 126, 133],
  clauses: {
    c1: [111, 121], c2: [112, 126, 133], c3: [101, 125], c4: [103, 109, 139, 146], c5: [105, 116, 127, 148],
    c6: [102, 106, 110, 122, 129, 134, 136, 138], c7: [108, 119, 130, 135, 147],
  },
};

const compile = (policy) => compilePolicy(policy.text, {
  knownTeams: ['Marketing', 'Engineering', 'Support', 'HR', 'Sales', 'Operations'],
});
const run = (policy, requests = LEDGER) => replay({
  draft: compile(policy), requests, announcementTeam: policy.announcementTeam,
});
const numbers = (traces) => traces.map((t) => Number(t.requestId.slice(4)));

test('ledger has 48 uniquely numbered requests, labelled as invented', () => {
  assert.deepEqual(LEDGER.map((r) => r.id), Array.from({ length: 48 }, (_, i) => `FIN-${101 + i}`));
  assert.match(LEDGER_LABEL, /invented/);
});

test('ledger covers the required teams, vendors, categories and amount span', () => {
  const set = (values) => [...new Set(values)].sort();
  assert.deepEqual(set(LEDGER.flatMap((r) => r.teams ?? [])),
    ['Engineering', 'HR', 'Marketing', 'Operations', 'Sales', 'Support']);
  assert.deepEqual(set(LEDGER.map((r) => String(r.vendorStatus))), ['approved', 'new', 'null', 'unverified']);
  assert.equal(set(LEDGER.map((r) => r.category)).length, 8);
  assert.equal(Math.min(...LEDGER.map((r) => r.amount)), 120);
  assert.equal(Math.max(...LEDGER.map((r) => r.amount)), 18500);
});

test('requesters keep one team, ids are demo ids and decisions fall before 19 December', () => {
  const teamOf = new Map();
  for (const request of LEDGER) {
    const id = request.requester.accountId;
    assert.ok(id.startsWith('demo-'));
    const teams = JSON.stringify(request.teams);
    assert.equal(teamOf.get(id) ?? teams, teams);
    teamOf.set(id, teams);
    assert.ok(request.decidedAt < '2026-12-19');
    assert.ok(request.createdAt >= '2026-10-01');
  }
  assert.ok(teamOf.size >= 16 && teamOf.size <= 20);
});

test('all three sample policies compile without errors', () => {
  assert.equal(SAMPLE_POLICIES.length, 3);
  for (const policy of SAMPLE_POLICIES) {
    const ast = compile(policy);
    assert.deepEqual(ast.diagnostics.filter((d) => d.severity === 'error'), [], policy.title);
    assert.equal(ast.clauses.length, policy.text.split('\n').length, policy.title);
    assert.ok(ast.clauses.some((c) => c.kind === 'fallback'));
  }
});

test('every sample policy loosens some requests and tightens others', () => {
  for (const policy of SAMPLE_POLICIES) {
    const { byDirection } = run(policy).summary;
    assert.ok(byDirection.LOOSENED.count > 0, policy.title);
    assert.ok(byDirection.TIGHTENED.count + byDirection.NEWLY_BLOCKED.count > 0, policy.title);
  }
});

test('team clauses in each sample policy change real results', () => {
  for (const policy of SAMPLE_POLICIES) {
    const ast = compile(policy);
    const withoutTeamClauses = { ...ast, clauses: ast.clauses.filter((c) => !c.conditions?.teams?.length) };
    const outcomes = (draft) => replay({ draft, requests: LEDGER }).traces.map((t) => t.rehearsedOutcome);
    assert.notDeepEqual(outcomes(withoutTeamClauses), outcomes(ast), policy.title);
  }
});

test('default draft gives the hand-derived outcome for every request', () => {
  const { traces } = run(SAMPLE_POLICIES[0]);
  const of = (outcome) => numbers(traces.filter((t) => t.rehearsedOutcome === outcome));
  assert.deepEqual(of('AUTO_APPROVED'), HAND.A);
  assert.deepEqual(of('REFUSED'), HAND.R);
  assert.deepEqual(of('NEEDS_VP'), HAND.V);
  assert.deepEqual(of('UNDECIDED'), HAND.U);
  assert.equal(of('NEEDS_FINANCE').length, 17);
});

test('default draft gives the hand-derived flips and dollars', () => {
  const { traces, summary } = run(SAMPLE_POLICIES[0]);
  const of = (name) => numbers(traces.filter((t) => t.flipDirection === name));
  assert.deepEqual(of('LOOSENED'), HAND.L);
  assert.deepEqual(of('TIGHTENED'), HAND.T);
  assert.deepEqual(of('NEWLY_BLOCKED'), HAND.B);
  assert.deepEqual(summary.byDirection, {
    TIGHTENED: { count: 6, amount: 20831.01 },
    NEWLY_BLOCKED: { count: 5, amount: 2860 },
    LOOSENED: { count: 10, amount: 16929.99 },
    UNCHANGED: { count: 24, amount: summary.byDirection.UNCHANGED.amount },
    UNRESOLVED: { count: 3, amount: 3300 },
  });
  assert.equal(summary.flipped, 21);
  assert.equal(summary.flippedAmount, 40621);
  assert.equal(summary.undecidedAmount, 3300);
});

test('default draft attributes requests to the hand-derived clauses', () => {
  const { traces, clauses, finance } = run(SAMPLE_POLICIES[0]);
  for (const [clauseId, expected] of Object.entries(HAND.clauses)) {
    assert.deepEqual(numbers(traces.filter((t) => t.matchedClauseId === clauseId && !t.missingFacts.length)), expected);
  }
  assert.equal(clauses.find((c) => c.clauseId === 'c8').decided, 17);
  assert.deepEqual([finance.before, finance.after, finance.delta], [26, 17, -9]);
});

test('exactly the three incomplete requests are undecided, with the missing fact named', () => {
  const { traces } = run(SAMPLE_POLICIES[0]);
  assert.deepEqual(traces.filter((t) => t.missingFacts.length).map((t) => [t.requestId, t.missingFacts]), [
    ['FIN-143', ['team_membership']], ['FIN-144', ['team_membership']], ['FIN-145', ['vendor_status']],
  ]);
});

test('team rows add up to the summary for every sample policy', () => {
  for (const policy of SAMPLE_POLICIES) {
    const { teams, summary } = run(policy);
    const total = (field) => teams.reduce((sum, row) => sum + Math.round(row[field] * 100), 0) / 100;
    assert.equal(total('total'), 48);
    assert.equal(total('flipped'), summary.flipped);
    assert.equal(total('undecided'), summary.undecided);
    assert.equal(total('tightenedAmount'), summary.byDirection.TIGHTENED.amount);
    assert.equal(total('loosenedAmount'), summary.byDirection.LOOSENED.amount);
    assert.equal(total('blockedAmount'), summary.byDirection.NEWLY_BLOCKED.amount);
  }
});

test('permuting the ledger does not change the result', () => {
  for (const policy of SAMPLE_POLICIES) {
    assert.deepEqual(run(policy, [...LEDGER].reverse()), run(policy));
  }
});
