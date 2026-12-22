import test from 'node:test';
import assert from 'node:assert/strict';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { replay } from '../src/engine/replay-engine.js';
import { Q4_FINANCE_LEDGER as requests, SAMPLE_POLICIES } from '../src/data/q4-finance-ledger.js';
import { HOLD, progressOf, stateAt } from '../web/src/story/storyModel.js';

const steps = Array.from({ length: 501 }, (_, i) => i / 500);

for (const policy of SAMPLE_POLICIES) {
  const result = replay({ draft: compilePolicy(policy.text), requests });

  test(`${policy.id}: the end equals the summary and the start is empty`, () => {
    for (const p of [1 - HOLD, 1, 2]) {
      const end = stateAt(result, requests, p);
      assert.equal(end.answered, result.summary.total);
      assert.equal(end.changed, result.summary.flipped);
      assert.equal(end.dollars, result.summary.flippedAmount);
    }
    for (const p of [-1, 0, HOLD]) {
      const start = stateAt(result, requests, p);
      assert.deepEqual([start.answered, start.changed, start.dollars], [0, 0, 0]);
    }
  });

  test(`${policy.id}: forward and backward give identical states`, () => {
    const forward = steps.map((p) => stateAt(result, requests, p));
    const backward = [...steps].reverse().map((p) => stateAt(result, requests, p)).reverse();
    assert.deepEqual(forward, backward);
    forward.slice(1).forEach((state, i) => assert.ok(state.changed >= forward[i].changed));
  });

  test(`${policy.id}: the current request carries its deciding clause`, () => {
    const state = stateAt(result, requests, 0.5);
    const trace = result.traces.find((t) => t.requestId === state.request.id);
    assert.equal(state.clauseId, trace.matchedClauseId);
  });
}

test('progress comes from the section position', () => {
  assert.equal(progressOf(100, 3400, 1000), 0);
  assert.equal(progressOf(-1200, 3400, 1000), 0.5);
  assert.equal(progressOf(-9000, 3400, 1000), 1);
  assert.equal(progressOf(0, 800, 800), 1);
});
