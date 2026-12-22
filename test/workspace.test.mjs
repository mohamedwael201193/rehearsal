import test from 'node:test';
import assert from 'node:assert/strict';
import { compilePolicy, patchClauseThreshold } from '../src/engine/policy-compiler.js';
import { SAMPLE_POLICIES } from '../src/data/q4-finance-ledger.js';
import {
  announcementWords, clauseParts, dollarSegments, financeFlows, financeWords, flowWords, inKeyOrder, largestChange, parseAmount,
  partialView, publishBlockers, readiness, sliderSpec, teamNote,
} from '../web/src/workspace/model.js';
import { replay } from '../src/engine/replay-engine.js';
import { stateAfter } from '../web/src/story/storyModel.js';
import { Q4_FINANCE_LEDGER as requests } from '../src/data/q4-finance-ledger.js';

test('clause parts reproduce every sample sentence exactly', () => {
  for (const policy of SAMPLE_POLICIES) {
    for (const clause of compilePolicy(policy.text).clauses) {
      assert.equal(clauseParts(clause).map((p) => p.text).join(''), clause.rawText);
    }
  }
});

test('every amount button can be patched', () => {
  const ast = compilePolicy('Purchases over $500 are refused unless under $900.\nEverything else needs Finance approval.');
  for (const clause of ast.clauses) {
    for (const { token } of clauseParts(clause)) {
      if (token?.type === 'amount') assert.doesNotThrow(() => patchClauseThreshold(ast, clause.id, token.field, 750));
    }
  }
});

test('slider range holds the value and typed amounts are strict', () => {
  for (const value of [0, 150, 500, 2000, 5000, 75000]) assert.ok(sliderSpec(value).max > value);
  assert.equal(parseAmount('$2,500'), 2500);
  assert.equal(parseAmount('lots'), null);
});

test('publishing waits for undecided requests', () => {
  const ast = compilePolicy('Everything else needs Finance approval.');
  const result = { traces: [{ requestId: 'a', rehearsedOutcome: 'UNDECIDED' }] };
  assert.equal(publishBlockers(ast, result).requestId, 'a');
  assert.equal(publishBlockers(ast, result, { a: 'REFUSED' }), null);
});

const knownTeams = [...new Set(requests.flatMap((r) => r.teams ?? []))];
const draft = compilePolicy(SAMPLE_POLICIES[0].text, { knownTeams });
const full = replay({ draft, requests, announcementTeam: SAMPLE_POLICIES[0].announcementTeam });
const at = (answered) => partialView({ ast: draft, requests, result: full, answered });

test('every playhead agrees with the engine state used by playback', () => {
  for (let n = 0; n <= requests.length; n += 1) {
    const view = at(n);
    const state = stateAfter(full, requests, n);
    assert.equal(view.summary.flipped, state.changed, `changed at ${n}`);
    assert.equal(view.summary.flippedAmount, state.dollars, `dollars at ${n}`);
    assert.equal(view.pending.size, requests.length - n);
    // Finance queue: answered requests hold their new answer, the rest their old one.
    const traces = new Map(full.traces.map((t) => [t.requestId, t]));
    const queue = inKeyOrder(requests).filter((q, i) => {
      const t = traces.get(q.id);
      if (t.flipDirection === 'UNRESOLVED') return false;
      return (i < n ? t.rehearsedOutcome : t.previousOutcome) === 'NEEDS_FINANCE';
    }).length;
    assert.equal(view.finance.after, queue, `finance at ${n}`);
    assert.equal(view.finance.before, full.finance.before);
  }
  assert.equal(at(0).finance.after, full.finance.before);
  assert.equal(at(48).finance.after, full.finance.after);
});

test('finance words and dollar segments', () => {
  assert.deepEqual(financeWords({ before: 26, after: 17 }), { head: '26 to 17 reviews', change: '34.6% fewer' });
  assert.equal(financeWords({ before: 4, after: 4 }).change, 'No change');
  assert.equal(financeWords({ before: 0, after: 1 }).change, '1 more');
  const done = dollarSegments(full.summary);
  assert.deepEqual(done.map((s) => s.kind), ['loosened', 'tightened', 'refused', 'undecided']);
  assert.ok(Math.abs(done.reduce((sum, s) => sum + s.share, 0) - 1) < 1e-9);
  const half = dollarSegments(at(20).summary, full.summary);
  half.forEach((segment, i) => assert.ok(segment.share <= done[i].share + 1e-9));
  assert.ok(dollarSegments(at(0).summary, full.summary).every((s) => s.share === 0 && s.amount === 0));
});

