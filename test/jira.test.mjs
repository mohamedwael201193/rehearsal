import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createJiraAdapter, mapIssue, parseAmount, adfToText } from '../src/forge/jira-adapter.js';

const doc = (...lines) => ({
  type: 'doc',
  content: lines.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] }))
});
const issue = (id, description, fields = {}, histories = []) => ({
  id: String(id), key: `PUR-${id}`,
  fields: {
    summary: `Item ${id}`, description, reporter: { accountId: `r${id}`, displayName: 'Req' },
    created: '2026-10-01T00:00:00.000Z', status: { name: 'Open' }, resolution: null, ...fields
  },
  changelog: { histories }
});
const res = (json, status = 200) => ({ ok: status < 400, status, json: async () => json });
function jiraFake({ pages, fields = [], searchStatus = 200 }) {
  const calls = [];
  let n = 0;
  const requestJira = async (url, init) => {
    const path = url.value;
    calls.push({ path, body: init?.body ? JSON.parse(init.body) : null });
    if (path.startsWith('/rest/api/3/field')) return res(fields);
    if (path.startsWith('/rest/api/3/project/search')) return res({ values: [{ id: '10001' }] });
    if (path.startsWith('/rest/api/3/issuetype')) return res([{ id: '7', name: 'Purchase request' }, { id: '8', name: 'Bug' }]);
    return res(pages[n++], searchStatus);
  };
  return { calls, requestJira, searches: () => calls.filter((c) => c.path === '/rest/api/3/search/jql') };
}

test('ADF text keeps block and hard breaks', () => {
  const adf = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }, { type: 'hardBreak' }, { type: 'text', text: 'b' }] }] };
  assert.equal(adfToText(adf), 'a\nb\n');
  assert.equal(adfToText(null), '');
});

test('description lines map to request facts', () => {
  const r = mapIssue(issue(1, doc('Amount: $1,200', 'Vendor: new', 'Category: Gift cards', 'Emergency: yes', 'Recurring: no')));
  assert.equal(r.amount, 1200);
  assert.equal(r.currency, 'USD');
  assert.equal(r.vendorStatus, 'new');
  assert.equal(r.category, 'gift_cards');
  assert.equal(r.emergency, true);
  assert.equal(r.recurring, false);
  assert.equal(r.source, 'JIRA_LIVE');
  assert.equal(r.teams, null);
});

test('several different amounts are never guessed', () => {
  assert.equal(mapIssue(issue(1, doc('Amount: $100', 'Amount: $200'))).amount, null);
  assert.equal(mapIssue(issue(1, doc('Amount: $100-$200'))).amount, null);
  assert.equal(mapIssue(issue(1, doc('We paid $500 last year and $900 now'))).amount, null);
  assert.equal(parseAmount('1.200,50'), null);
  assert.equal(parseAmount('5k'), null);
});

test('a non-USD currency is preserved', () => {
  assert.deepEqual(parseAmount('€900'), { amount: 900, currency: 'EUR' });
  assert.deepEqual(parseAmount('900 GBP'), { amount: 900, currency: 'GBP' });
});

test('approver and decision time come from the last decided transition', () => {
  const histories = [
    { created: '2026-10-03T00:00:00.000Z', author: { accountId: 'late' }, items: [{ field: 'status', toString: 'Finance Approved' }] },
    { created: '2026-10-02T00:00:00.000Z', author: { accountId: 'early' }, items: [{ field: 'status', toString: 'Rejected' }] },
    { created: '2026-10-04T00:00:00.000Z', author: { accountId: 'x' }, items: [{ field: 'status', toString: 'In Progress' }] }
  ];
  const r = mapIssue(issue(1, doc(), { status: { name: 'Finance Approved' } }, histories));
  assert.equal(r.approver.accountId, 'late');
  assert.equal(r.decisionHours, 48);
  assert.equal(r.previousOutcome, 'NEEDS_FINANCE');
});

