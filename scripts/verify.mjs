import { isDeepStrictEqual } from 'node:util';
import { compilePolicy, createHistory, patchClauseThreshold } from '../src/engine/policy-compiler.js';
import { evaluateRequest, replay } from '../src/engine/replay-engine.js';
import { createReceipt, verifyReceipt } from '../src/engine/receipt.js';
import { Q4_FINANCE_LEDGER as LEDGER, SAMPLE_POLICIES, LEDGER_LABEL } from '../src/data/q4-finance-ledger.js';
import { applySampleGoalLinks } from '../src/data/sample-graph.js';

const TEAMS = ['Marketing', 'Engineering', 'Support', 'HR', 'Sales', 'Operations'];

/* q1-2027 was worked out by hand (table in test/ledger.test.mjs).
   The other two are regression values recorded from a run. */
const EXPECTED = {
  'q1-2027': {
    outcomes: { AUTO_APPROVED: 14, NEEDS_FINANCE: 17, NEEDS_VP: 9, REFUSED: 5, UNDECIDED: 3 },
    flipped: 21, flippedAmount: 40621, loosened: 10, tightened: 6, blocked: 5, undecidedAmount: 3300,
  },
  'travel-saas': {
    outcomes: { AUTO_APPROVED: 4, NEEDS_FINANCE: 26, NEEDS_VP: 10, REFUSED: 6, UNDECIDED: 2 },
    flipped: 17, flippedAmount: 36740.01, loosened: 2, tightened: 9, blocked: 6, undecidedAmount: 1500,
  },
  'fast-track': {
    outcomes: { AUTO_APPROVED: 10, NEEDS_FINANCE: 26, NEEDS_VP: 8, REFUSED: 2, UNDECIDED: 2 },
    flipped: 20, flippedAmount: 34001.51, loosened: 9, tightened: 9, blocked: 2, undecidedAmount: 2700,
  },
  'goal-backed': {"outcomes":{"AUTO_APPROVED":10,"NEEDS_FINANCE":18,"NEEDS_VP":13,"REFUSED":5,"UNDECIDED":2},"flipped":27,"flippedAmount":60281,"loosened":9,"tightened":13,"blocked":5,"undecidedAmount":2400},
};
const CONTENT_HASH = '7da0b22d6b0b862418da686e997fd7e29b57bef0ae29d55a712d7f008904de24';
/* Hand-derived: requests the default draft cannot decide once every team is removed. */
const UNDECIDED_WITHOUT_TEAMS = [101, 103, 109, 113, 114, 115, 118, 123, 125, 131, 139, 141, 143, 144, 145, 146]
  .map((n) => `FIN-${n}`);

let failed = 0;
function check(name, test) {
  let ok = false;
  let note = '';
  try {
    ok = test() === true;
  } catch (error) {
    note = `: ${error.message}`;
  }
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${note}`);
}

const compile = (text) => compilePolicy(text, { knownTeams: TEAMS });
const run = (policy, ast = compile(policy.text), requests = LEDGER) => replay({
  draft: ast, requests, announcementTeam: policy.announcementTeam,
});

console.log(LEDGER_LABEL);

for (const policy of SAMPLE_POLICIES) {
  const ast = compile(policy.text);
  const reqs = policy.id === 'goal-backed' ? applySampleGoalLinks(LEDGER) : LEDGER;
  const { summary } = run(policy, ast, reqs);
  const actual = {
    outcomes: summary.byOutcome,
    flipped: summary.flipped,
    flippedAmount: summary.flippedAmount,
    loosened: summary.byDirection.LOOSENED.count,
    tightened: summary.byDirection.TIGHTENED.count,
    blocked: summary.byDirection.NEWLY_BLOCKED.count,
    undecidedAmount: summary.undecidedAmount,
  };
  check(`${policy.title}: compiles without errors`, () => !ast.diagnostics.some((d) => d.severity === 'error'));
  check(`${policy.title}: ${summary.flipped} flipped, ${summary.undecided} undecided`,
    () => isDeepStrictEqual(actual, EXPECTED[policy.id]));
}

const main = SAMPLE_POLICIES[0];
const ast = compile(main.text);
const result = run(main, ast);
const payload = { ast, requests: LEDGER, announcementTeam: main.announcementTeam };
const receiptAt = (timestamp) => createReceipt({ ast, requests: LEDGER, result, timestamp, mode: 'sample' });
const first = receiptAt('2026-12-19T09:00:00.000Z');
const second = receiptAt('2026-12-20T09:00:00.000Z');

check('receipt verifies against its inputs', () => verifyReceipt(first, payload).valid);
check('content hash ignores the timestamp, receipt hash does not',
  () => first.contentHash === second.contentHash && first.receiptHash !== second.receiptHash);
check('content hash equals the pinned value', () => first.contentHash === CONTENT_HASH);

check('changing one amount fails verification', () => {
  const requests = LEDGER.map((r) => (r.id === 'FIN-101' ? { ...r, amount: r.amount + 0.01 } : r));
  return !verifyReceipt(first, { ...payload, requests }).valid;
});
check('changing one policy character fails verification', () => {
  const text = main.text.replace('$2,000', '$2,001');
  return text !== main.text && !verifyReceipt(first, { ...payload, ast: compile(text) }).valid;
});

const stripped = LEDGER.map((r) => ({ ...r, teams: null, teamProvenance: 'UNKNOWN' }));
const withoutTeams = run(main, ast, stripped);
check('without teams, the expected requests are undecided for team_membership', () => {
  const undecided = withoutTeams.traces.filter((t) => t.rehearsedOutcome === 'UNDECIDED');
  return isDeepStrictEqual(undecided.map((t) => t.requestId), UNDECIDED_WITHOUT_TEAMS)
    && undecided.every((t) => t.missingFacts.includes('team_membership'));
});
check('without teams, no request whose answer depends on the team is decided', () => {
  const byId = new Map(LEDGER.map((r) => [r.id, r]));
  return withoutTeams.traces.every((trace) => {
    if (trace.rehearsedOutcome === 'UNDECIDED') return true;
    const request = byId.get(trace.requestId);
    return [...TEAMS, 'Some other team'].every(
      (team) => evaluateRequest(ast, { ...request, teams: [team] }).verdict === trace.rehearsedOutcome,
    );
  });
});

check('inline edit then undo restores the text and the results', () => {
  const clause = ast.clauses.find((c) => c.conditions?.teams?.includes('Marketing'));
  const history = createHistory(ast);
  history.push(patchClauseThreshold(ast, clause.id, 'max', 1500));
  const edited = history.current;
  const changed = edited.source !== main.text && !isDeepStrictEqual(run(main, edited), result);
  history.undo();
  return changed && history.current.source === main.text && isDeepStrictEqual(run(main, history.current), result);
});

console.log(failed ? `${failed} check(s) failed` : 'All checks passed');
process.exitCode = failed ? 1 : 0;
