import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHandlers } from '../src/forge/handlers.js';
import { createJiraAdapter, mapIssue } from '../src/forge/jira-adapter.js';
import { createConfluenceAdapter, renderReceiptStorage } from '../src/forge/confluence-adapter.js';
import { createStorage } from '../src/forge/storage.js';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { replay } from '../src/engine/replay-engine.js';
import { SAMPLE_POLICIES } from '../src/data/q4-finance-ledger.js';
import { fakeKvs } from './fake-kvs.mjs';

const res = (json, status = 200) => ({ ok: status < 400, status, json: async () => json });
const user = (accountId, extra = {}) => ({ accountId, active: true, accountType: 'atlassian', ...extra });

function setup({
  users = [user('u2'), user('bot', { accountType: 'app' }), user('gone', { active: false })],
  failAt = [], assign = 204, required = [], admin = false, projectAdmin = false, permissionStatus = 200
} = {}) {
  const issues = new Map();
  const calls = [];
  const requestJira = async (url, init) => {
    const path = url.value;
    const body = init?.body ? JSON.parse(init.body) : null;
    calls.push({ path, body });
    if (path.startsWith('/rest/api/3/mypermissions')) {
      const name = path.includes('ADMINISTER_PROJECTS') ? 'ADMINISTER_PROJECTS' : 'ADMINISTER';
      return res({ permissions: { [name]: { havePermission: name === 'ADMINISTER' ? admin : projectAdmin } } }, permissionStatus);
    }
    if (path.startsWith('/rest/api/3/project/search')) return res({ values: [{ id: 1, key: 'OPS', name: 'Ops' }] });
    if (path.startsWith('/rest/api/3/project/')) return res({ id: '1', key: 'OPS' });
    if (path.includes('/createmeta/') && /issuetypes\/\d/.test(path)) {
      return res({ fields: [{ fieldId: 'summary', required: true }, { fieldId: 'description' }, { fieldId: 'labels' }, ...required] });
    }
    if (path.includes('/createmeta/')) return res({ issueTypes: [{ id: '9', name: 'Sub-task', subtask: true }, { id: '3', name: 'Task' }] });
    if (path.startsWith('/rest/api/3/user/assignable')) return res(users);
    if (path.startsWith('/rest/api/3/user/bulk')) return res({ values: [{ accountId: 'viewer', displayName: 'Vee' }] });
    // The search index never catches up in this fake.
    if (path === '/rest/api/3/search/jql') return res({ issues: [], isLast: true });
    if (path === '/rest/api/3/issue/bulk') {
      const made = [];
      body.issueUpdates.forEach((u, i) => {
        if (failAt.includes(i)) return;
        const key = `OPS-${i + 1}`;
        issues.set(key, { id: String(i + 1), key, fields: { ...u.fields, reporter: null } });
        made.push({ key });
      });
      return res({ issues: made, errors: failAt.map((failedElementNumber) => ({ failedElementNumber })) }, made.length ? 201 : 400);
    }
    if (path.endsWith('/assignee')) return res({}, assign);
    if (path.startsWith('/rest/api/3/issue/')) {
      const found = issues.get(path.split('/')[5].split('?')[0]);
      return found ? res(found) : res({}, 404);
    }
    return res([]);
  };
  const handlers = createHandlers({
    jira: createJiraAdapter({ requestJira }),
    confluence: createConfluenceAdapter({ requestConfluence: async () => res({ results: [{ id: 5, key: 'S', name: 'Space' }] }) }),
    storage: createStorage({ kvs: fakeKvs() }),
    twg: { resolveTeams: async (ids) => ({ byAccount: Object.fromEntries(ids.map((id) => [id, { teams: null }])), status: 'empty', errors: [] }) }
  });
  const call = (name, payload, extra = {}) => handlers[name]({ payload, context: { accountId: 'viewer', ...extra } });
  const seed = (payload = { projectKey: 'OPS', confirm: true }) => call('seedSampleJiraRequests', payload);
  return { call, seed, calls, creates: () => calls.filter((c) => c.path === '/rest/api/3/issue/bulk') };
}

test('nothing is created without a project and confirmation', async () => {
  const s = setup();
  assert.equal((await s.seed({ projectKey: 'OPS' })).error.code, 'CONFIRM_REQUIRED');
  assert.equal((await s.seed({ projectKey: 'OPS', confirm: 'true' })).error.code, 'CONFIRM_REQUIRED');
  for (const projectKey of [undefined, 'a/b', '../x']) {
    assert.equal((await s.seed({ projectKey, confirm: true })).error.code, 'BAD_INPUT');
  }
  assert.equal(s.calls.length, 0);
});

