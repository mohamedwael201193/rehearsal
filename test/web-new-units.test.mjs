// The value editor reads and rewrites pounds, hours, weeks and monthly limits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAmount, sliderSpec, valueWords } from '../web/src/workspace/model.js';
import { compilePolicy, patchClauseThreshold } from '../src/engine/policy-compiler.js';

test('typed values parse in every unit', () => {
  assert.equal(parseAmount('£1,250'), 1250);
  assert.equal(parseAmount('16 hours', 'hours'), 16);
  assert.equal(parseAmount('soon', 'hours'), null);
  assert.deepEqual(sliderSpec(16, 'hours'), { min: 0, max: 50, step: 1 });
  assert.match(valueWords({ hours: 16 }).toString(), /16 hours/);
});

test('editing a value rewrites the sentence and still compiles to the new value', () => {
  for (const [text, unit, next, check] of [
    ['Requests over £500 need VP approval.', 'amount', 600, (c) => c.amount.min === 600 && c.amount.currency === 'GBP'],
    ['Software over $500 per month needs VP approval.', 'amount', 750, (c) => c.amount.min === 750 && c.amount.per === 'month'],
    ['Training over 16 hours needs Manager approval.', 'hours', 24, (c) => c.hours.min === 24],
    ['Leave over 2 weeks needs Manager approval.', 'days', 21, (c) => c.days.min === 21],
    ['Leave over 2 weeks needs Manager approval.', 'days', 10, (c) => c.days.min === 10],
  ]) {
    const ast = compilePolicy(text);
    const edited = patchClauseThreshold(ast, ast.clauses[0].id, 'min', next, unit);
    assert.ok(check(edited.clauses[0].conditions), text);
    const again = compilePolicy(edited.clauses[0].rawText);
    assert.equal(again.clauses[0].kind, 'rule', edited.clauses[0].rawText);
    assert.deepEqual(again.clauses[0].conditions, edited.clauses[0].conditions, edited.clauses[0].rawText);
  }
});
