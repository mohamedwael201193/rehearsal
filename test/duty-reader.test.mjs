// Long policy sentences kept as duties: what is taken out, what is left unread, and that none of them decides anything.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { replay } from '../src/engine/replay-engine.js';
import { whoAt } from '../src/engine/duty-reader.js';

const one = (text) => {
  const { clauses } = compilePolicy(text);
  assert.equal(clauses.length, 1, text);
  return clauses[0];
};
const duties = (c) => (c.requires ?? []).map((r) => (r.approvers ? [r.type, r.approvers, r.mode ?? 'all'] : r.count ? [r.type, r.count] : [r.type]));
const range = (c) => c.conditions.amount && [c.conditions.amount.min, c.conditions.amount.minInclusive, c.conditions.amount.max, c.conditions.amount.maxInclusive, c.conditions.amount.currency ?? 'USD'];

test('amounts, approvers, quotes and papers are taken out of long sentences', () => {
  for (const [text, want, amount = null] of [
    ['ALL orders over $2,500 will be reviewed by the Finance Department and are subject to final approval by the Senior Vice President of Finance.',
      [['approval', ['Senior Vice President of Finance'], 'all'], ['other']], [2500, false, null, true, 'USD']],
    ['NOTE: Any request to spend restricted grant funds are reviewed and approved by the Controller or Senior Accountant.', [['approval', ['Controller', 'Senior Accountant'], 'any']]],
    ['£10,001+ – The project lead needs to receive a minimum of 3 quotes and present the summary to the board for vote.', [['approval', ['board'], 'all'], ['quotes', 3]], [10001, true, null, true, 'GBP']],
    ['For purchases from $1,001- $4,999: At least two (2) quotes are required.', [['quotes', 2]], [1001, true, 4999, true, 'USD']],
    ['A credit card purchase request form should be completed and approved by the cardholder prior to the purchase where possible.', [['approval', ['cardholder'], 'all'], ['documentation']]],
    ['Without the written approval of the President, the University will not enter into contracts with former employees.', [['approval', ['President'], 'all']]],
  ]) {
    const clause = one(text);
    assert.equal(clause.kind, 'requirement', text);
    assert.equal(clause.verbatim, true, text);
    assert.deepEqual(duties(clause), want, text);
    assert.deepEqual(range(clause), amount, text);
    assert.ok(clause.reading.includes(text.replace(/\.$/, '')), 'the whole sentence is shown');
  }
});

test('an exception is shown beside the ban it lifts', () => {
  const clause = one('Purchasing from a business owned by an employee is prohibited unless approved in advance by the City Manager.');
  assert.deepEqual(duties(clause), [['conduct']]);
  assert.equal(clause.exceptions[0].rawText, 'unless approved in advance by the City Manager');
});

test('what could be lost or turned around stays unread', () => {
  for (const text of [
    'Purchases over $25,000 require the approval of the administrator having authority for the charged account, the Chief Operating Officer and the Chief Executive Officer.',
    'All departmental purchases of equipment over $5,000 must usually be approved in writing by the Director of Finance before the order.',
    'Departments do not need the approval of the Director of Finance for the purchase of equipment that costs less than $5,000.',
    'Purchases from $1,000 to $5,000 require two written quotes and all purchases from $5,000 to $10,000 require three written quotes.',
    'Purchasing will recommend one or multiple vendors to the evaluation team, based on the combined scores.',
    'Large purchases of equipment by any department of the college must be approved in writing by the Director of Finance.',
  ]) assert.ok(compilePolicy(text).clauses.every((c) => c.kind === 'unparsed'), text);
});

test('a short draft that asks for approval is reported for rewording, not kept as a note', () => {
  for (const text of ['New vendors or purchases over $500 need Finance approval.', 'Purchases from Mars need Finance approval.']) {
    assert.equal(one(text).kind, 'unparsed', text);
  }
});

test('names of approvers', () => {
  assert.deepEqual(whoAt('the Director of Finance and Resources or the Chief Executive before any order').names, ['Director of Finance and Resources', 'Chief Executive']);
  assert.deepEqual(whoAt('City Manager, City Attorney and City Council').names, ['City Manager', 'City Attorney', 'City Council']);
  assert.equal(whoAt('a quarterly process'), null);
});

test('a sentence kept in its own words never changes an answer, and is never said to apply', () => {
  const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/policy-sentences/${name}.json`, import.meta.url), 'utf8')).sentences;
  const base = 'Purchases over $5,000 need VP approval.\nEverything else needs Finance approval.';
  const requests = [100, 4000, 6000, 60000].map((amount, i) => ({ id: `r${i}`, amount, currency: 'USD', summary: 'Quotes for travel, software and a tender', previousOutcome: 'AUTO_APPROVED' }));
  const answers = (text) => replay({ draft: compilePolicy(text), requests });
  const want = answers(base).traces.map((t) => t.rehearsedOutcome);
  let kept = 0;
  for (const { sentence } of [...load('dev-40'), ...load('locked-40')]) {
    const clauses = compilePolicy(sentence).clauses;
    if (!clauses.every((c) => c.verbatim)) continue;
    kept += 1;
    const { traces, summary } = answers(`${base}\n${sentence}`);
    assert.deepEqual(traces.map((t) => t.rehearsedOutcome), want, sentence);
    assert.ok(summary.requirements.every((r) => r.applies === 0), sentence);
  }
  assert.ok(kept >= 20);
});

test('a negated comparison is never read the other way round', () => {
  for (const [words, want] of [
    ['does not exceed $40,000', [null, true, 40000, true, 'USD']], ['is not over $40,000', [null, true, 40000, true, 'USD']],
    ['is not more than $40,000', [null, true, 40000, true, 'USD']], ['is not below $40,000', [40000, true, null, true, 'USD']],
    ['exceeds $40,000', [40000, false, null, true, 'USD']], ['is over $40,000', [40000, false, null, true, 'USD']],
  ]) {
    const { clauses } = compilePolicy(`When the price of laboratory equipment ${words}, quotations must be obtained from two qualified sources.`);
    for (const c of clauses) if (c.kind !== 'unparsed') assert.deepEqual(range(c), want, words);
    const [short] = compilePolicy(`If the total cost ${words}, three quotes are required.`).clauses;
    if (short.kind !== 'unparsed') assert.deepEqual(range(short), want, words);
  }
  assert.equal(range(one('If the total cost does not exceed $40,000, three quotes are required.'))[2], 40000);
});
