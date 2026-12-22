import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compilePolicy } from '../src/engine/policy-compiler.js';

const A = 'AUTO_APPROVED', F = 'NEEDS_FINANCE', V = 'NEEDS_VP', R = 'REFUSED', U = 'U';
// Expected: clauses as [verdict, conditions, exceptions], or U (must not become a rule). Written before the first run.
const lt = (max) => ({ max }), le = (max) => ({ max, maxI: true }), gt = (min) => ({ min }), ge = (min) => ({ min, minI: true });
const PROBES = [
  ['Purchases up to $500 do not need Finance approval.', [[A, le(500)]]],
  ["Software under $100 doesn't require approval.", [[A, { ...lt(100), cat: 'software' }]]],
  ['No approval is needed for purchases of $250 or less.', [[A, le(250)]]],
  ['Anything over $5,000 must be approved by a VP.', [[V, gt(5000)]]],
  ['Purchases of $10,000 and above require VP sign-off.', [[V, ge(10000)]]],
  ['All travel requires Finance approval.', [[F, { cat: 'travel' }]]],
  ['Gift cards are not allowed.', [[R, { cat: 'gift_cards' }]]],
  ['We do not reimburse gift cards.', U],
  ['Purchases under $5,000 do not need VP approval.', U],
  ['Purchases over $500 cannot be auto-approved.', U],
  ['Purchases over $500 are not approved without Finance review.', U],
  ['No purchases over $500 without Finance approval.', U],
  ['Only purchases under $500 are auto-approved.', U],
  ['Purchases under $500 are auto-approved only for Marketing.', [[A, { ...lt(500), team: 'Marketing' }]]],
  ['Purchases over $1k from new suppliers need Finance approval.', [[F, { ...gt(1000), vendor: 'new' }]]],
  ['Contractors over $2,000 go to the VP.', [[V, { ...gt(2000), cat: 'contractors' }]]],
  ['Marketing may spend up to $1,500 per purchase on events.', [[A, { ...le(1500), team: 'Marketing', cat: 'events' }]]],
  ['Purchases up to $500 per month are auto-approved.', U],
  ['Purchases over $500 per month need Finance approval.', U],
  ['Spend of $500 to $5,000 needs Finance approval.', [[F, { ...ge(500), ...le(5000) }]]],
  ['Purchases greater than $500 need Finance approval.', [[F, gt(500)]]],
  ['Purchases under $500, except software, are auto-approved.', [[A, lt(500), ['software']]]],
  ['Engineering software purchases under $1,000 are pre-approved unless recurring.', [[A, { ...lt(1000), team: 'Engineering', cat: 'software' }, ['recurring']]]],
  ['Non-recurring software is auto-approved.', U],
  ['Hardware from unapproved vendors is refused.', U],
  ['Purchases over $500 need Finance and VP approval.', [[V, gt(500)]]],
  ['Purchases over $500 need Finance approval, and over $5,000 need VP approval.', [[F, gt(500)], [V, gt(5000)]]],
  ['Emergency purchases never need approval.', [[A, { emergency: true }]]],
  ['Purchases below $50 require no Finance approval.', [[A, lt(50)]]],
  ['Purchases over $500 do not need Finance approval if from approved vendors.', [[A, { ...gt(500), vendor: 'approved' }]]],
  ['New vendors or purchases over $500 need Finance approval.', U],
  ['Refunds over $500 need Finance approval.', U],
];

const shape = (c) => {
  const k = c.conditions, out = {};
  if (k.amount?.min != null) { out.min = k.amount.min; if (k.amount.minInclusive) out.minI = true; }
  if (k.amount?.max != null) { out.max = k.amount.max; if (k.amount.maxInclusive) out.maxI = true; }
  if (k.teams.length) out.team = k.teams.join();
  if (k.vendorStatus.length) out.vendor = k.vendorStatus.join();
  if (k.categories.length) out.cat = k.categories.join();
  if (k.recurring) out.recurring = true;
  if (k.emergency) out.emergency = true;
  const ex = c.exceptions.map((x) => x.conditions.categories.join() || (x.conditions.recurring ? 'recurring' : '?'));
  return ex.length ? [c.verdict, out, ex] : [c.verdict, out];
};

function classify(text, expected) {
  const ast = compilePolicy(text);
  if (ast.clauses.every((c) => c.kind === 'unparsed')) return expected === U ? 'right' : 'unparsed';
  try { assert.deepStrictEqual(ast.clauses.map(shape), expected); return 'right'; } catch { return 'misread'; }
}

test('finance-manager sentences are read correctly or reported, never misread', () => {
  const by = { right: [], unparsed: [], misread: [] };
  for (const [text, expected] of PROBES) by[classify(text, expected)].push(text);
  console.log(PROBES.length, 'probes; right', by.right.length, JSON.stringify({ unparsed: by.unparsed, misread: by.misread }));
  assert.deepEqual(by.misread, []);
});