test('a Decision line beats status, and a bare Approved maps to nothing', () => {
  const status = { name: 'Rejected' };
  assert.equal(mapIssue(issue(1, doc('Decision: VP approved'), { status })).previousOutcome, 'NEEDS_VP');
  assert.equal(mapIssue(issue(1, doc(), { status })).previousOutcome, 'REFUSED');
  assert.equal(mapIssue(issue(1, doc(), { status: { name: 'Done' } })).previousOutcome, null);
});

test('custom fields are matched by name, and a conflict with the description is null', async () => {
  const fake = jiraFake({
    fields: [{ id: 'customfield_1', name: 'Amount', custom: true }, { id: 'customfield_2', name: 'Category', custom: true }],
    pages: [{ issues: [
      issue(1, doc(), { customfield_1: 450, customfield_2: { value: 'Travel' } }),
      issue(2, doc('Amount: $10'), { customfield_1: 20 })
    ], isLast: true }]
  });
  const out = await createJiraAdapter(fake).fetchRequests();
  assert.equal(out.requests[0].amount, 450);
  assert.equal(out.requests[0].category, 'travel');
  assert.equal(out.requests[1].amount, null);
  assert.ok(fake.searches()[0].body.fields.includes('customfield_1'));
});

test('default JQL names only projects and issue types that exist', async () => {
  const fake = jiraFake({ pages: [{ issues: [issue(1, doc())], isLast: true }] });
  await createJiraAdapter(fake).fetchRequests();
  const { jql, expand } = fake.searches()[0].body;
  assert.match(jql, /labels in \("purchase-request", "purchase"\) OR project in \(10001\) OR issuetype in \(7\)/);
  assert.equal(expand, 'changelog');
});

test('pagination follows nextPageToken with the user JQL', async () => {
  const fake = jiraFake({ pages: [{ issues: [issue(1, doc())], nextPageToken: 't2' }, { issues: [issue(2, doc())], isLast: true }] });
  const out = await createJiraAdapter(fake).fetchRequests({ jql: 'project = ABC' });
  assert.equal(out.fetched, 2);
  assert.equal(out.truncated, false);
  assert.equal(fake.searches()[1].body.nextPageToken, 't2');
  assert.equal(fake.searches()[0].body.jql, 'project = ABC');
});

test('results are capped at 300 and truncation is reported', async () => {
  const page = (start) => ({ issues: Array.from({ length: 100 }, (_, i) => issue(start + i, doc())), nextPageToken: `n${start}` });
  const out = await createJiraAdapter(jiraFake({ pages: [page(0), page(100), page(200), page(300)] })).fetchRequests({ maxResults: 9999 });
  assert.equal(out.requests.length, 300);
  assert.equal(out.truncated, true);
});

test('a successful search with nothing usable stays in live Jira and reports the JQL that ran', async () => {
  const fake = jiraFake({ pages: [{ issues: [issue(1, doc(), { reporter: null })], isLast: true }] });
  const out = await createJiraAdapter(fake).fetchRequests();
  assert.equal(out.source, 'JIRA_LIVE');
  assert.equal(out.label, 'Live Jira: 0 purchase requests');
  assert.equal(out.requests.length, 0);
  assert.equal(out.skipped, 1);
  assert.equal(out.jql, fake.searches()[0].body.jql);
});

test('a search with no matching issues at all stays in live Jira and keeps a custom JQL', async () => {
  const fake = jiraFake({ pages: [{ issues: [], isLast: true }] });
  const out = await createJiraAdapter(fake).fetchRequests({ jql: 'project = ABC' });
  assert.equal(out.source, 'JIRA_LIVE');
  assert.equal(out.requests.length, 0);
  assert.equal(out.fetched, 0);
  assert.equal(out.jql, 'project = ABC');
});

test('a failed search throws and never returns sample data', async () => {
  for (const searchStatus of [400, 403, 500]) {
    const adapter = createJiraAdapter(jiraFake({ pages: [{}], searchStatus }));
    await assert.rejects(adapter.fetchRequests(), { code: 'JIRA_SEARCH_FAILED', status: searchStatus });
  }
});
