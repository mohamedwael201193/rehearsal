import test from 'node:test';
import assert from 'node:assert/strict';
import { compilePolicy, patchClauseTeam, toggleClause, renderPolicyText, clausePriority } from '../src/engine/policy-compiler.js';
import { replay, evaluateRequest, gateOutcome } from '../src/engine/replay-engine.js';

const NAMES = ['Growth & Partnerships', 'Platform-EU', 'Équipe Achats', 'Team Phoenix', 'R&D', 'Travel Desk', 'Legal Ops', 'Marketing EMEA', 'C++ Guild', 'Ops (EU)', '.NET [Core]', 'Large Accounts'];
const knownTeams = [...NAMES, 'Security'];
const codes = (ast) => ast.diagnostics.map((d) => d.code);

test('site team names work in rules, caps and edits', () => {
  for (const name of NAMES) {
    for (const text of [`${name} purchases over $500 need VP approval.`, `Purchases by ${name} over $500 need VP approval.`,
      `${name} monthly spend over $5,000 needs Finance approval.`, `Purchases over $500 need Finance approval except ${name}.`]) {
      const ast = compilePolicy(text, { knownTeams });
      const [c] = ast.clauses;
      assert.equal(c.kind, 'rule', text);
      const conditions = c.exceptions[0]?.conditions ?? c.conditions;
      assert.deepEqual(conditions.teams, [name], text);
      assert.deepEqual(conditions.categories, [], text);
    }
    const ast = compilePolicy('Marketing purchases over $500 need VP approval.', { knownTeams });
    assert.deepEqual(patchClauseTeam(ast, 'c1', 'Marketing', name).clauses[0].conditions.teams, [name], name);
  }
  assert.equal(compilePolicy('Purchases over $5 need Security approval.', { knownTeams }).clauses[0].approver, 'Security');
});

test('siteTeams warns about unread names without blocking', () => {
  const text = 'Marketing purchases over $500 need VP approval. Everything else is auto-approved.';
  const ast = compilePolicy(text, { siteTeams: ['Sales'] });
  const warning = ast.diagnostics.find((d) => d.code === 'TEAM_NOT_FOUND');
  assert.equal(warning.severity, 'warning');
  assert.equal(warning.message, 'No team named "Marketing" was found among the teams read on this site. Check the name.');
  assert.equal(ast.clauses[0].kind, 'rule');
  assert.ok(codes(toggleClause(ast, 'c2', false)).includes('TEAM_NOT_FOUND'));
  assert.ok(!codes(toggleClause(ast, 'c1', false)).includes('TEAM_NOT_FOUND'));
  assert.ok(!codes(patchClauseTeam(ast, 'c1', 'Marketing', 'Sales')).includes('TEAM_NOT_FOUND'));
  assert.ok(!('siteTeams' in compilePolicy(text, { siteTeams: [] })));
  assert.deepEqual(compilePolicy(text, { siteTeams: [] }), compilePolicy(text));
});

const RULE = 'Exchange rate: 1 EUR = 1.10 USD. Purchases over $110 need VP approval. Everything else is auto-approved.';
const request = (amount, currency = 'EUR') => ({ id: 'A', amount, currency, createdAt: '2026-01-02T00:00:00Z', vendor: 'v' });

test('a rate in the rule text drives every conversion', () => {
  const ast = compilePolicy(RULE);
  assert.deepEqual(ast.fxRates, { EUR: 1.1 });
  assert.equal(ast.clauses[0].kind, 'setting');
  assert.equal(clausePriority(ast).length, 2);
  assert.equal(evaluateRequest(ast, request(100)).verdict, 'AUTO_APPROVED');
  assert.deepEqual(evaluateRequest(ast, request(100.01)).fx, { from: 'EUR', to: 'USD', rate: 1.1, source: 'rule' });
  assert.equal(gateOutcome(ast, request(100.01), new Set(['NEEDS_VP'])).certain, true);
  const result = replay({ draft: ast, requests: [request(200)] });
  assert.equal(result.summary.normalizedUSD.undecidedAmount, 0);
  assert.equal(result.clauses.length, 2);
  const off = toggleClause(ast, 'c1', false);
  assert.ok(!('fxRates' in off));
  assert.equal(evaluateRequest(off, request(101)).verdict, 'AUTO_APPROVED');
  assert.ok(!renderPolicyText(off).includes('Exchange'));
  assert.equal(evaluateRequest(off, request(102)).fx.source, undefined);
  const cap = compilePolicy('Use 1.31 USD per GBP. Vendor monthly spend over $130 needs VP approval.');
  assert.equal(evaluateRequest(cap, request(100, 'GBP'), { history: [] }).periodSpend.total, 131);
  // Without a rule rate, pounds counted into a dollar cap use the built-in rate.
  const builtIn = compilePolicy('Vendor monthly spend over $120 needs VP approval.');
  assert.equal(evaluateRequest(builtIn, request(100, 'GBP'), { history: [] }).periodSpend.total, 127);
  assert.ok(!('fxRates' in compilePolicy('Purchases over $5 need VP approval.')));
});

test('bad or repeated rates are errors', () => {
  for (const [text, code] of [['Use 0.001 USD per EUR.', 'INVALID_RATE'], ['Use 101 USD per GBP.', 'INVALID_RATE'],
    ['Exchange rate: 1 CHF = 1.1 USD.', 'INVALID_RATE'], ['Use 1.23456 USD per EUR.', 'INVALID_RATE'],
    ['Use 1.1 USD per EUR. Use 1.2 USD per EUR.', 'DUPLICATE_RATE']]) {
    const ast = compilePolicy(text);
    assert.equal(ast.diagnostics.find((d) => d.code === code)?.severity, 'error', text);
    assert.ok(!codes(ast).includes('UNPARSED_CLAUSE'), text);
  }
});

test('thresholds are exact at any four-decimal rate', () => {
  for (let i = 100; i < 2100; i++) {
    const rate = (i * 37) % 999900 / 10000 + 0.01;
    const fixed = rate.toFixed(4);
    const ast = compilePolicy(`Use ${fixed} USD per EUR. Purchases over $${(Number(fixed) * 100).toFixed(2)} need VP approval. Everything else is auto-approved.`);
    assert.equal(evaluateRequest(ast, request(100)).verdict, 'AUTO_APPROVED', fixed);
    assert.equal(evaluateRequest(ast, request(100.01)).verdict, 'NEEDS_VP', fixed);
  }
});
