import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHandlers } from '../src/forge/handlers.js';
import { createTwgClient } from '../src/forge/twg-client.js';
import { createJiraAdapter } from '../src/forge/jira-adapter.js';
import { createConfluenceAdapter } from '../src/forge/confluence-adapter.js';
import { createStorage } from '../src/forge/storage.js';
import { fakeKvs } from './fake-kvs.mjs';
import { verifyReceipt } from '../src/engine/receipt.js';

const POLICY = 'Marketing requests up to $1,000 are auto-approved.\nEverything else goes to Finance.';
const res = (json, status = 200) => ({ ok: status < 400, status, json: async () => json });

function setup({ issues, searchStatus = 200, teams = { rep: ['Marketing'], boss: ['Finance'] } } = {}) {
  const asked = [];
  const writes = [];
  const kvs = fakeKvs();
  const jiraIssues = issues ?? [{
    id: '1', key: 'PUR-1',
    fields: {
      summary: 's', reporter: { accountId: 'rep', displayName: 'Rep' }, created: '2026-10-01T00:00:00Z', status: { name: 'Finance Approved' },
      description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Amount: $500' }] }] }
    },
    changelog: { histories: [{ created: '2026-10-02T00:00:00Z', author: { accountId: 'boss' }, items: [{ field: 'status', toString: 'Finance Approved' }] }] }
  }];
  const handlers = createHandlers({
    twg: createTwgClient({
      kvs,
      requestTeamworkGraph: async (_q, v) => {
        const id = v.userId.split('/')[1];
        asked.push(id);
        return res({ data: { atlassianUserInTeams: { edges: (teams[id] || []).map((displayName) => ({ node: { displayName } })), pageInfo: {} } } });
      }
    }),
    jira: createJiraAdapter({
      requestJira: async (url) => (url.value === '/rest/api/3/search/jql'
        ? res({ issues: jiraIssues, isLast: true }, searchStatus)
        : url.value.startsWith('/rest/api/3/mypermissions') ? res({ permissions: { ADMINISTER: { havePermission: true } } }) : res([]))
    }),
    confluence: createConfluenceAdapter({
      requestConfluence: async (url, init) => {
        writes.push(init.body);
        return res({ id: '77', version: { number: 1 }, _links: { base: 'https://s/wiki', webui: '/p/77' } });
      }
    }),
    storage: createStorage({ kvs }),
    now: () => Date.parse('2026-12-22T00:00:00Z')
  });
  const call = (name, payload, context = { accountId: 'viewer' }) => handlers[name]({ payload, context });
  return { call, asked, writes, kvs };
}

test('jira mode runs end to end and looks up requesters and approvers', async () => {
  const s = setup();
  const out = await s.call('runRehearsal', { text: POLICY });
  assert.equal(out.ok, true);
  assert.deepEqual(s.asked.sort(), ['boss', 'rep']);
  assert.equal(out.data.source, 'JIRA_LIVE');
  assert.equal(out.data.requests[0].teamProvenance, 'TEAMWORK_GRAPH_LIVE');
  assert.equal(out.data.result.traces[0].rehearsedOutcome, 'AUTO_APPROVED');
  assert.equal(out.data.result.traces[0].flipDirection, 'LOOSENED');
});

test('ledger mode uses ledger teams and never calls the graph', async () => {
  const s = setup();
  const out = await s.call('runRehearsal', { text: POLICY, mode: 'ledger' });
  assert.equal(out.data.requests.length, 48);
  assert.ok(out.data.requests.some((r) => r.teamProvenance === 'DEMO_LEDGER'));
  assert.equal(out.data.label, 'Sample data: 48 invented requests');
  assert.equal(s.asked.length, 0);
});

test('simulateEmptyGraph blanks ledger teams but keeps overrides', async () => {
  const s = setup();
  await s.call('saveTeamOverride', { accountId: 'demo-mk-amara', teams: ['Marketing'] });
  const out = await s.call('runRehearsal', { text: POLICY, mode: 'ledger', simulateEmptyGraph: true });
  const provenance = new Set(out.data.requests.map((r) => r.teamProvenance));
  assert.deepEqual([...provenance].sort(), ['MANUAL_OVERRIDE', 'UNKNOWN']);
  assert.ok(out.data.result.summary.undecided > 0);
});

test('simulateEmptyGraph in jira mode leaves teams unknown', async () => {
  const s = setup();
  const out = await s.call('runRehearsal', { text: POLICY, simulateEmptyGraph: true });
  assert.equal(out.data.requests[0].teams, null);
  assert.equal(out.data.result.traces[0].rehearsedOutcome, 'UNDECIDED');
  assert.equal(s.asked.length, 0);
});

test('a failed Jira search is an error, not sample data', async () => {
  const out = await setup({ searchStatus: 500 }).call('runRehearsal', { text: POLICY });
  assert.equal(out.ok, false);
  assert.equal(out.error.code, 'JIRA_SEARCH_FAILED');
  assert.equal(out.data, undefined);
});

