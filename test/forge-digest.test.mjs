import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStorage } from '../src/forge/storage.js';
import { createJiraAdapter, mapIssue } from '../src/forge/jira-adapter.js';
import { createTwgClient } from '../src/forge/twg-client.js';
import { createDriftService } from '../src/forge/drift.js';
import { createDigestJob, visibleDigest } from '../src/forge/digest.js';
import { findUnlinkedGoals } from '../src/forge/unlinked.js';
import { historyFor } from '../src/forge/history.js';
import { fakeKvs } from './fake-kvs.mjs';

const res = (json, status = 200) => ({ ok: status < 400, status, json: async () => json });
const NOW = Date.parse('2026-12-22T00:00:00Z');
const RULE = 'Purchases over $5,000 need VP approval.\nEverything else goes to Finance.';
const issue = (n, lines, created = '2026-12-20T00:00:00Z') => ({
  id: String(n), key: `PUR-${n}`,
  fields: {
    summary: `R${n}`, reporter: { accountId: `rep${n}` }, created, status: { name: 'Finance Approved' },
    description: { type: 'doc', content: lines.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) }
  }
});

test('digest: stored once, narrowed to readable issues, no rule said plainly', async () => {
  const storage = createStorage({ kvs: fakeKvs() });
  assert.equal((await visibleDigest({ storage, readable: async () => new Set() })).published, false);
  await storage.saveActiveRule({ policyText: RULE, digest: 'd1', projectKey: 'PUR' });
  const jira = createJiraAdapter({
    requestJira: async (url) => (url.value === '/rest/api/3/search/jql'
      ? res({ issues: [issue(1, ['Amount: $9,000', 'Vendor: new']), issue(2, ['Amount: $100'])], isLast: true }) : res([]))
  });
  assert.equal((await createDigestJob({ storage, appJira: jira, now: () => NOW })()).requests, 2);
  const { digest } = await visibleDigest({ storage, readable: async () => new Set(['PUR-2']) });
  assert.equal(digest.summary.requests, 1);
  assert.equal(digest.summary.exceptions, 0);
  assert.equal(digest.summary.newUnverifiedVendors, 0);
  assert.ok(!JSON.stringify(digest).includes('PUR-1'));
});

test('unlinked goals: per viewer, silent when the read fails or is incomplete', async () => {
  const storage = createStorage({ kvs: fakeKvs() });
  const jira = { fetchRequests: async () => ({ requests: [{ id: '1', key: 'PUR-1' }, { id: '2', key: 'PUR-2' }] }) };
  let answer = { status: 'live', complete: true, rows: { 1: [{ key: 'G-1' }], 2: [{ key: 'G-2' }] } };
  const twg = { requestGoals: async () => answer };
  const run = (viewerId = 'a') => findUnlinkedGoals({ jira, twg, storage, viewerId });
  assert.equal((await run()).firstLook, true);
  answer = { status: 'partial', complete: false, rows: { 1: [] } };
  assert.deepEqual(await run(), { checked: false, reason: 'GOALS_INCOMPLETE', unlinked: [] });
  answer = { status: 'live', complete: true, rows: { 1: [], 2: [{ key: 'G-2' }] } };
  assert.deepEqual((await run('b')).unlinked, []);
  assert.deepEqual((await run()).unlinked, [{ issueKey: 'PUR-1', goalKeys: ['G-1'] }]);
});

test('history: only for cap rules; truncated or unreadable gives none', async () => {
  const cap = { clauses: [{ enabled: true, conditions: { cap: { scope: 'all' } } }] };
  const jira = (out) => ({ fetchRequests: async () => { if (!out) throw new Error('x'); return out; } });
  assert.deepEqual(await historyFor({ clauses: [] }, { id: '1' }, { jira: jira(null) }), {});
  assert.deepEqual(await historyFor(cap, { id: '1' }, { jira: jira(null) }), {});
  assert.deepEqual(await historyFor(cap, { id: '1' }, { jira: jira({ truncated: true, requests: [] }) }), {});
  assert.deepEqual(await historyFor(cap, { id: '1' }, { jira: jira({ requests: [{ id: '1' }, { id: '2' }] }) }), { history: [{ id: '2' }] });
});

test('vendor name comes from a line, a Vendor field, or plain words that say so', () => {
  assert.equal(mapIssue(issue(1, ['Vendor: Acme Ltd'])).vendor, 'Acme Ltd');
  assert.equal(mapIssue(issue(1, ['Vendor: new'])).vendorStatus, 'new');
  const prose = mapIssue(issue(1, ['Vendor: new', 'Bought from Acme']));
  assert.deepEqual([prose.vendor, prose.factSources.vendor], ['Acme', { from: 'description', quote: 'Bought from Acme' }]);
  const fielded = issue(1, []);
  fielded.fields.cf = 'Globex';
  assert.equal(mapIssue(fielded, { cf: 'vendorName' }).vendor, 'Globex');
});

test('roster reads every team, caches, and reports counts when time runs out', async () => {
  let time = 0;
  let calls = 0;
  const requestTeamworkGraph = async () => {
    calls++;
    time += 10;
    return res({ data: { atlassianTeamMembers: { edges: [{ node: { accountId: 'u' } }], pageInfo: {} } } });
  };
  const teams = Array.from({ length: 15 }, (_, i) => ({ id: `t${i}`, displayName: `T${i}` }));
  const twg = createTwgClient({ requestTeamworkGraph, kvs: fakeKvs(), now: () => time, concurrency: 1 });
  const first = await twg.teamRoster(teams, { viewerId: 'v', timeLimitMs: 100 });
  assert.equal(first.complete, false);
  assert.equal(first.teamsTotal, 15);
  assert.equal(first.teamsRead, 10);
  const second = await twg.teamRoster(teams, { viewerId: 'v', timeLimitMs: 100 });
  assert.equal(second.complete, true);
  assert.equal(calls, 15);
});

test('weekly check leaves recorded issues outside the purchase request search out of every count', async () => {
  const storage = createStorage({ kvs: fakeKvs() });
  await storage.saveActiveRule({ policyText: RULE, digest: 'd1' });
  for (const key of ['PUR-1', 'PUR-2']) await storage.saveDriftRecord(key, { comparison: 'MATCHES' });
  const drift = createDriftService({ storage, twg: {} });
  const week = await drift.getWeeklyDrift({ selected: async () => new Set(['PUR-1']) });
  assert.equal(week.total, 1);
  assert.equal(week.matches, 1);
  assert.deepEqual(week.issueKeys, ['PUR-1']);
});
