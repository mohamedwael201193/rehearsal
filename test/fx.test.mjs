import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toCurrency } from '../src/engine/fx.js';
import { evaluateRequest, replay } from '../src/engine/replay-engine.js';
import { compilePolicy } from '../src/engine/policy-compiler.js';

const draft = compilePolicy('Purchases over $108 need VP approval.\nEverything else goes to Finance.');
const req = (amount, currency) => ({ id: 'r', amount, currency });

test('listed currencies convert with integer rates', () => {
  assert.equal(toCurrency(100, 'EUR', 'USD'), 108);
  assert.equal(toCurrency(127, 'USD', 'GBP'), 100);
  assert.equal(toCurrency(1, 'JPY', 'USD'), null);
});

test('the limit is exact across currencies and an unlisted one stays undecided', () => {
  assert.equal(evaluateRequest(draft, req(100, 'EUR')).verdict, 'NEEDS_FINANCE');
  const over = evaluateRequest(draft, req(100.01, 'EUR'));
  assert.deepEqual([over.verdict, over.fx], ['NEEDS_VP', { from: 'EUR', to: 'USD', rate: 1.08 }]);
  assert.deepEqual(evaluateRequest(draft, req(9000, 'JPY')).missingFacts, ['currency']);
});

test('the normalised dollar total appears only with another listed currency', () => {
  const summary = (currency) => replay({ draft, requests: [{ ...req(200, currency), previousOutcome: 'AUTO_APPROVED' }] }).summary;
  assert.equal(summary('EUR').normalizedUSD.flippedAmount, 216);
  assert.equal('normalizedUSD' in summary('USD'), false);
  assert.equal('normalizedUSD' in summary('JPY'), false);
});

test('converted spend under a dollar cap is summed to the cent', () => {
  const draft = compilePolicy('Total spend over $1,000 per month needs CFO approval.\nEverything else goes to Finance.');
  const request = (id, amount, currency) => ({ id, amount, currency, previousOutcome: 'NEEDS_FINANCE', createdAt: '2026-11-01T00:00:00Z' });
  const last = (gbp) => replay({ draft, requests: [request('a', 500, 'EUR'), request('b', gbp, 'GBP')] }).traces[1];
  assert.equal(last(300).rehearsedOutcome, 'NEEDS_FINANCE');
  assert.equal(last(400).rehearsedOutcome, 'NEEDS_VP');
  assert.equal(last(400).periodSpend.total, 1048);
});
