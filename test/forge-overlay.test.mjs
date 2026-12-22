// Sample links never reach live Jira answers unless asked for, and never anything published.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHandlers } from '../src/forge/handlers.js';
import { mapIssue } from '../src/forge/jira-adapter.js';
import { createDriftService } from '../src/forge/drift.js';
import { SAMPLE_OVERLAY_WARNING } from '../src/forge/notices.js';

const issue = (fields) => ({ id: '1', key: 'PUR-1', fields: { reporter: { accountId: 'a' }, ...fields } });
const lines = (...all) => ({ type: 'doc', content: all.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) });
const POLICY = 'Purchases up to $5,000 linked to a goal are auto-approved.\nEverything else goes to Finance.';

function setup() {
  const published = [];
  const handlers = createHandlers({
    jira: { fetchRequests: async () => ({ source: 'JIRA_LIVE', label: 'Live Jira: 1 purchase requests', fetched: 1, skipped: 0, truncated: false, requests: [mapIssue(issue({ summary: 'Laptop $900' }))] }) },
    twg: {
      resolveTeams: async () => ({ status: 'empty', byAccount: {}, errors: [] }),
      requestGoals: async () => ({ status: 'empty', complete: true, anyGoalFound: false, rows: {} }),
    },
    storage: { getOverrides: async () => ({}), saveReceipt: async () => {}, saveActiveRule: async () => {} },
    confluence: { publish: async (page) => { published.push(page); return { pageId: '7' }; } },
  });
  const call = (name, payload) => handlers[name]({ payload: { text: POLICY, ...payload }, context: { accountId: 'v' } });
  return { call, published };
}
const clean = (requests) => requests.every((r) => r.goalProvenance !== 'DEMO_GRAPH' && r.goalLinked === null);

test('without the flag a live run stays live-only, with an honest empty state', async () => {
  for (const payload of [{}, { useSampleGraph: 'true' }]) {
    const { data } = await setup().call('runRehearsal', payload);
    assert.ok(clean(data.requests));
    assert.equal(data.sampleOverlay, undefined);
    assert.equal(data.graphEdges.goals.status, 'empty');
    assert.equal(data.graphEdges.goals.sample, false);
  }
});

test('an explicit toggle labels the result', async () => {
  const { data } = await setup().call('runRehearsal', { useSampleGraph: true });
  assert.equal(data.sampleOverlay.warning, SAMPLE_OVERLAY_WARNING);
  assert.equal(data.label, 'Live Jira: 1 purchase requests (Sample goal links)');
  assert.equal(data.requests[0].goalProvenance, 'DEMO_GRAPH');
  assert.equal(data.graphEdges.goals.sample, true);
});

test('publishing ignores the flag on live issues', async () => {
  const { call, published } = setup();
  const refused = await call('publishToConfluence', { useSampleGraph: true, spaceId: '1' });
  assert.equal(refused.error.code, 'PUBLISH_REFUSED');
  assert.equal(published.length, 0);
  const out = await call('publishToConfluence', { useSampleGraph: true, spaceId: '1', undecidedDecisions: { 1: 'NEEDS_FINANCE' } });
  assert.equal(out.ok, true);
  assert.doesNotMatch(published[0].section, /sample goal|DEMO_GRAPH/i);
});

test('the issue check, gate, drift and Rovo code never import sample links', () => {
  for (const file of ['drift', 'validator', 'rovo-actions']) {
    const source = readFileSync(new URL(`../src/forge/${file}.js`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /sample-graph|applySampleGoalLinks|useSampleGraph/, file);
  }
});

test('GBP, hours, weeks and cadence are read only when stated', () => {
  const read = (fields) => mapIssue(issue(fields));
  assert.deepEqual([read({ summary: 'Tool £1,200' }).amount, read({ summary: 'Tool £1,200' }).currency], [1200, 'GBP']);
  assert.equal(read({ summary: 'Consulting, 12 hours' }).hours, 12);
  assert.equal(read({ summary: 'x', description: lines('Hours: 7.5') }).hours, 7.5);
  assert.equal(read({ summary: '2-week contractor' }).days, 14);
  assert.equal(read({ summary: 'x', description: lines('Weeks: 3') }).days, 21);
  assert.equal(read({ summary: 'x', description: lines('Weeks: 1', 'Days: 3') }).days, undefined);
  assert.equal(read({ summary: 'Seats $50/month' }).cadence, 'month');
  assert.equal(read({ summary: 'Licence $600 a year' }).cadence, 'year');
  assert.equal(read({ summary: 'One-off repair $80' }).cadence, 'one-time');
  const line = read({ summary: 'x', description: lines('Amount: £40 per month') });
  assert.deepEqual([line.amount, line.currency, line.cadence], [40, 'GBP', 'month']);
  for (const summary of ['Monthly report tool $500', 'Annual conference $900', 'Laptop $900']) {
    const got = read({ summary });
    assert.deepEqual([got.cadence, got.hours, got.days], [undefined, undefined, undefined], summary);
  }
});

test('the weekly list shows only issues the person asking can open', async () => {
  const record = (issueKey) => ({ issueKey, summary: `Secret ${issueKey}`, amount: 100, currency: 'USD', comparison: 'DIFFERS', recordedAt: new Date().toISOString() });
  const storage = {
    getActiveRule: async () => ({ policyText: POLICY, digest: 'd', pageId: '7', publishedAt: null }),
    listDriftRecords: async () => [record('PUR-1'), record('PUR-9')],
  };
  const jira = { fetchRequests: async () => ({ requests: [{ key: 'PUR-1' }] }) };
  const drift = createDriftService({ storage, appJira: jira, userJira: jira, twg: {} });
  const handlers = createHandlers({ jira, storage, drift, twg: {}, confluence: {} });
  const { data } = await handlers.getWeeklyDrift({ payload: {}, context: { accountId: 'v' } });
  assert.deepEqual(data.issueKeys, ['PUR-1']);
  assert.equal(data.dollarsAtRisk, 100);
  assert.equal(data.hidden, 1);
  assert.doesNotMatch(JSON.stringify(data), /PUR-9/);
});
