import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStorage } from '../src/forge/storage.js';
import { fakeKvs } from './fake-kvs.mjs';

test('receipts come back newest first by key prefix', async () => {
  let time = 1000;
  const storage = createStorage({ kvs: fakeKvs(), now: () => time });
  await storage.saveReceipt({ receiptHash: 'old' });
  time = 2000;
  await storage.saveReceipt({ receiptHash: 'new' });
  await storage.saveRehearsal({ title: 't', policyText: 'p', by: 'u' });
  assert.deepEqual((await storage.listReceipts()).map((r) => r.receiptHash), ['new', 'old']);
});

test('overrides record who and when, and an empty list clears them', async () => {
  const storage = createStorage({ kvs: fakeKvs(), now: () => 0 });
  const saved = await storage.saveOverride({ accountId: 'a:1', teams: [' HR ', 'HR'], by: 'viewer' });
  assert.deepEqual(saved, { accountId: 'a:1', teams: ['HR'], by: 'viewer', at: '1970-01-01T00:00:00.000Z' });
  assert.deepEqual(Object.keys(await storage.getOverrides(['a:1', 'b'])), ['a:1']);
  await storage.saveOverride({ accountId: 'a:1', teams: [], by: 'viewer' });
  assert.deepEqual(await storage.getOverrides(['a:1']), {});
});

test('inputs are validated and length limited', async () => {
  const storage = createStorage({ kvs: fakeKvs() });
  await assert.rejects(storage.saveOverride({ accountId: 'a b/..', teams: [], by: 'v' }), { code: 'BAD_INPUT' });
  await assert.rejects(storage.saveOverride({ accountId: 'a', teams: ['x'.repeat(101)], by: 'v' }), { code: 'BAD_INPUT' });
  await assert.rejects(storage.saveRehearsal({ title: 'x'.repeat(201), policyText: 'p', by: 'v' }), { code: 'BAD_INPUT' });
});

test('values over 240 KiB are refused before writing', async () => {
  const kvs = fakeKvs();
  await assert.rejects(createStorage({ kvs }).saveReceipt({ receiptHash: 'h', blob: 'x'.repeat(250 * 1024) }), { code: 'TOO_LARGE' });
  assert.equal(kvs.map.size, 0);
});

test('without a KVS client the error says storage is unavailable', async () => {
  await assert.rejects(createStorage({ kvs: null }).listReceipts(), { code: 'STORAGE_UNAVAILABLE' });
});
