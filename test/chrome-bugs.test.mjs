import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { replay } from '../src/engine/replay-engine.js';
import { suggestFixes, clauseRef, FIX_GOALS } from '../src/engine/smallest-fix.js';
import { Q4_FINANCE_LEDGER, SAMPLE_POLICIES } from '../src/data/q4-finance-ledger.js';
import { partialView } from '../web/src/workspace/model.js';
import { stageFigures } from '../web/src/stage/stageModel.js';
import { buildReceipt } from '../web/src/printer/receiptModel.js';
import { createReceipt } from '../src/engine/receipt.js';

const src = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('bug 1: counters put the figure in the text once (no duplicate screen-reader copy)', () => {
  const counter = src('web/src/motion/Counter.jsx');
  assert.doesNotMatch(counter, /visually-hidden/);
  assert.match(counter, /aria-label=\{format\(value\)\}/);
});

test('bug 2: The score heading and its announced line read the same summary', () => {
  const view = src('web/src/app/tabs/Rehearse.jsx');
  const at = view.indexOf('className="visually-hidden" aria-live="polite"');
  const said = view.slice(at, view.indexOf('</p>', at));
  assert.match(said, /money\(/);
  assert.ok(at > 0 && src('web/src/app/rehearse/ResultCard.jsx').includes('summary.flippedAmount'));
});

test('bug 2: dollar figures across stage, instruments, score and receipt agree at every playhead end', () => {
  for (const policy of SAMPLE_POLICIES) {
    const ast = compilePolicy(policy.text, { knownTeams: [] });
    const result = replay({ draft: ast, requests: Q4_FINANCE_LEDGER, announcementTeam: policy.announcementTeam });
    const view = partialView({ ast, requests: Q4_FINANCE_LEDGER, result, answered: Q4_FINANCE_LEDGER.length });
    const stage = stageFigures(result, Q4_FINANCE_LEDGER);
    const receipt = createReceipt({ ast, requests: Q4_FINANCE_LEDGER, result, timestamp: '2026-12-22T00:00:00.000Z', mode: 'ledger' });
    const lines = buildReceipt({ result, receipt, title: policy.title, ast, requests: Q4_FINANCE_LEDGER });
    const receiptNote = JSON.stringify(lines);
    const dollars = view.summary.flippedAmount;
    assert.equal(result.summary.flippedAmount, dollars, policy.id);
    assert.equal(stage.dollars, dollars, policy.id);
    const parts = ['LOOSENED', 'TIGHTENED', 'NEWLY_BLOCKED'].reduce((s, k) => s + Math.round(result.summary.byDirection[k].amount * 100), 0);
    assert.equal(parts, Math.round(dollars * 100), policy.id + ' direction parts sum to affected dollars');
    assert.ok(receiptNote.includes('affected'), policy.id);
  }
});

test('bug 3: smallest-fix labels name clauses in plain words, never internal ids', () => {
  for (const policy of SAMPLE_POLICIES) {
    const ast = compilePolicy(policy.text, { knownTeams: [] });
    for (const goal of Object.keys(FIX_GOALS)) {
      const out = suggestFixes({ ast, requests: Q4_FINANCE_LEDGER, goal, announcementTeam: policy.announcementTeam });
      for (const s of out.suggestions) {
        assert.doesNotMatch(s.label, /\bc\d+\b/, s.label);
        assert.match(s.label, /Clause \d+ \(/, s.label);
      }
    }
  }
  assert.equal(clauseRef({ index: 2, rawText: 'Manager approval needed.' }), 'Clause 3 (Manager approval needed.)');
});

test('bug 4: goal-links card says it is not used when the draft has no goal sentence', () => {
  const gs = src('web/src/app/graph/Links.jsx') + src('web/src/app/graph/model.js');
  assert.match(gs, /Not used in this draft/);
  assert.match(gs, /Try Goal-backed draft/);
  assert.match(gs, /selectPolicy\(goalDraft\.id\)/);
  const plain = compilePolicy(SAMPLE_POLICIES[0].text, { knownTeams: [] });
  const goal = compilePolicy(SAMPLE_POLICIES.find((p) => p.id === 'goal-backed').text, { knownTeams: [] });
  const uses = (ast) => ast.clauses.some((c) => c.enabled !== false && c.conditions?.goalLinked != null);
  assert.equal(uses(plain), false);
  assert.equal(uses(goal), true);
});

test('bug 5: Forge waits for the context before choosing a layout', () => {
  const app = src('web/src/App.jsx');
  assert.match(app, /Checking context…/);
  assert.ok(app.indexOf('Checking context…') < app.indexOf("extensionType === 'jira:issueContext'"));
});

test('bug 6: empty first Jira load falls back to the sample, live teams badge, shell min-height', () => {
  const hook = src('web/src/useRehearsal.js');
  assert.match(hook, /await loadInitial\(\)/);
  const ws = src('web/src/app/AppShell.jsx');
  assert.match(ws, /0 matching purchase issues in Jira — showing 48 Q4 sample requests/);
  assert.match(ws, /Seed 12 Jira issues/);
  assert.match(ws, /Retry Jira JQL/);
  assert.match(src('web/src/app/graph/Audience.jsx'), /Live Teamwork Graph/);
  assert.match(src('web/src/app/shell.css'), /min-height: max\(760px, 100vh\)/);
});
