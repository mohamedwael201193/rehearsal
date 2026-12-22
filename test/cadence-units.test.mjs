import test from 'node:test';
import assert from 'node:assert/strict';
import { compilePolicy, patchClauseThreshold } from '../src/engine/policy-compiler.js';
import { evaluateRequest } from '../src/engine/replay-engine.js';
import { suggestFixes } from '../src/engine/smallest-fix.js';
import { formatThreshold, clauseThresholds } from '../src/engine/units.js';

const one = (text) => {
  const ast = compilePolicy(text);
  assert.equal(ast.clauses.length, 1, text);
  assert.equal(ast.clauses[0].kind, 'rule', text);
  return ast.clauses[0];
};
const rejected = (text) => assert.ok(compilePolicy(text).clauses.every((c) => c.kind === 'unparsed'), text);
const policy = (rule) => compilePolicy(`${rule}\nEverything else goes to Finance.`);
const ask = (rule, request) => evaluateRequest(policy(rule), { id: 'r', currency: 'USD', ...request });

test('pounds compile like euros and are never converted', () => {
  for (const money of ['£500', '500 GBP', 'GBP 500', '500 pounds', '£ 500']) {
    const { amount } = one(`Purchases over ${money} need VP approval.`).conditions;
    assert.deepEqual([amount.min, amount.currency], [500, 'GBP'], money);
  }
  const rule = 'Purchases over £500 need VP approval.';
  assert.equal(ask(rule, { amount: 501, currency: 'GBP' }).verdict, 'NEEDS_VP');
  assert.equal(ask(rule, { amount: 500, currency: 'GBP' }).verdict, 'NEEDS_FINANCE');
  for (const currency of ['USD', 'EUR']) {
    const out = ask(rule, { amount: 900, currency });
    assert.deepEqual([out.verdict, out.missingFacts], ['UNDECIDED', ['currency']]);
    assert.match(out.explanation, /pound amount/);
  }
  assert.deepEqual(one('Purchases between £100 and £500 need VP approval.').conditions.amount.currency, 'GBP');
  assert.equal(formatThreshold(5000, 'amount', { currency: 'GBP' }), '£5,000');
  for (const text of ['Purchases over £500 dollars need VP approval.', 'Purchases over €500 GBP need VP approval.',
    'Purchases over £100 or €90 need VP approval.', 'Purchases between £100 and €500 need VP approval.']) rejected(text);
});

test('weeks are exact calendar days; hours are their own unit', () => {
  const weeks = one('Leave over 2 weeks needs VP approval.');
  assert.equal(weeks.conditions.days.min, 14);
  assert.equal(clauseThresholds(weeks)[0].label, '2 weeks (14 days)');
  assert.equal(one('Leave over 14 days needs VP approval.').conditions.days.min, 14);
  assert.equal(clauseThresholds(one('Leave over 14 days needs VP approval.'))[0].label, '14 days');
  assert.deepEqual(one('Leave between 1 and 2 weeks needs VP approval.').conditions.days.min, 7);
  assert.deepEqual(one('Leave between 5 days and 2 weeks needs VP approval.').conditions.days, { min: 5, max: 14, minInclusive: true, maxInclusive: true });
  const hours = one('Training over 8 hours needs Manager approval.');
  assert.equal(hours.conditions.hours.min, 8);
  assert.equal('days' in hours.conditions, false);
  assert.equal(formatThreshold(1, 'hours'), '1 hour');
  assert.deepEqual(ask('Training over 8 hours needs VP approval.', { category: 'training', days: 30 }).missingFacts, ['hours']);
  assert.equal(ask('Training over 8 hours needs VP approval.', { category: 'training', hours: 9 }).verdict, 'NEEDS_VP');
  assert.deepEqual(ask('Leave over 2 weeks needs VP approval.', { category: 'leave', hours: 900 }).missingFacts, ['days']);
  assert.equal(ask('Leave over 2 weeks needs VP approval.', { category: 'leave', days: 15 }).verdict, 'NEEDS_VP');
  for (const text of ['Purchases over 8 hours need VP approval.', 'Leave over 2 business weeks needs VP approval.',
    'Leave over 2 months needs VP approval.', 'Purchases over 2 weeks need VP approval.']) rejected(text);
});