test('readiness counts decisions over undecided requests, and unread sentences block', () => {
  const open = full.traces.filter((t) => t.rehearsedOutcome === 'UNDECIDED');
  assert.ok(open.length > 0);
  assert.equal(readiness(draft, full.traces).fraction, 0);
  const one = readiness(draft, full.traces, { [open[0].requestId]: 'REFUSED' });
  assert.equal(one.resolved, 1);
  assert.equal(one.total, open.length);
  const decisions = Object.fromEntries(open.map((t) => [t.requestId, 'NEEDS_FINANCE']));
  assert.equal(readiness(draft, full.traces, decisions).ready, true);
  // A request decided by a new fact leaves the count rather than counting as resolved.
  const fewer = full.traces.filter((t) => t.requestId !== open[0].requestId);
  assert.equal(readiness(draft, fewer).total, open.length - 1);
  const lost = compilePolicy(`${SAMPLE_POLICIES[0].text}\nBe sensible about lunches.`, { knownTeams });
  const blocked = readiness(lost, full.traces, decisions);
  assert.equal(blocked.ready, false);
  assert.equal(blocked.unparsed.length, 1);
  assert.ok(blocked.fraction < 1);
});

test('announcement status is stated, and unknown says unknown', () => {
  const gap = { announcementTeam: 'Finance', missing: [{ accountId: 'm' }], unknown: [{ accountId: 'u' }], covered: [{ accountId: 'c' }] };
  const say = (accountId, trace) => announcementWords({ accountId }, gap, trace);
  assert.match(say('m'), /will not hear it/);
  assert.match(say('u'), /^unknown/);
  assert.match(say('c'), /^hears it/);
  assert.match(say('x', { rehearsedOutcome: 'UNDECIDED' }), /^unknown/);
  assert.match(say('x', { rehearsedOutcome: 'REFUSED' }), /not checked/);
  assert.match(announcementWords({ accountId: 'm' }, { ...gap, announcementTeam: null }), /unknown/);
});

test('who leaves and joins the Finance queue reconciles before to after at every playhead', () => {
  const had = requests.filter((q) => q.previousOutcome === 'NEEDS_FINANCE').length;
  const whole = financeFlows(full.traces);
  assert.deepEqual(whole.left, { AUTO_APPROVED: 8, NEEDS_VP: 3, REFUSED: 3 });
  assert.deepEqual(whole.joined, { AUTO_APPROVED: 3, NEEDS_VP: 1, REFUSED: 1, NONE: 0 });
  // Undecided requests that Finance had are in neither total.
  assert.equal(whole.held, 3);
  assert.equal(full.finance.before + whole.held, had);
  for (let n = 0; n <= requests.length; n += 1) {
    const view = at(n);
    const flows = financeFlows(view.traces);
    assert.equal(view.finance.before - flows.leftTotal + flows.joinedTotal, view.finance.after, `at ${n}`);
  }
  assert.deepEqual(flowWords(whole), [
    '8 now approved without review',
    '3 now go to the VP, 3 now refused',
    '5 join from Approved (3), VP (1), Refused (1)',
  ]);
  assert.equal(flowWords(financeFlows([]))[2], 'None join the queue');
});

test('the largest change is the changed request with the largest amount so far', () => {
  assert.equal(largestChange(requests, at(0).traces), null);
  for (const n of [5, 20, requests.length]) {
    const view = at(n);
    const changed = new Set(view.traces.filter((t) => t.flipped).map((t) => t.requestId));
    const best = largestChange(requests, view.traces);
    if (!changed.size) assert.equal(best, null);
    else {
      assert.ok(changed.has(best.id));
      assert.equal(best.amount, Math.max(...requests.filter((q) => changed.has(q.id)).map((q) => q.amount)));
    }
  }
});

test('only requests the switch leaves open are said to be no longer decidable', () => {
  const stripped = requests.map((q) => ({ ...q, teams: null, teamProvenance: 'UNKNOWN' }));
  const off = full.traces;
  const on = replay({ draft, requests: stripped }).traces;
  const count = (list) => list.filter((t) => t.missingFacts.includes('team_membership')).length;
  assert.equal(count(off), 2);
  assert.equal(teamNote(off, off, false), "2 requests cannot be decided because the requester's team is unknown.");
  assert.equal(teamNote(on, off, true),
    `${count(on) - 2} requests can no longer be decided because the team is unknown. 2 more could not be decided before the switch.`);
  assert.equal(teamNote([], [], false), null);
});
