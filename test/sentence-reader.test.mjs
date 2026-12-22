// Ordinary policy sentences: what is read, what is refused, and the wording offered instead.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { suggestWording } from '../src/engine/suggest-wording.js';
import { replay } from '../src/engine/replay-engine.js';

const one = (text) => {
  const { clauses } = compilePolicy(text);
  assert.equal(clauses.length, 1, text);
  return clauses[0];
};

test('the sentence that once left every request undecided is read in full', () => {
  const text = 'All procurement requests over $25,000 require Finance Director approval and Legal sign-off within 48 hours.';
  const clause = one(text);
  assert.deepEqual([clause.kind, clause.approvers, clause.conditions.amount.min, clause.conditions.amount.minInclusive], ['rule', ['Finance Director', 'Legal'], 25000, false]);
  assert.deepEqual([clause.deadline.value, clause.deadline.unit], [48, 'hours']);
  const requests = [30000, 25000, 400].map((amount, i) => ({ id: `r${i}`, amount, currency: 'USD', previousOutcome: 'AUTO_APPROVED' }));
  const { summary, traces } = replay({ draft: compilePolicy(text), requests });
  assert.equal(summary.undecided, 0);
  assert.deepEqual(traces.map((t) => t.rehearsedOutcome), ['NEEDS_VP', 'AUTO_APPROVED', 'AUTO_APPROVED']);
});

test('approvals, duties, alternatives and exceptions', () => {
  const quotes = one('Purchases between $5,000 and $25,000 require three written quotes and Dean approval.');
  assert.deepEqual([quotes.approver, quotes.requires.map((r) => [r.type, r.count]), quotes.conditions.amount.min, quotes.conditions.amount.max], ['Dean', [['quotes', 3]], 5000, 25000]);
  assert.equal(one('Purchases of $5,000 or more require three quotes.').kind, 'requirement');
  assert.equal(one('Purchases over $5,000 need VP or CFO approval.').approversMode, 'any');
  assert.deepEqual(one('Purchases over $5,000 other than travel need VP approval.').exceptions[0].conditions.categories, ['travel']);
  assert.equal(one('No purchases over $5,000 may be made without VP approval.').verdict, 'NEEDS_VP');
  assert.equal(one('Alcohol may not be purchased.').verdict, 'REFUSED');
});

// Each of these is easy to read as a rule it does not state.
const REFUSED = [
  'Requests over $5,000 do not need VP approval.', 'Requests over $5,000 no longer need VP approval.',
  'Requests over $5,000 need VP approval unless they are under contract.', 'Purchases over $5,000 should usually have VP approval.',
  'Purchases over $5,000 may need VP approval.', 'Purchases over $5,000 must not be approved by Finance.',
  'The VP must not approve purchases over $5,000.', 'Purchases over $5,000 are exempt from VP approval.',
  'Alcohol purchases are not prohibited.', 'Alcohol purchases are prohibited unless approved by the Dean.',
  'Purchases over $5,000 need VP approval within 5 days, otherwise they are refused.', 'Purchases over $5,000 require three quotes or Dean approval.',
  'Requests over $5,000 need VP approval, otherwise they are refused.', 'Purchases over $5,000 before tax need VP approval.', 'Purchases over $5,000 outside Marketing need VP approval.',
  'Purchases over $5,000 besides travel need VP approval.', 'Employees earning over $50,000 need Manager approval.',
  'Suppliers with revenue over $5,000,000 need Legal approval.', 'Contracts with companies worth over $1 million need Legal approval.',
  'Purchases that exceed the budget by more than $500 need Finance approval.', 'Budgets over $50,000 need CFO approval.',
  'Refunds over $500 need Finance approval.', 'Price increases over $500 need Finance approval.', 'Purchases with shipping over $500 need Finance approval.',
  'Purchases over $5,000 rarely require VP approval.', 'Half of purchases over $5,000 need VP approval.',
  'Purchases over $5,000 until June need VP approval.', 'Purchases over $5,000 made last year need VP approval.',
  'Purchases over $5,000 need VP approval for the first month.', 'Purchases over $5,000 need VP approval if the vendor is not approved.',
  'The proposal to require VP approval for purchases over $5,000 was rejected.', 'Requests over $5,000 need VP approval, not Finance approval.',
  'Purchases of $5,000 to $25,000 require two quotes and purchases above $25,000 require a tender.', 'Hotels over $200 a night need Manager approval.',
];
test('a sentence that could be misread is left unread', () => {
  for (const text of REFUSED) assert.ok(compilePolicy(text).clauses.every((c) => c.kind === 'unparsed'), text);
});

test('suggested wording always compiles, says what it leaves out, and is never the opposite', () => {
  const found = suggestWording('Any software spend that goes over $2,000 in the ordinary course really needs CFO approval please.');
  assert.equal(found.wording, 'Software over $2,000 needs CFO approval.');
  assert.ok(found.leavesOut.some((part) => part.includes('ordinary course')));
  assert.equal(one(found.wording).kind, 'rule');
  const never = REFUSED.filter((t) => /\b(?:not|no|unless|exempt|or|rarely|half|besides|outside|rejected|worth|per|night|refunds|budget)\b/i.test(t));
  assert.ok(never.length > 12);
  for (const text of ['Be sensible about lunches.', ...never]) assert.equal(suggestWording(text), null, text);
  assert.equal(compilePolicy('Purchases over $5,000 should usually have VP approval.').clauses[0].kind, 'unparsed', 'an offer is never applied by itself');
});
