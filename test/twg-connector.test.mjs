// The Teamwork Graph connector: what counts as written, what is tried again, and who may read an object.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { BACKOFF_MS, MAX_TRIES, decisionObjectId, OBJECT_TYPE, createTwgConnector, decisionObject, policyObject, ruleName, tally } from '../src/forge/twg-connector.js';
import { createStorage } from '../src/forge/storage.js';
import { fakeKvs } from './fake-kvs.mjs';
import { createLab, loadApp } from './gate-lab.mjs';

const RULE = { policyText: 'Purchases over $200 need Finance approval.', digest: 'abc123', pageId: '7', publishedAt: '2026-12-01T00:00:00.000Z', publishedBy: 'admin' };
const RECORD = { signature: 'f'.repeat(64), body: { issueKey: 'PUR-1', policyDigest: 'abc123', amount: 900, currency: 'USD', role: 'finance', roleName: 'Finance', approver: 'fin', issuedAt: '2026-12-01T00:00:00.000Z', expiresAt: '2026-12-31T00:00:00.000Z' } };
const REQUEST = { requester: { accountId: 'rep' } };

async function setup({ answer, connected = true, openToSite = null } = {}) {
  let clock = Date.parse('2026-12-01T09:00:00Z');
  const storage = createStorage({ kvs: fakeKvs() });
  const sent = [];
  const world = { answer: answer ?? ((objects) => ({ success: true, results: { accepted: objects.map((o) => ({ entityId: o.id })), rejected: [] } })), held: new Map() };
  const graph = {
    async setObjects(req) { sent.push(req); const out = await world.answer(req.objects); for (const a of out.results?.accepted ?? []) world.held.set(a.entityId, structuredClone(req.objects.find((o) => o.id === a.entityId))); return out; },
    async getObjectByExternalId({ externalId }) { if (world.read) return world.read(); return { success: true, object: world.held.get(externalId) ?? null }; },
    async getObjectIndexStatusByExternalId() { return { success: true, status: 'INDEXED' }; },
  };
  const connector = createTwgConnector({ graph, storage, siteUrl: async () => 'https://example.atlassian.net', openToSite, witnessMs: 20, now: () => clock, log: null });
  if (connected) await storage.saveConnection({ connectionId: 'c1', name: 'x' });
  const sign = () => connector.publishDecision({ record: RECORD, rule: RULE, request: REQUEST, clauseText: 'c' });
  return { storage, connector, sent, world, sign, pass: (ms) => { clock += ms; } };
}

test('an approval is written after the rule it was signed under, linked to its issue', async () => {
  const s = await setup();
  await s.sign();
  const [policy, decision] = s.sent[0].objects;
  assert.match(policy.id, /^policy-/);
  assert.equal(decision.parentKey.value.entityId, policy.id);
  assert.deepEqual(decision.associations.set, [{ associationType: 'issueIdOrKeys', values: ['PUR-1'] }]);
  assert.match(policy.url, /pageId=7$/);
  const status = await s.connector.status();
  assert.deepEqual([status.accepted, status.policies, status.decisions, status.attempts, status.refusals], [2, 1, 1, 2, 0]);
  assert.ok(status.readBack.every((o) => o.state === 'MATCHES' && o.index === 'INDEXED'));
});

test('a receipt is readable by the people in it only; a rule by its publisher, unless it is shared with the site', () => {
  const decision = decisionObject({ record: RECORD, rule: RULE, request: REQUEST, sequence: 1, issueUrl: 'u' });
  const readers = decision.permissions[0].accessControls[0].principals;
  assert.deepEqual(readers.map((p) => p.atlassianAccountId), ['fin', 'rep', 'admin']);
  assert.ok(readers.every((p) => p.type === 'USER'));
  const readersOf = (options) => policyObject({ rule: RULE, sequence: 1, pageUrl: 'u', ...options }).permissions[0].accessControls[0].principals;
  assert.deepEqual(readersOf({}), [{ type: 'USER', atlassianAccountId: 'admin' }]);
  assert.deepEqual(readersOf({ siteWide: true }), [{ type: 'ATLASSIAN_WORKSPACE' }]);
  // Nobody to name as reader: the wording stays out.
  assert.doesNotMatch(JSON.stringify(policyObject({ rule: { ...RULE, publishedBy: null }, sequence: 1, pageUrl: 'u' })), /Finance approval/);
  assert.doesNotMatch(JSON.stringify(policyObject({ rule: RULE, sequence: 1, pageUrl: 'u' })), /PUR-1|900/);
});

