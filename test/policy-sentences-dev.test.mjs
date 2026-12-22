import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scoreSentences, compareReading } from './policy-sentence-score.mjs';

const dev = JSON.parse(readFileSync(new URL('./fixtures/policy-sentences/dev-40.json', import.meta.url), 'utf8')).sentences;

test('dev-40: no wrong reading, and the share read correctly does not fall', () => {
  const { counts, results } = scoreSentences(dev);
  console.log(`dev-40: ${counts.correct - counts.correctNonRules} rules correct, ${counts.correctNonRules} non-rules left unread, ${counts.not_understood} not understood, ${counts.wrong} wrong`);
  for (const r of results) if (r.result !== 'correct') console.log(`  ${r.id} ${r.result} ${r.differences.join('; ')}`);
  assert.deepEqual(results.filter((r) => r.result === 'wrong'), []);
  assert.ok(counts.correct - counts.correctNonRules >= 28);
});

test('compareReading tells apart correct, unread and wrong', () => {
  const expected = { amount: { min: 500, minInclusive: false, max: null, maxInclusive: false, currency: 'USD', per: null }, actions: [{ type: 'quotes', who: null, count: 3 }], exceptions: null };
  const clause = (min) => ({ kind: 'requirement', verdict: null, exceptions: [], requires: [{ type: 'quotes', count: 3 }], conditions: { amount: { min, max: null, minInclusive: false, maxInclusive: true } } });
  assert.equal(compareReading(expected, [clause(500)]).result, 'correct');
  assert.equal(compareReading(expected, [clause(600)]).result, 'wrong');
  assert.equal(compareReading(expected, [{ kind: 'unparsed' }]).result, 'not_understood');
  assert.equal(compareReading(null, [clause(500)]).result, 'wrong');
});
