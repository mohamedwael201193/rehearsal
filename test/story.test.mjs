import test from 'node:test';
import assert from 'node:assert/strict';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { replay } from '../src/engine/replay-engine.js';
import { Q4_FINANCE_LEDGER as requests, SAMPLE_POLICIES } from '../src/data/q4-finance-ledger.js';
import { HOLD, progressOf, stateAt } from '../web/src/story/storyModel.js';
import { audienceWords, pickSentence, storyData, storyScene } from '../web/src/story/storyScene.js';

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

test('the stage is a pure function of progress and ends on the engine figures', () => {
  const policy = SAMPLE_POLICIES[0];
  const ast = compilePolicy(policy.text);
  const result = replay({ draft: ast, requests, announcementTeam: policy.announcementTeam });
  const data = storyData({ requests, result, ast });
  const size = { width: 640, height: 720 };
  const forward = steps.map((p) => storyScene(data, size, p));
  const backward = [...steps].reverse().map((p) => storyScene(data, size, p)).reverse();
  assert.deepEqual(forward, backward);
  for (const scene of forward) assert.ok(scene.notes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y)));
  assert.equal(forward[0].state.answered, 0);
  assert.equal(forward.at(-1).state.answered, result.summary.total);
  assert.equal(forward.at(-1).state.changed, result.summary.flipped);
  assert.equal(data.people.filter((p) => p.kind === 'missing').length, result.audienceGap.missing.length);
  assert.equal(data.people.filter((p) => p.kind === 'unknown').length, result.audienceGap.unknown.length);
  assert.ok(pickSentence(ast, result).amount.startsWith('$'));
});

test('unknown teams are never read as nobody missing', () => {
  const gap = { status: 'UNKNOWN', announcementTeam: 'Operations', missing: [], unknown: [{}, {}], covered: [] };
  assert.equal(audienceWords(gap).head, 'Could not be checked.');
  assert.equal(audienceWords({ ...gap, status: 'PARTIAL' }).head, 'Could not be checked.');
  assert.equal(audienceWords(null).head, 'Could not be checked.');
  assert.equal(audienceWords({ ...gap, status: 'COMPLETE', unknown: [] }).head, 'Everyone affected is in Operations.');
});

test('an unmeasured or empty box never yields a coordinate that is not a number', () => {
  const ast = compilePolicy(SAMPLE_POLICIES[0].text);
  const data = storyData({ requests, ast, result: replay({ draft: ast, requests }) });
  const sizes = [{ width: 0, height: 0 }, { width: 640, height: 0 }, { width: undefined, height: 720 }, { width: NaN, height: NaN }, undefined];
  for (const size of sizes) {
    for (const p of [0, 0.3, 0.6, 0.72, 0.9, 1, NaN, undefined]) {
      const scene = storyScene(data, size, p);
      for (const item of [...scene.notes, ...scene.people]) assert.ok(Number.isFinite(item.x) && Number.isFinite(item.y));
    }
  }
});

test('on a phone the answer names keep a column no note can enter', () => {
  const ast = compilePolicy(SAMPLE_POLICIES[0].text, { knownTeams: [...new Set(requests.flatMap((r) => r.teams ?? []))] });
  const result = replay({ draft: ast, requests, announcementTeam: SAMPLE_POLICIES[0].announcementTeam });
  const data = storyData({ requests, result, ast });
  for (const width of [320, 350, 440]) {
    // Every answer given, staff fully drawn, before the notes leave for the next step.
    const scene = storyScene(data, { width, height: 440 }, 0.45);
    assert.equal(scene.narrow, true);
    assert.equal(scene.notes.length, 48);
    for (const note of scene.notes) assert.ok(note.x - scene.size / 2 >= scene.pad + 86, `${width}: ${note.id} at ${note.x}`);
  }
});
