import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compilePolicy, patchClauseThreshold, patchClauseVerdict, renderPolicyText, toggleClause, clausePriority,
} from '../src/engine/policy-compiler.js';
import { clauseThresholds, formatThreshold } from '../src/engine/units.js';

const first = (text) => compilePolicy(text).clauses[0];

test('spend totals: scope, period, filters and currency', () => {
  const cases = [
    ['Team monthly spend over $15,000 needs CFO approval.', 'team', 'month'],
    ['Team spend over $15,000 each month needs CFO approval.', 'team', 'month'],
    ['Marketing spend over $2,000 per month needs VP approval.', 'team', 'month'],
    ['Travel spend over $2,000 quarterly needs VP approval.', 'all', 'quarter'],
    ['Team travel spend over $20,000 per quarter needs VP approval.', 'team', 'quarter'],
    ['Vendor spend over $25,000 per quarter needs Procurement and VP approval.', 'vendor', 'quarter'],
    ['Spend per vendor over $25,000 per quarter needs VP approval.', 'vendor', 'quarter'],
    ['At-risk goal spend over $5,000 per month needs Finance and VP approval.', 'goal', 'month'],
    ['Total spend over $50,000 per quarter needs CFO approval.', 'all', 'quarter'],
    ['Cumulative weekly spend over $900 needs VP approval.', 'all', 'week'],
    ['Combined annual spend over $900 needs VP approval.', 'all', 'year'],
  ];
  for (const [text, scope, period] of cases) {
    const clause = first(text);
    assert.equal(clause.kind, 'rule', text);
    assert.deepEqual([clause.conditions.cap.scope, clause.conditions.cap.period], [scope, period], text);
    assert.equal(clause.conditions.amount, null, text);
    assert.equal('currency' in clause.conditions.cap, false);
  }
  assert.deepEqual(first(cases[2][0]).conditions.teams, ['Marketing']);
  assert.deepEqual(first(cases[7][0]).conditions.goalHealth, ['AT_RISK']);
  assert.equal(first('Team spend over €900 per month needs VP approval.').conditions.cap.currency, 'EUR');
  const price = first('Software over $500 per month needs VP approval.');
  assert.equal(price.conditions.amount.per, 'month');
  assert.equal('cap' in price.conditions, false);
});

test('compound approvers keep source order and take the highest tier', () => {
  for (const [text, approvers, verdict] of [
    ['Software needs Legal and CFO approval.', ['Legal', 'CFO'], 'NEEDS_VP'],
    ['Software needs Legal approval and Security approval.', ['Legal', 'Security'], 'NEEDS_FINANCE'],
    ['Software needs approval from Legal and Finance.', ['Legal', 'Finance'], 'NEEDS_FINANCE'],
    ['Software needs Legal, Security and CFO approval.', ['Legal', 'Security', 'CFO'], 'NEEDS_VP'],
    ['Software needs Finance and VP approval.', ['Finance', 'VP'], 'NEEDS_VP'],
  ]) {
    const clause = first(text);
    assert.deepEqual([clause.approvers, clause.verdict, 'approver' in clause], [approvers, verdict, false], text);
  }
  assert.equal('approvers' in first('Software needs Legal approval.'), false);
});

test('not understood, with a message', () => {
  for (const text of [
    'Software needs Legal or CFO approval.', 'Software needs Marketing and approval.', 'Software needs Legal and Zorg approval.',
    'Software needs Legal and Legal approval.', 'Cumulative spend over $500 needs VP approval.',
    'Team monthly spend over 15% needs VP approval.', 'Spend over $500 per month needs VP approval.',
  ]) {
    const ast = compilePolicy(text);
    assert.equal(ast.clauses[0].kind, 'unparsed', text);
    assert.match(ast.diagnostics[0].message, /not (understood|applied)/, text);
  }
});

test('a total with no period asks for one; a named team keeps its per-request meaning', () => {
  for (const text of ['Team spend over $15,000 needs CFO approval.', 'Vendor spend over $25,000 needs VP approval.']) {
    const ast = compilePolicy(text);
    assert.equal(ast.clauses[0].kind, 'unparsed', text);
    assert.match(ast.diagnostics[0].message, /per month/, text);
  }
  assert.equal(first('Marketing spend over $2,000 needs VP approval.').conditions.amount.min, 2000);
});

test('labels, editing, round trip and priority', () => {
  const ast = compilePolicy('Team monthly spend over $15,000 needs Legal and CFO approval.\nTravel needs VP approval.');
  assert.equal(clauseThresholds(ast.clauses[0])[0].label, '$15,000 per month (team total)');
  assert.equal(formatThreshold(5, 'cap', { period: 'week', scope: 'all' }), '$5 per week (company total)');
  const next = patchClauseThreshold(ast, 'c1', 'min', 20000, 'cap');
  assert.equal(next.source.split('\n')[0], 'Team monthly spend over $20,000 needs Legal and CFO approval.');
  assert.equal(next.clauses[0].conditions.cap.min, 20000);
  assert.deepEqual(compilePolicy(renderPolicyText(next)), next);
  assert.equal(renderPolicyText(toggleClause(ast, 'c1', false)), 'Travel needs VP approval.');
  assert.match(patchClauseVerdict(ast, 'c1', 'NEEDS_VP').source, /\$15,000 needs VP approval/);
  assert.deepEqual(clausePriority(ast).map((c) => c.id), ['c2', 'c1']);
  const shadow = compilePolicy('Team monthly spend over $100 needs VP approval.\nTeam monthly spend over $500 needs Finance approval.');
  assert.ok(shadow.diagnostics.some((d) => d.code === 'SHADOWED_CLAUSE'));
  const other = compilePolicy('Team monthly spend over $100 needs VP approval.\nTeam weekly spend over $500 needs Finance approval.');
  assert.ok(!other.diagnostics.some((d) => d.code === 'SHADOWED_CLAUSE'));
});