test('the account id comes from the context, never the payload', async () => {
  const s = setup();
  const saved = await s.call('saveTeamOverride', { accountId: 'rep', teams: ['HR'], by: 'attacker' });
  assert.equal(saved.data.override.by, 'viewer');
  const context = await s.call('getWorkspaceContext', { accountId: 'attacker' });
  assert.equal(context.data.accountId, 'viewer');
  const anonymous = await s.call('getWorkspaceContext', { accountId: 'attacker' }, {});
  assert.equal(anonymous.error.code, 'UNAUTHENTICATED');
});

test('publishing recomputes on the server and ignores forged results', async () => {
  const s = setup();
  const out = await s.call('publishToConfluence', {
    text: POLICY, spaceId: '9', result: { summary: { flipped: 999 } }, requests: [{ id: 'forged' }], receipt: { contentHash: 'forged' }
  });
  assert.equal(out.ok, true);
  assert.equal(out.data.receipt.summaryCounts.flipped, 1);
  assert.equal(out.data.page.url, 'https://s/wiki/p/77');
  assert.ok(!s.writes[0].includes('forged'));
  const history = await s.call('getReceiptHistory', {});
  assert.equal(history.data.receipts[0].receiptHash, out.data.receipt.receiptHash);
  assert.equal(history.data.receipts[0].by, 'viewer');
});

test('the published receipt verifies against a fresh run', async () => {
  const s = setup();
  const run = await s.call('runRehearsal', { text: POLICY, mode: 'ledger' });
  const undecidedDecisions = Object.fromEntries(run.data.result.traces
    .filter((t) => t.rehearsedOutcome === 'UNDECIDED').map((t) => [t.requestId, 'NEEDS_FINANCE']));
  const published = await s.call('publishToConfluence', { text: POLICY, spaceId: '9', mode: 'ledger', undecidedDecisions });
  assert.equal(published.ok, true, JSON.stringify(published.error));
  const peopleTeams = Object.fromEntries(run.data.requests.map((r) => [r.requester.accountId, r.teams]));
  const check = verifyReceipt(published.data.receipt, { ast: run.data.ast, requests: run.data.requests, peopleTeams });
  assert.deepEqual(check.failures, []);
});

test('publishing is refused while a sentence is unparsed', async () => {
  const s = setup();
  const out = await s.call('publishToConfluence', { text: `Purple elephants sing loudly.\n${POLICY}`, spaceId: '9' });
  assert.equal(out.error.code, 'PUBLISH_REFUSED');
  assert.equal(s.writes.length, 0);
});

test('publishing is refused until every undecided request has an owner decision', async () => {
  const s = setup({ teams: {} });
  for (const undecidedDecisions of [undefined, { 1: 'UNDECIDED' }, { other: 'REFUSED' }]) {
    const out = await s.call('publishToConfluence', { text: POLICY, spaceId: '9', undecidedDecisions });
    assert.equal(out.error.code, 'PUBLISH_REFUSED');
  }
  assert.equal(s.writes.length, 0);
  const ok = await s.call('publishToConfluence', { text: POLICY, spaceId: '9', undecidedDecisions: { 1: 'NEEDS_FINANCE' } });
  assert.equal(ok.ok, true);
  assert.ok(s.writes[0].includes('NEEDS_FINANCE'));
});

test('publishing needs a destination and runs no lookup without one', async () => {
  const s = setup();
  assert.equal((await s.call('publishToConfluence', { text: POLICY })).error.code, 'BAD_INPUT');
  assert.equal(s.asked.length, 0);
});

test('bad input and unexpected errors do not leak details', async () => {
  const s = setup();
  assert.equal((await s.call('runRehearsal', { text: 'x'.repeat(20001) })).error.code, 'BAD_INPUT');
  assert.equal((await s.call('runRehearsal', { text: POLICY, mode: 'other' })).error.code, 'BAD_INPUT');
  const broken = createHandlers({ jira: { listProjects: async () => { throw new Error('Bearer secret-token at /srv/x.js:1'); } } });
  const out = await broken.listProjects({ payload: {}, context: { accountId: 'v' } });
  assert.deepEqual(out, { ok: false, error: { code: 'INTERNAL', message: 'Something went wrong. Try again.' } });
});

test('a consent error is passed to Forge', async () => {
  const handlers = createHandlers({
    jira: { listProjects: async () => { throw Object.assign(new Error('NEEDS_AUTHENTICATION_ERR'), { name: 'NeedsAuthenticationError' }); } }
  });
  await assert.rejects(handlers.listProjects({ context: { accountId: 'v' } }), { name: 'NeedsAuthenticationError' });
});

test('compilePolicy returns an AST', async () => {
  const out = await setup().call('compilePolicy', { text: POLICY, knownTeams: ['Marketing'] });
  assert.equal(out.data.ast.clauses.length, 2);
});
