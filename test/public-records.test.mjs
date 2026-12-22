// 581 real public purchase orders, replayed and compared with a calculation that does not use the engine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dataset, run, toRequest } from '../scripts/replay-public-records.mjs';
import { digest, jiraIssue, toRecords } from '../scripts/import-public-records.mjs';
import { mapIssue } from '../src/forge/jira-adapter.js';

test('the dataset is sourced, licensed, labelled and unchanged', () => {
  assert.equal(dataset.records.length, 581);
  assert.equal(new Set(dataset.records.map((r) => r.order)).size, 581);
  assert.equal(dataset.rows, 600);
  assert.equal(dataset.licence, 'CC BY 4.0');
  assert.match(dataset.source, /^https:\/\/maps2\.dcgis\.dc\.gov\//);
  assert.equal(dataset.label, 'Public records, not a customer');
  assert.equal(digest(dataset.records), 'd7b9941d1164678000de3ed0e6a3acf767b831a82ef6438dda37b465332c38eb');
  assert.equal(dataset.recordsSha256, digest(dataset.records));
  // No column that can name a private person.
  assert.deepEqual([...new Set(dataset.records.flatMap(Object.keys))].sort(), ['agency', 'amount', 'commodity', 'order', 'ordered', 'status']);
});

test('an order listed under two agencies becomes one record with the agency unknown', () => {
  const row = (AGENCY_NAME) => ({ attributes: { PONUMBER: 'PO1', AGENCY_NAME, STATUS: 'Ordered', COMMODITYNAME: '123:PAPER', ORDEREDDATE: 1741025225000, POTOTAL: 10 } });
  assert.deepEqual(toRecords([row('A'), row('B')]), [
    { order: 'PO1', amount: 10, agency: null, commodity: 'PAPER', ordered: '2025-03-03', status: 'Ordered' },
  ]);
});

test('every engine answer equals the separate calculation', () => {
  const r = run();
  assert.equal(r.today.agree, 581);
  assert.equal(r.draft.agree, 581);
  assert.equal(r.team.agree, 581);
  assert.equal(r.draft.changed, r.draft.expectedChanged);
  assert.equal(Math.round(r.draft.amount * 100), r.draft.expectedCents);
  assert.equal(r.draft.undecided, 0);
  assert.ok(r.team.undecidedWithoutTeams > r.team.undecided);
});

test('the prepared Jira issues read back as the same amounts', () => {
  for (const [i, record] of dataset.records.entries()) {
    const { fields } = jiraIssue('PUB')(record);
    const mapped = mapIssue({ id: String(i), key: `PUB-${i + 1}`, fields: { ...fields, reporter: { accountId: 'a' } } });
    // The source writes one amount with floating point noise, so cents are compared.
    assert.equal(Math.round(mapped.amount * 100), Math.round(toRequest(record).amount * 100), record.order);
    assert.equal(mapped.currency, 'USD');
  }
});