test('only objects the graph lists as accepted count', () => {
  assert.deepEqual(tally({ success: true, results: { accepted: [{ entityId: 'a' }], rejected: [{ key: { entityId: 'b' }, errors: [{ message: 'bad url' }] }] } }, ['a', 'b', 'c']), {
    accepted: ['a'], rejected: [{ id: 'b', error: 'bad url' }, { id: 'c', error: 'not listed as accepted' }], error: null,
  });
  assert.deepEqual(tally({ success: true, results: { accepted: [{ entityId: 'a' }], rejected: [{ key: { entityId: 'a' } }] } }, ['a']).accepted, []);
  assert.equal(tally(null, ['a']).accepted.length, 0);
  assert.match(tally({ success: false, error: 'nope' }, ['a']).error, /nope/);
});

test('a refused object is tried again with growing gaps, then set aside with its reason, and can be put back', async () => {
  const s = await setup({ answer: (objects) => ({ success: true, results: { accepted: [], rejected: objects.map((o) => ({ key: { entityId: o.id }, errors: [{ message: 'schema' }] })) } }) });
  await s.sign();
  for (let i = 0; i < BACKOFF_MS.length; i++) {
    const before = s.sent.length;
    s.pass(BACKOFF_MS[i] - 1000);
    await s.connector.sync();
    assert.equal(s.sent.length, before, 'not before its time');
    s.pass(1000);
    await s.connector.sync();
    assert.equal(s.sent.length, before + 1);
  }
  let status = await s.connector.status();
  assert.deepEqual([status.setAside, status.retrying, status.attempts, status.retries], [2, 0, 2 * MAX_TRIES, 2 * (MAX_TRIES - 1)]);
  assert.equal(status.problems[0].error, 'schema');
  s.world.answer = (objects) => ({ success: true, results: { accepted: objects.map((o) => ({ entityId: o.id })), rejected: [] } });
  assert.equal(await s.connector.requeue(), 2);
  status = await s.connector.status();
  assert.deepEqual([status.accepted, status.setAside], [2, 0]);
});

test('an administrator can write waiting objects without waiting for the next try', async () => {
  const s = await setup({ answer: () => ({ success: false, error: 'busy' }) });
  await s.sign();
  assert.equal((await s.connector.status()).retrying, 2);
  s.world.answer = (objects) => ({ success: true, results: { accepted: objects.map((o) => ({ entityId: o.id })), rejected: [] } });
  await s.connector.sync();
  assert.equal((await s.connector.status()).accepted, 0, 'the timer still holds');
  await s.connector.requeue();
  assert.deepEqual(await s.connector.status().then((x) => [x.accepted, x.retrying]), [2, 0]);
});

test('without a connection objects wait, and connecting sends them with the active rule', async () => {
  const s = await setup({ connected: false });
  await s.storage.saveActiveRule(RULE);
  await s.sign();
  assert.equal(s.sent.length, 0);
  assert.deepEqual(await s.connector.status().then((x) => [x.connected, x.pending]), [false, 2]);
  await s.connector.onConnectionChange({ action: 'CREATED', connectionId: 'c9', name: 'n' });
  assert.equal(s.sent[0].connectionId, 'c9');
  assert.equal((await s.connector.status()).accepted, 2);
  await s.connector.onConnectionChange({ action: 'DELETED' });
  assert.equal((await s.connector.status()).connected, false);
});

test('a copy that changed in the graph is seen, and a withdrawal is written', async () => {
  const lab = await createLab(await loadApp(fileURLToPath(new URL('../src', import.meta.url))), { connected: true });
  lab.issue('PUR-1', ['Amount: $900', 'Category: hardware']);
  const { receipts: [receipt] } = await lab.sign('PUR-1', 'fin');
  const id = `decision-${receipt.id}`;
  assert.equal((await lab.connector.readBack(id)).state, 'MATCHES');
  lab.graph.get(id)[OBJECT_TYPE].content.text += ' edited';
  assert.equal((await lab.connector.readBack(id)).state, 'DIFFERS');
  await lab.withdraw('PUR-1', 'fin', receipt.id);
  const after = await lab.connector.readBack(id);
  assert.deepEqual([after.state, after.withdrawn], ['MATCHES', true]);
});

test('two rules published on one day have different names, and a copy written under the old name still matches', async () => {
  assert.equal(ruleName('2026-12-23T09:36:59.265Z', '4003cdd9a2ff'), 'Spending rule of 2026-12-23 · 4003cdd9');
  assert.equal(ruleName('2026-12-23T09:36:59.265Z', 'sha256:4003cdd9a2ff'), 'Spending rule of 2026-12-23 · 4003cdd9');
  const s = await setup();
  await s.connector.publishPolicy(RULE);
  const [sent] = s.sent[0].objects;
  assert.equal(sent.displayName, 'Spending rule of 2026-12-01 · abc123');
  // As an earlier version left it: the same object, named by its day only, here and in the graph.
  const old = 'Spending rule of 2026-12-01';
  s.world.held.get(sent.id).displayName = old;
  const entry = await s.storage.getOutbox(sent.id);
  await s.storage.saveOutbox({ ...entry, object: { ...entry.object, displayName: old } });
  const [row] = (await s.connector.status()).readBack;
  assert.deepEqual([row.name, row.state], [old, 'MATCHES']);
  // Written again, it is the same object under the new name.
  await s.connector.publishPolicy(RULE);
  const status = await s.connector.status();
  assert.deepEqual([status.policies, status.readBack[0].name], [1, 'Spending rule of 2026-12-01 · abc123']);
});

