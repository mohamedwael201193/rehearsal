import test from 'node:test';
import assert from 'node:assert/strict';
import { compilePolicy, patchClauseThreshold } from '../src/engine/policy-compiler.js';
import { SAMPLE_POLICIES } from '../src/data/q4-finance-ledger.js';
import { clauseParts, parseAmount, publishBlockers, sliderSpec } from '../web/src/workspace/model.js';

test('clause parts reproduce every sample sentence exactly', () => {
  for (const policy of SAMPLE_POLICIES) {
    for (const clause of compilePolicy(policy.text).clauses) {
      assert.equal(clauseParts(clause).map((p) => p.text).join(''), clause.rawText);
    }
  }
});

test('every amount button can be patched', () => {
  const ast = compilePolicy('Purchases over $500 are refused unless under $900.\nEverything else needs Finance approval.');
  for (const clause of ast.clauses) {
    for (const { token } of clauseParts(clause)) {
      if (token?.type === 'amount') assert.doesNotThrow(() => patchClauseThreshold(ast, clause.id, token.field, 750));
    }
  }
});

test('slider range holds the value and typed amounts are strict', () => {
  for (const value of [0, 150, 500, 2000, 5000, 75000]) assert.ok(sliderSpec(value).max > value);
  assert.equal(parseAmount('$2,500'), 2500);
  assert.equal(parseAmount('lots'), null);
});

test('publishing waits for undecided requests', () => {
  const ast = compilePolicy('Everything else needs Finance approval.');
  const result = { traces: [{ requestId: 'a', rehearsedOutcome: 'UNDECIDED' }] };
  assert.equal(publishBlockers(ast, result).requestId, 'a');
  assert.equal(publishBlockers(ast, result, { a: 'REFUSED' }), null);
});
