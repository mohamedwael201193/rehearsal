// The fourth blind set: scored once by the reader in commit 0d7035f, and recorded as it came out.
// Both targets were missed: 88% of the rules read, and at most one wrong reading.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { checkReading } from '../src/engine/assisted-reading.js';
import { clausesAfter } from './policy-second-reading.mjs';

const at = (name) => new URL(`./fixtures/policy-sentences/${name}`, import.meta.url);
const load = (name) => JSON.parse(readFileSync(at(name), 'utf8'));
const { sentences } = load('locked-40-v4.json');
const run = load('locked-40-v4-first-run.json');
const answers = load('locked-40-v4-answers.json');

test('locked-40-v4 is the file that was locked, from 26 organisations not used before', () => {
  assert.equal(createHash('sha256').update(readFileSync(at('locked-40-v4.json'))).digest('hex'), 'c791b66725678c1af84de9196e971368eadf6bb128131e7d0e995d7a3a93ccac');
  assert.equal(sentences.length, 40);
  assert.equal(new Set(sentences.map((s) => s.source.org)).size, 26);
  const earlier = ['locked-40.json', 'dev-40.json', 'locked-40-v2.json', 'locked-40-v3.json'].flatMap((n) => load(n).sentences);
  assert.ok(sentences.every((s) => !earlier.some((e) => e.source.org === s.source.org || e.sentence === s.sentence)));
});

test('locked-40-v4, the one blind run: 26 of 32 rules correct with the second reading, 13 without, 3 wrong readings each', () => {
  const both = run.withSecondReading;
  console.log(`locked-40-v4, blind run: ${both.rules.correct} of ${both.rules.total} rules correct, ${both.rules.wrong + both.sentencesWithoutARule.wrong} wrong readings`);
  assert.deepEqual(both.rules, { total: 32, correct: 26, notUnderstood: 4, wrong: 2 });
  assert.deepEqual(both.sentencesWithoutARule, { total: 8, leftAlone: 7, wrong: 1 });
  assert.deepEqual(run.alone.rules, { total: 32, correct: 13, notUnderstood: 18, wrong: 1 });
  assert.deepEqual(run.alone.sentencesWithoutARule, { total: 8, leftAlone: 6, wrong: 2 });
  for (const side of [run.alone, both]) {
    const count = (result) => side.results.filter((r) => r.result === result).length;
    assert.deepEqual([count('correct'), count('not_understood'), count('wrong')],
      [side.rules.correct + side.sentencesWithoutARule.leftAlone, side.rules.notUnderstood, side.rules.wrong + side.sentencesWithoutARule.wrong]);
  }
});

test('no sentence that was read wrongly in the blind run can decide a request', () => {
  const wrong = [run.alone, run.withSecondReading].flatMap((side) => side.results.filter((r) => r.result === 'wrong'));
  for (const { id } of wrong) {
    const { sentence } = sentences.find((s) => s.id === id);
    for (const c of [...compilePolicy(sentence).clauses, ...clausesAfter(sentence, answers)]) assert.ok(['requirement', 'unparsed'].includes(c.kind), id);
  }
});

test('a limit that approval can lift, and an amount nobody pointed at, go to a person', () => {
  const lifted = 'No more than $300 may be claimed for a hotel without the approval of the director in writing.';
  const answer = (over) => ({ states_rule: true, actions: [{ type: 'approval', quote: 'without the approval of the director', who: 'director', count: null }], exception: null, ...over });
  assert.match(checkReading(lifted, answer({ amount: { min: null, min_inclusive: false, max: 300, max_inclusive: true } })).dropped, /above the limit/);
  assert.match(checkReading(lifted, answer({ amount: null })).dropped, /left out/);
  assert.ok(compilePolicy(lifted).clauses.every((c) => c.kind === 'unparsed'));
  const under = 'Orders up to $300 must have the approval of the director in writing before they are placed.';
  assert.ok(checkReading(under, { ...answer({ amount: { min: null, min_inclusive: false, max: 300, max_inclusive: true } }), actions: [{ type: 'approval', quote: 'approval of the director', who: 'director', count: null }] }).body);
});
