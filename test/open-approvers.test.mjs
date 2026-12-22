import test from 'node:test';
import assert from 'node:assert/strict';
import { compilePolicy, patchClauseVerdict, renderPolicyText, toggleClause } from '../src/engine/policy-compiler.js';
import { evaluateRequest } from '../src/engine/replay-engine.js';

const TEAMS = ['Sales', 'Operations', 'HR', 'Marketing'];
const compile = (text) => compilePolicy(text, { knownTeams: TEAMS });
const one = (text) => {
  const ast = compile(text);
  assert.equal(ast.clauses.length, 1, text);
  assert.equal(ast.clauses[0].kind, 'rule', text);
  return ast.clauses[0];
};

test('named roles compile to an approver and a tier, in any letter case for known roles', () => {
  const vp = ['CFO', 'CEO', 'COO', 'Director', 'Department Head'];
  const first = ['Legal', 'Security', 'Procurement', 'Manager', 'Ops Lead', 'IT Admin', 'HR'];
  for (const [list, verdict] of [[vp, 'NEEDS_VP'], [first, 'NEEDS_FINANCE']]) {
    for (const name of list) {
      for (const spelled of [name, name.toLowerCase(), name.toUpperCase()]) {
        const clause = one(`Purchases over $500 need ${spelled} approval.`);
        assert.deepEqual([clause.verdict, clause.approver, clause.conditions.teams], [verdict, name, []], spelled);
      }
    }
  }
});

test('open titles: Head of X, VP of X and capitalised role titles', () => {
  const cases = [
    ['need Head of Marketing approval', 'Head of Marketing', 'NEEDS_VP'],
    ['need approval from the head of marketing', 'Head of Marketing', 'NEEDS_VP'],
    ['need VP of Engineering sign-off', 'VP of Engineering', 'NEEDS_VP'],
    ['need VP Sales approval', 'VP Sales', 'NEEDS_VP'],
    ['need Finance Director approval', 'Finance Director', 'NEEDS_VP'],
    ['need Marketing Manager approval', 'Marketing Manager', 'NEEDS_FINANCE'],
    ['must be approved by the Chief Security Officer', 'Chief Security Officer', 'NEEDS_VP'],
    ['go to General Counsel', 'General Counsel', 'NEEDS_FINANCE'],
    ['go to Legal', 'Legal', 'NEEDS_FINANCE'],
  ];
  for (const [words, approver, verdict] of cases) {
    const clause = one(`Purchases over $500 ${words}.`);
    assert.deepEqual([clause.approver, clause.verdict, clause.conditions.teams], [approver, verdict, []], words);
  }
  assert.equal(one('Director approval is required for purchases over $500.').approver, 'Director');
});

test('plain VP and Finance approval are unchanged', () => {
  for (const [words, verdict] of [['VP', 'NEEDS_VP'], ['Finance', 'NEEDS_FINANCE']]) {
    const clause = one(`Purchases over $500 need ${words} approval.`);
    assert.equal(clause.verdict, verdict);
    assert.equal('approver' in clause, false);
  }
});

test('nonsense and compound approvers are never captured', () => {
  const nonsense = ['Prior', 'Written', 'Full', 'Additional', 'Special', 'Prior Director', 'Two', '2', 'Software',
    'Vendor Manager', 'Software Director', 'marketing manager', 'Head of the', 'Additional Manager'];
  for (const words of nonsense) {
    const ast = compile(`Purchases over $500 need ${words} approval.`);
    assert.equal(ast.clauses[0].kind, 'unparsed', words);
    assert.equal('approver' in ast.clauses[0], false);
    assert.match(ast.diagnostics[0].message, /not (understood|applied)/, words);
  }
  for (const text of [
    'Purchases over $500 need CFO and VP approval.', 'Purchases over $500 need Director and Legal approval.',
    'Purchases over $500 need approval from Director and Legal.', 'Purchases over $500 need approval from Legal and Finance.',
    'Purchases over $500 need Director approval and Legal review.', 'Purchases over $500 need Legal or Security approval.',
    'Purchases over $500 need Finance and Legal approval.', 'Director and Legal approval is required for purchases over $500.',
  ]) {
    const ast = compile(text);
    assert.ok(ast.clauses.every((c) => c.kind === 'unparsed'), text);
  }
  assert.match(compile('Purchases over $500 need approval from Director and Legal.').diagnostics[0].message, /more than one approver/);
  assert.match(compile('Purchases over $500 need Prior approval.').diagnostics[0].message, /name an approver/);
});

test('negated named approval is not read, and patching and rendering keep working', () => {
  assert.equal(compile('Purchases over $500 do not need Legal approval.').clauses[0].kind, 'unparsed');
  const ast = compile('Purchases over $500 need Director approval.\nTravel needs Legal approval.');
  const next = patchClauseVerdict(ast, 'c1', 'NEEDS_FINANCE');
  assert.equal(next.source, 'Purchases over $500 need Finance approval.\nTravel needs Legal approval.');
  assert.equal(renderPolicyText(toggleClause(ast, 'c1', false)), 'Travel needs Legal approval.');
  const out = evaluateRequest(ast, { id: 'a', amount: 900, currency: 'USD', category: 'software' });
  assert.deepEqual([out.verdict, out.approver], ['NEEDS_VP', 'Director']);
});
