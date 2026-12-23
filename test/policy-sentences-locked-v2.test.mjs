// The second blind set: scored once by the reader in commit 1f0d217, and recorded as it came out. Both targets were missed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { compilePolicy } from '../src/engine/policy-compiler.js';

const at = (name) => new URL(`./fixtures/policy-sentences/${name}`, import.meta.url);
const raw = readFileSync(at('locked-40-v2.json'));
const { sentences } = JSON.parse(raw);
const run = JSON.parse(readFileSync(at('locked-40-v2-first-run.json'), 'utf8'));

test('locked-40-v2 is the file that was locked, from at least 8 organisations', () => {
  assert.equal(createHash('sha256').update(raw).digest('hex'), 'e3b5c792ff23611b9982bc0a59f5d9478da37c7781446024ee9c39702a3847b5');
  assert.equal(sentences.length, 40);
  assert.equal(new Set(sentences.map((s) => s.source.org)).size, 10);
  const earlier = ['locked-40.json', 'dev-40.json'].flatMap((n) => JSON.parse(readFileSync(at(n), 'utf8')).sentences);
  assert.ok(sentences.every((s) => !earlier.some((e) => e.source.org === s.source.org || e.sentence === s.sentence)));
});

test('locked-40-v2, the one blind run: 19 of 30 rules correct, 10 not understood, 1 wrong; 4 of 10 other sentences left alone', () => {
  console.log(`locked-40-v2, blind run: ${run.rules.correct} of ${run.rules.total} rules correct, ${run.rules.wrong + run.sentencesWithoutARule.wrong} wrong readings`);
  assert.deepEqual(run.rules, { total: 30, correct: 19, notUnderstood: 10, wrong: 1 });
  assert.deepEqual(run.sentencesWithoutARule, { total: 10, leftAlone: 4, wrong: 6 });
  const count = (result) => run.results.filter((r) => r.result === result).length;
  assert.deepEqual([count('correct'), count('not_understood'), count('wrong')], [23, 10, 7]);
});

test('no sentence that was read wrongly in the blind run can decide a request', () => {
  for (const { id } of run.results.filter((r) => r.result === 'wrong')) {
    for (const c of compilePolicy(sentences.find((s) => s.id === id).sentence).clauses) assert.ok(['requirement', 'unparsed'].includes(c.kind), id);
  }
});
