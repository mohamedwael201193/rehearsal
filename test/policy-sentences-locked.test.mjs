// The 40 sentences set aside before the first reader was written.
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

// First run, before the file was opened: 5 of 32 rules correct, 27 not understood, 0 wrong. The file has since been read
// while improving the reader, so the count below is a regression check and not a blind result.
test('locked-40, now used for development: nothing is misread and the share read does not fall', () => {
  const { counts, results } = scoreSentences(sentences);
  const rules = results.filter((r, i) => sentences[i].expected !== null);
  const correct = rules.filter((r) => r.result === 'correct').length;
  console.log(`locked-40 (opened): ${correct} of ${rules.length} rules correct, ${counts.wrong} wrong`);
  assert.equal(counts.wrong, 0);
  assert.equal(rules.length, 32);
  assert.equal(counts.correctNonRules, 8);
  assert.ok(correct >= 24);
});
