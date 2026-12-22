import test from 'node:test';
import assert from 'node:assert/strict';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { replay } from '../src/engine/replay-engine.js';
import { createReceipt, verifyReceipt } from '../src/engine/receipt.js';
import { Q4_FINANCE_LEDGER as requests, SAMPLE_POLICIES } from '../src/data/q4-finance-ledger.js';
import { COLUMNS, buildReceipt, digestGroups, netChange, teethPolygon, toJson, toText } from '../web/src/printer/receiptModel.js';

const policy = SAMPLE_POLICIES[0];
const ast = compilePolicy(policy.text);
const result = replay({ draft: ast, requests, announcementTeam: policy.announcementTeam });
const receipt = createReceipt({ ast, requests, result, timestamp: '2026-12-22T09:30:00.000Z', mode: 'demo' });
const input = { result, receipt, requests, title: policy.title, source: 'DEMO_LEDGER', timeZone: 'UTC' };

test('net change on the default sample: less approved, and zero', () => {
  assert.deepEqual(netChange(result.summary), { net: -6761.02, amount: '$6,761.02', words: 'less approved' });
  assert.deepEqual(netChange({ byDirection: {} }), { net: 0, amount: '$0', words: 'change in amount approved' });
  const flipped = { byDirection: { LOOSENED: { amount: 10 }, TIGHTENED: { amount: 4 }, NEWLY_BLOCKED: { amount: 1 } } };
  assert.equal(netChange(flipped).words, 'more approved');
});

test('text is within 42 columns and states the facts', () => {
  const model = buildReceipt(input);
  const text = toText(model);
  assert.ok(text.split('\n').every((line) => line.length <= COLUMNS));
  assert.match(text, /Answers changed +21 of 48/);
  assert.match(text, /13 people outside the announcement team/);
  assert.match(text, /3 could not be checked/);
  assert.match(text, /Sample data: 48 invented requests/);
  assert.match(text, /Tamper-evident SHA-256 digest/);
  assert.match(text, /UTC/);
  assert.equal(model.digest, receipt.contentHash);
  assert.ok(text.replace(/\s/g, '').includes(receipt.contentHash));
  assert.equal(model.score.length, 48);
});

test('json holds a receipt that verifies', () => {
  const parsed = JSON.parse(toJson(buildReceipt(input)));
  assert.deepEqual(verifyReceipt(parsed.receipt, { ast, requests, announcementTeam: policy.announcementTeam }).failures, []);
});

test('owner decisions change the print signature, time does not', () => {
  const undecided = result.traces.find((trace) => trace.rehearsedOutcome === 'UNDECIDED').requestId;
  const decided = buildReceipt({ ...input, ownerDecisions: { [undecided]: 'NEEDS_VP' } });
  assert.match(toText(decided), /Owner decided 1 of 3 undecided/);
  assert.notEqual(decided.signature, buildReceipt(input).signature);
  const later = buildReceipt({ ...input, receipt: { ...receipt, timestamp: '2027-01-01T00:00:00Z' } });
  assert.equal(later.signature, buildReceipt(input).signature);
});

test('long titles and long sources wrap', () => {
  const text = toText(buildReceipt({
    ...input, source: 'JIRA_LIVE', title: 'x'.repeat(130),
    sourceLabel: `300 requests from project = FIN AND labels in (${'purchase,'.repeat(30)})`,
  }));
  assert.ok(text.split('\n').every((line) => line.length <= COLUMNS));
});

test('teeth follow the actual size', () => {
  const clip = teethPolygon(300, 500);
  assert.match(clip, /^polygon\(0px 5px, 5px 0px/);
  assert.ok(clip.includes('300px 500px') || clip.includes('300px 495px'));
});

test('digest groups mark only the characters that changed', () => {
  const now = receipt.contentHash;
  assert.equal(digestGroups(now).length, 8);
  assert.equal(digestGroups(now).flat().map((c) => c.char).join(''), now);
  assert.ok(digestGroups(now, now).flat().every((c) => !c.changed));
  const earlier = `${now[0] === '0' ? '1' : '0'}${now.slice(1)}`;
  assert.deepEqual(digestGroups(now, earlier).flat().flatMap((c, i) => (c.changed ? [i] : [])), [0]);
});