test('monthly and yearly limits on recurring requests', () => {
  const wordings = [
    ['Software over $100 per month needs VP approval.', 'month'], ['Subscriptions over $100 a month need VP approval.', 'month'],
    ['SaaS over $100 monthly needs VP approval.', 'month'], ['Licences over $100/month need VP approval.', 'month'],
    ['Monthly software over $100 needs VP approval.', 'month'], ['Contractors over $100 per year need VP approval.', 'year'],
    ['Access over $100 annually needs VP approval.', 'year'], ['Recurring purchases over $100 annual need VP approval.', 'year'],
    ['Software over $100/year needs VP approval.', 'year'], ['Annual subscriptions over $100 need VP approval.', 'year'],
    ['Software $100 or more per month needs VP approval.', 'month'],
  ];
  for (const [text, per] of wordings) assert.equal(one(text).conditions.amount.per, per, text);

  const monthly = 'Software over $100 per month needs VP approval.';
  const at = (amount, cadence, rule = monthly) => ask(rule, { category: 'software', amount, cadence });
  assert.equal(at(100, 'month').verdict, 'NEEDS_FINANCE');
  assert.equal(at(100.01, 'month').verdict, 'NEEDS_VP');
  assert.equal(at(1200, 'year').verdict, 'NEEDS_FINANCE');
  assert.equal(at(1200.01, 'year').verdict, 'NEEDS_VP');
  const yearly = 'Software over $1,000 per year needs VP approval.';
  assert.equal(at(83.33, 'month', yearly).verdict, 'NEEDS_FINANCE');
  assert.equal(at(83.34, 'month', yearly).verdict, 'NEEDS_VP');
  assert.equal(at(9999, 'one-time').verdict, 'NEEDS_FINANCE');
  for (const cadence of [undefined, null, 'weekly']) assert.deepEqual(at(9999, cadence).missingFacts, ['cadence']);
  assert.equal(formatThreshold(100, 'amount', { per: 'month' }), '$100 per month');
});

test('totals and non-recurring subjects are not read as per-request limits', () => {
  for (const text of ['Marketing spend over $2,000 per month needs VP approval.', 'Software spend over $2,000 per month needs VP approval.',
    'Purchases over $500 per month need Finance approval.', 'Offsites over $150 per month need VP approval.',
    'Software or hardware over $50 per month needs VP approval.', 'Software over $50 per person per month needs VP approval.',
    'Software over $50 needs VP approval annually.', 'Software over $50 per quarter needs VP approval.']) rejected(text);
  assert.match(compilePolicy('Marketing spend over $2,000 per month needs VP approval.').diagnostics[0].message, /budget/);
});

test('patching and smallest fix keep the unit wording', () => {
  const patch = (text, value, unit) => patchClauseThreshold(compilePolicy(text), 'c1', 'min', value, unit).source;
  assert.equal(patch('Leave over 2 weeks needs VP approval.', 21, 'days'), 'Leave over 3 weeks needs VP approval.');
  assert.equal(patch('Leave over 2 weeks needs VP approval.', 10, 'days'), 'Leave over 10 days needs VP approval.');
  assert.equal(patch('Leave between 1 and 2 weeks needs VP approval.', 14, 'days'), 'Leave between 2 and 2 weeks needs VP approval.');
  assert.throws(() => patchClauseThreshold(compilePolicy('Leave between 1 and 2 weeks needs VP approval.'), 'c1', 'max', 10, 'days'), TypeError);
  assert.equal(patch('Training over 8 hours needs VP approval.', 9, 'hours'), 'Training over 9 hours needs VP approval.');
  assert.equal(patch('Software over $100 per month needs VP approval.', 150, 'amount'), 'Software over $150 per month needs VP approval.');
  assert.equal(patch('Software over 100 GBP/year needs VP approval.', 150, 'amount'), 'Software over £150/year needs VP approval.');

  const fix = (rule, request) => suggestFixes({
    ast: policy(rule), goal: 'fewer_finance',
    requests: [{ id: 'r', currency: 'USD', previousOutcome: 'NEEDS_FINANCE', ...request }],
  }).suggestions.map((s) => s.label);
  assert.match(fix('Software under $50 per month is auto-approved.', { category: 'software', amount: 960, cadence: 'year' })[0], /\$50 per month to \$8\d per month/);
  assert.match(fix('Leave up to 1 week is auto-approved.', { category: 'leave', days: 9 })[0], /1 week \(7 days\) to 9 days/);
});
