// What the browser may ask for around approvals, the gate and model readings, and what it can not reach.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createHandlers } from '../src/forge/handlers.js';
import { sentenceKey } from '../src/engine/assisted-reading.js';
import { createLab, loadApp } from './gate-lab.mjs';

const app = await loadApp(fileURLToPath(new URL('../src', import.meta.url)));
async function site({ admin = false, readWithModel = null } = {}) {
  const lab = await createLab(app, { connected: true });
  lab.issue('PUR-1', ['Amount: $900', 'Category: hardware']);
  const twg = { resolveTeams: async () => ({ byAccount: {}, teamAris: [{ id: 'team-finance', displayName: 'Finance' }, { id: 'team-vp', displayName: 'VP' }] }) };
  const jira = { canEditTeams: async () => admin, fetchRequests: async ({ issueKeys } = {}) => ({ requests: (issueKeys ?? []).map((key) => ({ key })) }) };
  const handlers = createHandlers({ storage: lab.storage, twg, jira, confluence: {}, approvals: lab.approvals, connector: lab.connector, readWithModel });
  const call = (name, payload = {}, accountId = 'fin') => handlers[name]({ payload, context: { accountId, extension: { issue: { key: 'PUR-1' } } } });
  return { lab, call };
}

test('signing needs an explicit yes and what was on screen', async () => {
  const { call, lab } = await site();
  const { data } = await call('getApprovalState', { issueKey: 'PUR-1' });
  assert.equal(data.canSign, true);
  assert.equal((await call('approveRequest', { issueKey: 'PUR-1', seen: data.seen })).error.code, 'CONFIRM_REQUIRED');
  assert.equal((await call('approveRequest', { issueKey: 'PUR-1', confirm: true })).error.code, 'CONFLICT');
  assert.equal((await lab.storage.getApprovals('PUR-1')).length, 0);
  const done = await call('approveRequest', { issueKey: 'PUR-1', confirm: true, seen: data.seen });
  assert.equal(done.ok, true, JSON.stringify(done.error));
  assert.deepEqual([done.data.receipts[0].valid, done.data.receipts[0].mine, done.data.needs.missing.length], [true, true, 0]);
  assert.doesNotMatch(JSON.stringify(done), new RegExp((await lab.storage.getSigningKey())), 'the key never leaves the server');
  assert.equal((await call('withdrawApproval', { issueKey: 'PUR-1', id: done.data.receipts[0].id }, 'vic')).error.code, 'FORBIDDEN');
  assert.equal((await call('withdrawApproval', { issueKey: 'PUR-1', id: done.data.receipts[0].id })).data.receipts.length, 0);
});

test('only an administrator chooses approvers, retries objects or sees the gate log', async () => {
  const plain = await site();
  await plain.lab.move('PUR-1');
  const gate = (await plain.call('getWorkflowGate')).data;
  assert.deepEqual([gate.failClosed, gate.canManage, 'decisions' in gate, 'teams' in gate], [true, false, false, false]);
  assert.equal((await plain.call('saveApprovers', { teams: { finance: 'team-vp' } })).error.code, 'FORBIDDEN');
  assert.equal((await plain.call('retryGraphObjects')).error.code, 'FORBIDDEN');
  assert.equal('readBack' in (await plain.call('getGraphConnector')).data, false);

  const { call, lab } = await site({ admin: true });
  assert.equal((await call('saveApprovers', { teams: { finance: 'team-unknown' } })).error.code, 'BAD_INPUT');
  const saved = await call('saveApprovers', { teams: { finance: 'team-vp', other: 'team-vp' } });
  assert.deepEqual(saved.data.roles.map((r) => [r.key, r.teamId]), [['vp', null], ['finance', 'team-vp']]);
  assert.deepEqual(Object.keys(await lab.storage.getApprovers()), ['finance']);
});

test('the browser names a sentence; the reading used is the one the server stored', async () => {
  const sentence = 'Staff shall seek at least three written quotes before committing to anything above $10,000.';
  const proposal = { states_rule: true, actions: [{ type: 'quotes', quote: 'at least three written quotes', who: null, count: 3 }], amount: { min: 10000, min_inclusive: false, max: null, max_inclusive: false }, exception: null };
  let asked = 0;
  const { call, lab } = await site({ readWithModel: async (list) => { asked += 1; return list.map((s) => ({ sentence: s, proposals: [proposal, proposal] })); } });
  const first = await call('readSentences', { sentences: [sentence] });
  assert.equal(first.data.readings[0].state, 'PROPOSED');
  await call('readSentences', { sentences: [sentence] });
  assert.equal(asked, 1, 'an answer is asked for once');
  assert.deepEqual(await lab.storage.getProposals([sentenceKey(sentence)]), { [sentenceKey(sentence)]: { answers: [proposal, proposal], proposal } });
  assert.equal((await call('readSentences', { sentences: [] })).error.code, 'BAD_INPUT');
  const split = await site({ readWithModel: async (list) => list.map((s) => ({ sentence: s, proposals: [proposal, { ...proposal, states_rule: false }, { ...proposal, actions: [{ type: 'contract', quote: 'written quotes', who: null, count: null }] }] })) });
  const vague = 'Staff shall look into several written quotes and agreements before committing.';
  assert.equal((await split.call('readSentences', { sentences: [vague] })).data.readings[0].state, 'UNSURE');
  const none = await site({ readWithModel: async (list) => list.map((s) => ({ sentence: s, reason: 'used up' })) });
  assert.deepEqual((await none.call('readSentences', { sentences: ['x must y'] })).data.readings[0].state, 'NO_ANSWER');
});
