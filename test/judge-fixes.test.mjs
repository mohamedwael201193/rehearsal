import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { amountDiagnostic, jiraEmpty, publishAction, unresolvedCount } from '../web/src/workspace/jiraNoticeModel.js';
import { copyDigest, legacyCopy } from '../web/src/printer/copyDigest.js';

const src = (path) => readFileSync(new URL('../web/src/' + path, import.meta.url), 'utf8');

const jiraRun = (requests, extra = {}) => ({
  requests, status: 'ready', run: { mode: 'jira', jql: 'labels = "purchase-request"', ...extra },
  result: { traces: [], summary: { total: requests.length } }, ownerDecisions: {}, ast: { clauses: [], diagnostics: [] },
});

test('an empty live Jira load is an empty Jira state, not sample data', () => {
  assert.equal(jiraEmpty(jiraRun([])), true);
  assert.equal(jiraEmpty({ ...jiraRun([]), status: 'loading' }), false);
  assert.equal(jiraEmpty({ ...jiraRun([]), run: { mode: 'ledger' } }), false);
  assert.equal(jiraEmpty(jiraRun([{ id: '1' }])), false);
});

test('the Jira empty card names the JQL and offers the three ways out', () => {
  const card = src('workspace/JiraNotice.jsx');
  for (const text of ['No spending requests matched in Jira', 'JQL that ran', 'Create sample purchase requests in Jira',
    'Edit JQL filter', 'Switch back to 48 Q4 sample requests']) assert.ok(card.includes(text), text);
  assert.match(src('workspace/Workspace.jsx'), /jiraEmpty\(r\) && !r\.error \? <JiraEmpty r=\{r\} \/>/);
  assert.match(src('shell/ForgeShell.jsx'), /jiraEmpty\(r\) && !r\.error/);
});

test('plain Jira issues without amounts or decisions get a diagnostic', () => {
  const plain = [{ amount: null, previousOutcome: null }, { amount: 0, previousOutcome: 'AUTO_APPROVED' }, { amount: 1250, previousOutcome: 'AUTO_APPROVED' }];
  assert.equal(amountDiagnostic(jiraRun(plain)),
    '3 Jira issues loaded, but 2 have no dollar amount or decision field yet. Rehearsal reads amounts like $1,250 from issue summaries, descriptions or custom fields.');
  assert.equal(amountDiagnostic(jiraRun([{ amount: 900, previousOutcome: 'REFUSED' }])), null);
  assert.equal(amountDiagnostic({ ...jiraRun(plain), run: { mode: 'ledger' } }), null);
  assert.match(src('workspace/JiraNotice.jsx'), /Seed sample purchase requests/);
  assert.match(src('workspace/JiraNotice.jsx'), /Switch to 48 Q4 sample requests/);
});

test('the top-bar action follows publish readiness', () => {
  const traces = [{ requestId: 'a', rehearsedOutcome: 'UNDECIDED' }, { requestId: 'b', rehearsedOutcome: 'UNDECIDED' }, { requestId: 'c', rehearsedOutcome: 'REFUSED' }];
  const r = { ...jiraRun([{ id: 'a' }, { id: 'b' }, { id: 'c' }]), result: { traces, summary: { total: 3 } } };
  assert.equal(unresolvedCount(r), 2);
  assert.deepEqual(publishAction(r).label, 'Resolve 2 undecided');
  assert.equal(publishAction(r).kind, 'resolve');
  const one = { ...r, ownerDecisions: { a: 'NEEDS_FINANCE' } };
  assert.equal(publishAction(one).label, 'Resolve 1 undecided');
  const done = { ...r, ownerDecisions: { a: 'NEEDS_FINANCE', b: 'REFUSED' } };
  assert.equal(publishAction(done).label, 'Publish with proof');
  assert.equal(publishAction(done).disabled, false);
  assert.equal(publishAction(jiraRun([])).disabled, true);
  const shell = src('shell/ForgeShell.jsx');
  assert.equal((shell.match(/\{action\.label\}/g) || []).length, 2);
  assert.doesNotMatch(shell, /onClick=\{publish\} disabled=\{!total\}>Publish with proof/);
});

test('the announced tag is separated from the team name for readers and screen readers', () => {
  const shell = src('shell/ForgeShell.jsx');
  assert.ok(shell.includes(`<span className="fs-team">{t.name}{t.name === r.announcementTeam && <> <span className="fs-tag">announced</span></>}</span>`));
  assert.match(src('shell/forge-shell.css'), /\.fs-team \{ display: inline-flex; align-items: center; gap: 8px;/);
});

test('the shell stretches to the iframe so no gap shows under the rail', () => {
  const css = src('shell/forge-shell.css');
  assert.match(css, /\.fs \{ flex: 1 0 auto; min-height: 100vh; align-items: stretch; \}/);
  assert.match(css, /\.fs-rail \{ align-self: stretch; height: auto; min-height: 100vh; \}/);
});

test('Teamwork Graph empty state says the live query succeeded', () => {
  const shell = src('shell/ForgeShell.jsx');
  assert.match(shell, /The live Atlassian Teamwork Graph GraphQL query succeeded: 0 teams configured on this site yet/);
  assert.match(shell, /saved in Forge app storage/);
});

function fakeDom({ legacy }) {
  const calls = [];
  const area = { style: {}, setAttribute() {}, focus() {}, select() { calls.push('select'); }, setSelectionRange() {}, remove() { calls.push('remove'); } };
  globalThis.document = {
    activeElement: null,
    createElement: () => area,
    execCommand: (cmd) => { calls.push(cmd); return legacy; },
  };
  return { host: { appendChild() {} }, calls };
}

test('copy digest falls back to a synchronous textarea copy when the clipboard API is blocked', async () => {
  const { host, calls } = fakeDom({ legacy: true });
  const nav = { clipboard: { writeText: () => Promise.reject(new Error('blocked')) } };
  assert.equal(await copyDigest('abc123', host, nav), true);
  assert.ok(calls.includes('copy'));
  assert.ok(calls.includes('remove'));
});

test('copy digest reports failure only when both paths fail', async () => {
  const { host } = fakeDom({ legacy: false });
  assert.equal(await copyDigest('abc123', host, { clipboard: { writeText: () => Promise.reject(new Error('blocked')) } }), false);
  assert.equal(await copyDigest('abc123', host, {}), false);
  const ok = fakeDom({ legacy: false });
  assert.equal(await copyDigest('abc123', ok.host, { clipboard: { writeText: async () => {} } }), true);
  assert.equal(legacyCopy('x', null), false);
});

test('the copy button says Copied and the manual fallback holds only the digest', () => {
  const printer = src('printer/ReceiptPrinter.jsx');
  assert.match(printer, /copied \? 'Copied' : 'Copy digest'/);
  assert.match(printer, /setTimeout\(\(\) => setCopied\(false\), 2500\)/);
  assert.match(printer, /<span>Select and copy digest<\/span>/);
  assert.match(printer, /value=\{copyManual\}/);
});
