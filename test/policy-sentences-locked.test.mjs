// The 40 sentences set aside before the reader was written. The numbers are the first run, checked by hand,
// and are recorded as they came out: the target of 80% was missed. A higher count later is not a blind result.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { scoreSentences } from './policy-sentence-score.mjs';

const raw = readFileSync(new URL('./fixtures/policy-sentences/locked-40.json', import.meta.url));
const { sentences } = JSON.parse(raw);

test('locked-40 is the file that was set aside', () => {
  assert.equal(createHash('sha256').update(raw).digest('hex'), 'b272144c4c48eec380f21b096f4258ed7f94c3fd3c884c6f1eee1033eb4ae58a');
  assert.equal(sentences.length, 40);
});

test('locked-40, first run: 5 of 32 rules read correctly, 27 not understood, 0 wrong, 8 of 8 other sentences left alone', () => {
  const { counts, results } = scoreSentences(sentences);
  const rules = results.filter((r, i) => sentences[i].expected !== null);
  const ids = (result) => rules.filter((r) => r.result === result).map((r) => r.id).sort();
  console.log(`locked-40: ${ids('correct').length} of ${rules.length} rules correct, ${ids('not_understood').length} not understood, ${counts.wrong} wrong`);
  assert.equal(counts.wrong, 0);
  assert.equal(rules.length, 32);
  assert.equal(counts.correctNonRules, 8);
  assert.deepEqual(ids('correct'), ['S004', 'S012', 'S050', 'S057', 'S080']);
  assert.equal(ids('not_understood').length, 27);
});
