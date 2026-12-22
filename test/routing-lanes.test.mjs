import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replay } from '../src/engine/replay-engine.js';
import { compilePolicy } from '../src/engine/policy-compiler.js';

const run = (text, requests, baseline = null) => replay({
  draft: compilePolicy(text), requests, baseline: baseline && compilePolicy(baseline),
});
const req = (id, extra) => ({ id, amount: 100, currency: 'USD', previousOutcome: 'NEEDS_FINANCE', ...extra });

test('a compound request counts once in every lane and lanes are ordered', () => {
  const out = run('Everything else needs Security and Legal approval.', [req('a'), req('b', { previousOutcome: 'NEEDS_VP' })]);
  assert.deepEqual(out.routing.lanes.map((l) => [l.lane, l.before, l.after, l.delta, l.amountAfterUSD]), [
    ['Finance', 1, 0, -1, 0], ['VP', 1, 0, -1, 0], ['Legal', 0, 2, 2, 200], ['Security', 0, 2, 2, 200],
  ]);
});

test('same tier with a different lane is rerouted, not flipped', () => {
  const out = run('Everything else needs Legal approval.', [req('a')]);
  assert.deepEqual([out.routing.rerouted, out.summary.flipped], [1, 0]);
});

test('baseline approvers give the before side', () => {
  const out = run('Everything else needs Security approval.', [req('a')], 'Everything else needs Legal approval.');
  assert.deepEqual(out.routing.lanes.map((l) => [l.lane, l.before, l.after]), [['Legal', 1, 0], ['Security', 0, 1]]);
  assert.equal(out.routing.rerouted, 1);
});
