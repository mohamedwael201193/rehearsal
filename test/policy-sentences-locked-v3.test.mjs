// The third blind set: scored once by the reader in commit 649f9f0, and recorded as it came out.
// With the second reading the 88% target for rules was met. The target of at most one wrong reading was missed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { clausesAfterOne } from './policy-second-reading.mjs';

const at = (name) => new URL(`./fixtures/policy-sentences/${name}`, import.meta.url);
const load = (name) => JSON.parse(readFileSync(at(name), 'utf8'));
const { sentences } = load('locked-40-v3.json');
const run = load('locked-40-v3-first-run.json');
const proposals = load('locked-40-v3-proposals.json');

test('locked-40-v3 is the file that was locked, from 16 organisations not used before', () => {
  assert.equal(createHash('sha256').update(readFileSync(at('locked-40-v3.json'))).digest('hex'), '85a845e77c7fe982b55f7f5a2ad66832f96cc6ad34f644c13ecbe2d25422f2d7');
  assert.equal(sentences.length, 40);
  assert.equal(new Set(sentences.map((s) => s.source.org)).size, 16);
  const earlier = ['locked-40.json', 'dev-40.json', 'locked-40-v2.json'].flatMap((n) => load(n).sentences);
  assert.ok(sentences.every((s) => !earlier.some((e) => e.source.org === s.source.org || e.sentence === s.sentence)));
});

test('locked-40-v3, the one blind run: 30 of 34 rules correct with the second reading, 16 without, 5 and 6 wrong readings', () => {
  const both = run.withSecondReading;
  console.log(`locked-40-v3, blind run: ${both.rules.correct} of ${both.rules.total} rules correct, ${both.rules.wrong + both.sentencesWithoutARule.wrong} wrong readings`);
  assert.deepEqual(both.rules, { total: 34, correct: 30, notUnderstood: 1, wrong: 3 });
  assert.deepEqual(both.sentencesWithoutARule, { total: 6, leftAlone: 4, wrong: 2 });
  assert.deepEqual(run.alone.rules, { total: 34, correct: 16, notUnderstood: 15, wrong: 3 });
  assert.deepEqual(run.alone.sentencesWithoutARule, { total: 6, leftAlone: 3, wrong: 3 });
  for (const side of [run.alone, both]) {
    const count = (result) => side.results.filter((r) => r.result === result).length;
    assert.deepEqual([count('correct'), count('not_understood'), count('wrong')],
      [side.rules.correct + side.sentencesWithoutARule.leftAlone, side.rules.notUnderstood, side.rules.wrong + side.sentencesWithoutARule.wrong]);
  }
});

test('no sentence that was read wrongly in the blind run can decide a request', () => {
  const wrong = [run.alone, run.withSecondReading].flatMap((side) => side.results.filter((r) => r.result === 'wrong'));
  for (const { id } of wrong) {
    for (const c of clausesAfterOne(sentences.find((s) => s.id === id).sentence, proposals)) assert.ok(['requirement', 'unparsed'].includes(c.kind), id);
  }
});
