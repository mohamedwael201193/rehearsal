// Facts written in ordinary words: messy tickets, what is taken, what stays unknown, and where each fact is said to come from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapIssue } from '../src/forge/jira-adapter.js';
import { amountIn, approverIn, categoryIn, vendorIn, vendorStatusIn } from '../src/forge/issue-text.js';
import { factSourcesOf, sourceLines, sourceRows, sourcesOf } from '../src/engine/fact-sources.js';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { replay } from '../src/engine/replay-engine.js';
import { createReceipt, verifyReceipt } from '../src/engine/receipt.js';
import { renderReceiptStorage } from '../src/forge/confluence-adapter.js';
import { buildReceipt } from '../web/src/printer/receiptModel.js';

const doc = (...lines) => ({ type: 'doc', version: 1, content: lines.map((text) => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] })) });
const issue = (id, summary, lines = [], comments = [], more = {}) => ({
  id: String(id), key: `PUR-${id}`,
  fields: {
    summary, description: doc(...lines), reporter: { accountId: 'u1', displayName: 'Sam' }, created: '2026-12-01T09:00:00.000Z', labels: [],
    comment: { comments: comments.map((c) => (typeof c === 'string' ? { body: doc(c) } : c)) }, ...more,
  },
});
const read = (...args) => mapIssue(issue(1, ...args));

// Written the way people write them. [summary, description, comments, what is read, where from]
const TICKETS = [
  ['pls approve!! new laptops for the london team', ['hi all,', 'we need 6 laptops for the new starters (they start on the 14th!!). Quote from Northwind Traders Ltd came back at £8,940.00 inc VAT, attached.', 'thx'], [],
    { amount: 8940, currency: 'GBP', vendor: 'Northwind Traders Ltd', category: 'hardware' }, { amount: 'description', vendor: 'description', category: 'summary' }],
  ['Figma renewal', ['It is $45 per seat, 120 seats, so total is $5,400 for the year. Budget was $6,000 last year.'], [],
    { amount: 5400, currency: 'USD' }, { amount: 'description' }],
  ['Conference booth - Berlin', ['Sponsorship package, see PDF'], ['Any news on the price?', 'ok they confirmed, cost is €12.5k'],
    { amount: 12500, currency: 'EUR', category: 'events' }, { amount: 'comment', category: 'summary' }],
  ['URGENT: contractor for data migration 14k USD', ['Supplier is Blue Yonder Partners. They are a new vendor so finance will need the forms.'], ['Still waiting on sign-off from the CFO'],
    { amount: 14000, currency: 'USD', vendor: 'Blue Yonder Partners', vendorStatus: 'new', category: 'contractors', approverMention: { who: 'CFO', state: 'asked' } },
    { amount: 'summary', vendor: 'description', vendorStatus: 'description', category: 'summary', approverMention: 'comment' }],
  ['Monitoring tool', ['Subscription with Acme Cloud, $250/month, approved by Dana Reyes in the last 1:1'], [],
    { amount: 250, currency: 'USD', cadence: 'month', vendor: 'Acme Cloud', approverMention: { who: 'Dana Reyes', state: 'approved' }, previousOutcome: null },
    { amount: 'description', vendor: 'description', approverMention: 'description' }],
  ['Hotel for offsite planning trip', ['CAD 1,900 total'], [], { amount: 1900, currency: 'CAD' }, { amount: 'description' }],
];

test('messy tickets without custom fields: facts are read and each one says where it came from', () => {
  for (const [summary, lines, comments, want, from] of TICKETS) {
    const request = read(summary, lines, comments);
    for (const [k, v] of Object.entries(want)) assert.deepEqual(request[k], v, `${summary}: ${k}`);
    for (const [fact, place] of Object.entries(from)) {
      assert.equal(request.factSources[fact].from, place, `${summary}: ${fact}`);
      const all = [summary, ...lines, ...comments].join('\n');
      assert.ok(all.includes(request.factSources[fact].quote.replace(/^…|…$/g, '').trim()), 'the quote is what was written');
    }
  }
});

test('what could be read two ways stays unknown, with a reason', () => {
  for (const [text, why] of [
    ['Option A is $4,000 and option B is $6,500', /more than one/], ['Somewhere around $5k I think', /estimated/], ['It will be $3,000-$4,000', /estimated/],
    ['Price: 3.400 EUR', /two different numbers/], ['We paid $500 last year and $900 now', /more than one/],
  ]) {
    const request = read('New tool', [text]);
    assert.equal(request.amount, null, text);
    assert.match(request.unclearFacts.amount, why, text);
    assert.equal(request.factSources?.amount, undefined, text);
  }
  assert.equal(amountIn('We have a budget of $20,000 for this'), null);
  assert.equal(amountIn('only $9 per user'), null);
  assert.equal(amountIn('PO 4500 for room 12, call 555-1234'), null, 'a number without a currency is not an amount');
  assert.equal(vendorIn('I got the quote from Sarah in Marketing'), null);
  assert.equal(vendorIn('Quote from Finance by Friday please'), null);
  assert.ok(vendorIn('Quote from Contoso. Another quote from Fabrikam.').unclear);
  for (const text of ['Is this an approved vendor?', 'They are not an approved vendor', 'only if it is a new supplier']) assert.ok(vendorStatusIn(text).unclear, text);
  assert.ok(categoryIn('laptops and a software licence').unclear);
  for (const text of ['This was not approved by Finance', 'Was this approved by Dana?', 'once approved by Finance we order']) assert.equal(approverIn(text), null, text);
});