test('twelve labelled issues are created, run by key, and not repeated', async () => {
  const s = setup();
  const out = (await s.seed()).data;
  assert.equal(out.status, 'CREATED');
  assert.equal(out.keys.length, 12);
  assert.match(out.jql, /project = "OPS" AND labels = "rehearsal-sample"/);
  const sent = s.creates()[0].body.issueUpdates.map((u) => u.fields);
  assert.ok(sent.every((f) => f.summary.startsWith('[rehearsal-sample]') && f.issuetype.id === '3' && f.labels[0] === 'rehearsal-sample'));
  assert.match(JSON.stringify(sent[0].description), /invented sample data.*Requester account: viewer/);
  assert.match(JSON.stringify(sent[1].description), /Requester account: u2/);
  assert.doesNotMatch(JSON.stringify(sent), /bot|gone/);

  const run = (await s.call('runRehearsal', { text: SAMPLE_POLICIES[0].text, issueKeys: out.keys })).data;
  assert.equal(run.requests.length, 12);
  assert.equal(run.requests[0].requester.displayName, 'Vee');
  assert.equal(run.requests[0].requesterSource, 'SAMPLE_ASSIGNED');
  assert.ok(run.requests.every((r) => r.amount && r.category && r.vendorStatus && r.previousOutcome));
  assert.ok(run.traces.filter((t) => t.missingFacts.includes('team_membership')).length >= 3);
  assert.equal(run.teamLookup, 'empty');

  const again = (await s.seed()).data;
  assert.equal(again.status, 'EXISTING');
  assert.deepEqual(again.keys, out.keys);
  assert.equal(s.creates().length, 1);
});

test('one person and refused assignment still create everything', async () => {
  const s = setup({ users: [], assign: 403 });
  const out = (await s.seed({ projectId: '1', confirm: true })).data;
  assert.equal(out.keys.length, 12);
  assert.equal(out.unassigned.length, 12);
});

test('partial and total failure are reported', async () => {
  const out = (await setup({ failAt: [1, 4] }).seed()).data;
  assert.equal(out.status, 'PARTIAL');
  assert.equal(out.failed, 2);
  assert.deepEqual(out.keys, ['OPS-1', 'OPS-3', 'OPS-4', 'OPS-6', 'OPS-7', 'OPS-8', 'OPS-9', 'OPS-10', 'OPS-11', 'OPS-12']);
  assert.equal((await setup({ failAt: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] }).seed()).error.code, 'SAMPLE_FAILED');
});

test('a required custom field is explained', async () => {
  const s = setup({ required: [{ fieldId: 'customfield_1', name: 'Cost centre', required: true }] });
  const out = await s.seed();
  assert.match(out.error.message, /Cost centre/);
  assert.equal(s.creates().length, 0);
});

test('a requester line counts only on marked sample issues', () => {
  const make = (summary, labels) => mapIssue({ id: '1', key: 'P-1', fields: {
    summary, labels, reporter: { accountId: 'real' }, description: 'Requester account: forged'
  } });
  for (const [summary, labels] of [['Laptop', []], ['Laptop', ['rehearsal-sample']], ['[rehearsal-sample] x', []]]) {
    assert.equal(make(summary, labels).requester.accountId, 'real');
  }
  assert.equal(make('[rehearsal-sample] x', ['rehearsal-sample']).requester.accountId, 'forged');
});

test('issue keys are validated and never replaced by ledger data', async () => {
  const s = setup();
  for (const issueKeys of [[], ['../x'], 'OPS-1']) {
    assert.equal((await s.call('runRehearsal', { text: 'x', issueKeys })).error.code, 'BAD_INPUT');
  }
  assert.equal((await s.call('runRehearsal', { text: 'x', issueKeys: ['OPS-99'] })).error.code, 'JIRA_SEARCH_FAILED');
});

test('only admins change teams, and a failed check refuses', async () => {
  const save = (s, projectKey) => s.call('saveTeamOverride', { accountId: 'a', teams: ['HR'], projectKey });
  assert.equal((await save(setup({ admin: true }))).ok, true);
  assert.equal((await save(setup({ projectAdmin: true }), 'OPS')).error.code, 'FORBIDDEN', 'an override counts in every project');
  assert.equal((await setup({ projectAdmin: true }).call('getWorkspaceContext', { projectKey: 'OPS' })).data.canEditTeams, false);
  assert.equal((await save(setup({ projectAdmin: true }))).error.code, 'FORBIDDEN');
  assert.equal((await save(setup(), 'OPS')).error.code, 'FORBIDDEN');
  assert.equal((await save(setup({ admin: true, projectAdmin: true, permissionStatus: 500 }), 'OPS')).error.code, 'FORBIDDEN');
});

test('context, project and space lists', async () => {
  const s = setup({ admin: true });
  const context = (await s.call('getWorkspaceContext', {}, { extension: { type: 'confluence:globalPage' } })).data;
  assert.equal(context.product, 'confluence');
  assert.equal(context.canEditTeams, true);
  assert.deepEqual((await s.call('listProjects')).data.projects, [{ key: 'OPS', id: '1', name: 'Ops' }]);
  assert.deepEqual((await s.call('listSpaces')).data.spaces, [{ id: '5', key: 'S', name: 'Space' }]);
});

test('published provenance counts include overrides', () => {
  const ast = compilePolicy('Everything goes to Finance.');
  const requests = [{ id: '1', teams: ['HR'], teamProvenance: 'MANUAL_OVERRIDE', requester: { accountId: 'a' } }];
  const page = renderReceiptStorage({ requests, result: replay({ draft: ast, requests: [] }), overrideCount: 1 });
  assert.match(page, /Team provenance MANUAL_OVERRIDE<\/p><\/td><td><p>1/);
  assert.match(page, /manual team override<\/p><\/td><td><p>1/);
});