test('a rule is open to the site only when its publisher shares it and its page is open, and that is asked at every write', async () => {
  let page = { open: true, why: null };
  const s = await setup({ openToSite: async () => { if (page instanceof Error) throw page; return page; } });
  const readers = () => s.sent.at(-1).objects[0].permissions[0].accessControls[0].principals.map((p) => p.type);
  assert.deepEqual(await s.connector.publishPolicy(RULE), { readers: 'PUBLISHER', why: 'NOT_CHOSEN' });
  assert.deepEqual(readers(), ['USER']);
  const shared = { ...RULE, audience: 'SITE' };
  assert.deepEqual(await s.connector.publishPolicy(shared), { readers: 'SITE', why: null });
  assert.deepEqual(readers(), ['ATLASSIAN_WORKSPACE']);
  page = { open: false, why: 'RESTRICTED' };
  assert.deepEqual(await s.connector.publishPolicy(shared), { readers: 'PUBLISHER', why: 'RESTRICTED' });
  assert.deepEqual(readers(), ['USER'], 'a restriction added later narrows it at the next write');
  page = new Error('down');
  assert.deepEqual(await s.connector.publishPolicy(shared), { readers: 'PUBLISHER', why: 'UNVERIFIED' });
});

test('a rule an earlier version opened to the whole site is written again for its publisher only', async () => {
  const s = await setup();
  await s.storage.saveActiveRule(RULE);
  await s.connector.publishPolicy(RULE);
  const id = s.sent[0].objects[0].id;
  const { audience, ...entry } = await s.storage.getOutbox(id);
  assert.equal(audience, 'PUBLISHER');
  await s.storage.saveOutbox({ ...entry, object: { ...entry.object, permissions: [{ accessControls: [{ principals: [{ type: 'ATLASSIAN_WORKSPACE' }] }] }] } });
  s.pass(1000);
  await s.connector.sync();
  const again = s.world.held.get(id);
  assert.deepEqual(again.permissions[0].accessControls[0].principals, [{ type: 'USER', atlassianAccountId: 'admin' }]);
  assert.ok(again.updateSequenceNumber > entry.object.updateSequenceNumber);
  const sent = s.sent.length;
  await s.connector.sync();
  assert.equal(s.sent.length, sent, 'once is enough');
});

test('the gate tells a copy that was never written from one that could not be read', async () => {
  const s = await setup({ connected: false });
  assert.equal(await s.connector.witness(RECORD), 'NOT_WRITTEN');
  await s.sign();
  assert.equal(await s.connector.witness(RECORD), 'NOT_WRITTEN', 'waiting for a connection');
  await s.connector.onConnectionChange({ action: 'CREATED', connectionId: 'c1', name: 'n' });
  assert.equal(await s.connector.witness(RECORD), 'MATCHES');
  for (const read of [() => ({ success: false, error: 'x' }), () => { throw new Error('x'); }, () => new Promise(() => {}), () => ({ success: true, object: null }), () => ({ success: true, object: {} })]) {
    s.world.read = read;
    assert.equal(await s.connector.witness(RECORD), 'READ_FAILED', String(read));
  }
  s.world.read = null;
  s.world.answer = () => ({ success: false, error: 'busy' });
  await s.connector.publishDecision({ record: RECORD, rule: RULE, request: REQUEST, clauseText: 'c', withdrawn: true });
  assert.equal(await s.connector.witness(RECORD), 'WITHDRAWN', 'known here before the graph has it');
});

test('a late answer about an older copy does not replace a withdrawal queued meanwhile', async () => {
  const s = await setup();
  const accept = s.world.answer;
  let nested = null;
  s.world.answer = (objects) => {
    s.world.answer = () => ({ success: false, error: 'busy' });
    s.pass(5);
    nested = s.connector.publishDecision({ record: RECORD, rule: RULE, request: REQUEST, clauseText: 'c', withdrawn: true });
    return nested.then(() => accept(objects));
  };
  await s.sign();
  await nested;
  assert.ok((await s.storage.getOutbox(decisionObjectId(RECORD))).object[OBJECT_TYPE].labels.includes('withdrawn'));
});