test('a field or a labelled line always wins, even when it cannot be read', () => {
  const fields = mapIssue(issue(2, 'Laptops $900', ['Total is $950 from Contoso'], ['now $990'], { cf1: 700, cf2: 'Globex' }), { cf1: 'amount', cf2: 'vendorName' });
  assert.deepEqual([fields.amount, fields.vendor, fields.factSources.amount, fields.factSources.vendor], [700, 'Globex', { from: 'field' }, { from: 'field' }]);
  const line = read('Laptops $900', ['Amount: $700', 'the total is $950']);
  assert.deepEqual([line.amount, line.factSources.amount], [700, { from: 'line' }]);
  assert.equal(read('Laptops $900', ['Amount: tbc', 'the total is $950']).amount, null);
});

test('a comment never overrules the request: a changed amount makes it unknown', () => {
  const changed = read('Standing desks', ['Total cost is $2,000'], ['Updated quote: the price is $3,100 now']);
  assert.equal(changed.amount, null);
  assert.match(changed.unclearFacts.amount, /changed amount/);
  assert.equal(read('Standing desks', ['Total cost is $2,000'], ['I once spent $40 on a lamp']).amount, 2000);
});

test('a comment limited to a group is not read, and prose never becomes a decision', () => {
  const hidden = read('New tool', [], [{ visibility: { type: 'role', value: 'Administrators' }, body: doc('cost is $7,000') }]);
  assert.equal(hidden.amount, null);
  const said = read('New tool', ['VP approved this, approved by Dana Reyes'], ['Decision: Approved by finance']);
  assert.equal(said.previousOutcome, null);
});

const requests = TICKETS.map(([summary, lines, comments], i) => mapIssue(issue(i + 1, summary, lines, comments)))
  .concat(mapIssue(issue(9, 'Chairs', ['Amount: $300'])), mapIssue(issue(10, 'Lamps', [], [], { cf: 80 }), { cf: 'amount' }));

test('receipts count facts by source, verify, and never copy the words of an issue', () => {
  const ast = compilePolicy('Requests over $5,000 need VP approval.\nEverything else needs Finance approval.');
  const result = replay({ draft: ast, requests });
  const receipt = createReceipt({ ast, requests, result, timestamp: '2026-12-23T00:00:00.000Z', mode: 'JIRA_LIVE' });
  assert.deepEqual(receipt.factSources.counts.amount, { 'extracted from description': 4, 'extracted from comment': 1, 'extracted from summary': 1, 'labelled line in the description': 1, 'Jira field': 1 });
  assert.deepEqual(receipt.factSources.extracted.find((x) => x.requestId === '1' && x.fact === 'amount'), { requestId: '1', fact: 'amount', source: 'extracted from description' });
  assert.deepEqual(verifyReceipt(receipt, { ast, requests }), { valid: true, failures: [] });
  const moved = structuredClone(requests);
  moved[0].factSources.amount.from = 'field';
  assert.ok(verifyReceipt(receipt, { ast, requests: moved }).failures.includes('factSources does not match'));
  assert.ok(!JSON.stringify(receipt).includes('they confirmed'));

  const page = renderReceiptStorage({ wording: ast.source, result, requests, receipt });
  assert.ok(page.includes('Amount: extracted from description') && page.includes('Amount: Jira field'));
  assert.ok(!page.includes('they confirmed'));
  const print = buildReceipt({ result, receipt, title: 'T', requests, source: 'JIRA_LIVE' });
  assert.ok(print.rows.some((r) => r.label === 'Amount: extracted from comment' && r.value === '1 request'));
});

test('beside the request itself, the words that were read are shown', () => {
  const lines = sourceLines(requests[4]);
  assert.ok(lines.some((l) => l.startsWith('Amount extracted from description: “')));
  assert.ok(lines.some((l) => l.includes('Dana Reyes, said to have approved; not counted as a decision')));
  assert.deepEqual(sourceLines(requests.at(-1)), []);
  assert.deepEqual(sourceRows([{ id: 'x' }]), []);
  assert.equal(factSourcesOf([{ id: 'x' }]), null);
  assert.equal(sourcesOf(requests[4]).amount, 'extracted from description');
  assert.equal(sourcesOf(requests.at(-1)), null, 'a request read from fields alone is reported as before');
});
