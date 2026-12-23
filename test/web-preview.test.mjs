import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compilePolicy, toggleClause } from '../src/engine/policy-compiler.js';
import { replay } from '../src/engine/replay-engine.js';
import { Q4_FINANCE_LEDGER, SAMPLE_POLICIES } from '../src/data/q4-finance-ledger.js';
import { applyPackGoalLinks, DEFAULT_PACK_ID } from '../src/data/policy-packs.js';
import {
  applyWording, graphDependence, headline, notCoveredLine, openScopeLines, readAs, requirementLines, spaceState, undecidedGroups,
} from '../web/src/workspace/previewModel.js';
import { approverOf } from '../web/src/workspace/cw33.js';
import { createDemoBridge, emptySite } from '../web/src/bridge.js';

const requests = applyPackGoalLinks(Q4_FINANCE_LEDGER, DEFAULT_PACK_ID);
const knownTeams = [...new Set(requests.flatMap((q) => q.teams ?? []))];
const compile = (text) => compilePolicy(text, { knownTeams });

test('the headline and the undecided list come from the replay', () => {
  const ast = compile(SAMPLE_POLICIES[0].text);
  const { summary, traces } = replay({ draft: ast, requests });
  assert.equal(headline(summary, requests),
    `${summary.flipped} of ${summary.total} past requests would change, $${summary.flippedAmount.toLocaleString('en-US')}`);
  const groups = undecidedGroups(requests, traces);
  assert.equal(groups.reduce((n, g) => n + g.items.length, 0), summary.undecided);
  for (const g of groups) assert.ok(g.words && g.how, g.id);
});

test('the graph sentence names a request and what it becomes without the link, or says none depends', () => {
  const ast = compile('Requests not linked to a goal need VP approval.\nEverything else is auto-approved.');
  const found = graphDependence({ ast, requests, first: 'Finance' });
  assert.equal(found.edge, 'goals');
  assert.equal(found.text, `${found.key} goes to VP because it is not linked to a goal. Without the goal link it cannot be decided.`);
  const bare = requests.map((q) => (q.id === found.requestId ? { ...q, goalLinked: null, goals: [] } : q));
  assert.equal(replay({ draft: ast, requests: bare }).traces.find((t) => t.requestId === found.requestId).rehearsedOutcome, 'UNDECIDED');
  const none = graphDependence({ ast: compile('Everything else goes to Finance.'), requests, first: 'Finance' });
  assert.equal(none.requestId, null);
  assert.match(none.text, /^No answer in this draft depends on Teamwork Graph/);
});

test('the announcement space tells apart not chosen, no teams, unreadable and live', () => {
  const at = (server, spaceTeams = [], spaceId = '1') => spaceState({ isLedger: false, server, spaceTeams, spaceId }).id;
  assert.equal(at({ status: 'not_chosen' }, [], ''), 'not-chosen');
  assert.equal(at({ status: 'empty' }), 'empty');
  assert.equal(at({ status: 'unavailable' }), 'unavailable');
  assert.equal(at({ status: 'ok' }, ['Finance']), 'live');
});

test('what was read, not covered, required and left open is said in plain lines', () => {
  assert.equal(readAs({ kind: 'rule', conditions: {} }), null);
  const long = compile('All procurement requests over $25,000 require Finance Director approval and Legal sign-off within 48 hours.').clauses[0];
  assert.equal(readAs(long), 'Read as: Purchases over $25,000 need approval from Finance Director and Legal. Deadline: 48 hours.'
    + ' Deadlines and notes are shown, and do not change an answer.');
  assert.match(readAs(compile('Purchases over $5,000 need VP or CFO approval.').clauses[0]), /from VP or CFO\.$/);
  const quotes = compile('Purchases of $5,000 or more require three quotes.');
  assert.match(requirementLines({ requirements: [{ clauseId: 'c1', applies: 3, unknown: 0, amount: 900 }] }, quotes)[0], /also requires 3 price quotes: applies to 3 requests/);
  assert.equal(approverOf({ approvers: ['Legal', 'CFO'], approversMode: 'any' }), 'Legal or CFO');
  assert.equal(notCoveredLine({ notCovered: { count: 2, kept: 2 } }), '2 requests this rule does not mention keep today’s answer.');
  assert.deepEqual(openScopeLines({ openScope: [{ clauseId: 'c1', text: 'construction contracts', mentioned: 0, notMentioned: 48 }] }),
    ["48 requests do not mention 'construction contracts', so this sentence was not applied to them."]);
  assert.deepEqual(openScopeLines({}), []);
  assert.match(requirementLines({ requirements: [{ clauseId: 'c1', applies: 3, unknown: 1, amount: 900 }] },
    { clauses: [{ id: 'c1', index: 0, requires: [{ text: 'three quotes' }] }] })[0], /three quotes: applies to 3 requests \(\$900\)\. Cannot tell for 1 more/);
});

test('an accepted wording replaces only that sentence and keeps switched-off ones off', () => {
  let ast = compile('Gift cards are always refused.\nBe sensible about lunches.\nEverything else goes to Finance.');
  ast = toggleClause(ast, 'c1', false);
  const next = applyWording(ast, 'c2', 'Purchases over $500 need VP approval.');
  assert.equal(next.text, 'Gift cards are always refused.\nPurchases over $500 need VP approval.\nEverything else goes to Finance.');
  assert.deepEqual(next.off, [ast.clauses[0].rawText]);
  assert.match(readFileSync(new URL('../web/src/workspace/PolicyEditor.jsx', import.meta.url), 'utf8'), /onClick=\{accept\}>Use this wording/);
});

test('the mock bridge: unread wording carries no counts, part-read says so, an empty site finds nothing', async () => {
  const bridge = createDemoBridge();
  const none = (await bridge.runRehearsal({ text: 'Be sensible about lunches.' })).data;
  assert.equal(none.status, 'NEEDS_WORDING');
  for (const key of ['summary', 'traces', 'result', 'graphImpact', 'audienceGap']) assert.equal(none[key], undefined, key);
  const part = (await bridge.runRehearsal({ text: 'Be sensible about lunches.\nEverything else goes to Finance.' })).data;
  assert.equal(part.status, 'PARTIAL');
  assert.equal(part.notUnderstood.length, 1);
  const empty = emptySite(bridge);
  assert.equal((await empty.runRehearsal({ mode: 'jira', text: 'x' })).data.requests.length, 0);
  assert.equal((await empty.runRehearsal({ mode: 'ledger', text: SAMPLE_POLICIES[0].text })).data.requests.length, 48);
});
