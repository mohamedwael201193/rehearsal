import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compilePolicy, patchClauseThreshold, patchClauseTeam, patchClauseVerdict, toggleClause, renderPolicyText,
} from '../src/engine/policy-compiler.js';
import { evaluateRequest } from '../src/engine/replay-engine.js';
import { SAMPLE_POLICIES } from '../src/data/q4-finance-ledger.js';

const codes = (ast) => ast.diagnostics.map((d) => d.code);

test('negated approval: only when nothing else about approval is said', () => {
  for (const t of [
    'Purchases over $500 do not need Finance approval but need VP approval.',
    'Purchases over $500 do not need Finance approval, they go to the VP.',
    'Purchases never need Finance approval.',
    'Purchases over $500 do not need VP approval.',
  ]) assert.ok(compilePolicy(t).clauses.every((c) => c.kind === 'unparsed'), t);
  assert.deepEqual(compilePolicy('No approval from Finance is needed for purchases under $50.').clauses.map((c) => c.conditions.teams), [[]]);
});

test('cross-condition "or" says how to rewrite it', () => {
  const ast = compilePolicy('New vendors or purchases over $500 need Finance approval.');
  assert.match(ast.diagnostics.find((d) => d.code === 'UNPARSED_CLAUSE').message, /one sentence for each/);
});

test('every ignored line is reported; a heading naming a condition is an error', () => {
  const ast = compilePolicy('# Rules\nPurchasing rules:\nTravel goes to Finance.');
  assert.equal(codes(ast).filter((c) => c === 'IGNORED_HEADING').length, 2);
  assert.equal(codes(toggleClause(ast, 'c1')).filter((c) => c === 'IGNORED_HEADING').length, 2);
  assert.ok(codes(compilePolicy('Marketing:\nPurchases over $500 need VP approval.')).includes('UNPARSED_CLAUSE'));
});

test('render never disagrees with the enabled rules', () => {
  const ast = compilePolicy('Marketing purchases up to $500 are auto-approved and above that goes to Finance.');
  assert.throws(() => renderPolicyText(toggleClause(ast, 'c1', false)), TypeError);
  assert.equal(compilePolicy(renderPolicyText(toggleClause(ast, 'c2', false))).clauses.length, 1);
});

test('sample policies have no warnings', () => {
  for (const p of SAMPLE_POLICIES) assert.deepEqual(compilePolicy(p.text).diagnostics, [], p.id);
});

test('patching any sample token and patching back restores text and AST', () => {
  let patched = 0;
  for (const policy of SAMPLE_POLICIES) {
    const ast = compilePolicy(policy.text);
    for (const clause of ast.clauses) {
      for (const token of clause.tokens) {
        let back = null;
        if (token.type === 'amount' && !token.scope) {
          const next = patchClauseThreshold(ast, clause.id, token.field, token.value + 7);
          back = patchClauseThreshold(next, clause.id, token.field, token.value);
        } else if (token.type === 'team' && !token.scope) {
          const next = patchClauseTeam(ast, clause.id, token.value, 'Legal');
          back = patchClauseTeam(next, clause.id, 'Legal', token.value);
        } else if (token.type === 'verdict') {
          const other = clause.verdict === 'NEEDS_VP' ? 'REFUSED' : 'NEEDS_VP';
          back = patchClauseVerdict(patchClauseVerdict(ast, clause.id, other), clause.id, clause.verdict);
          // A verdict is re-written in canonical words, so only the rules must match when the wording differs.
          if (back.source !== ast.source) {
            assert.equal(back.clauses[clause.index].verdict, clause.verdict);
            continue;
          }
        } else continue;
        patched += 1;
        assert.equal(back.source, policy.text, `${policy.id} ${clause.id} ${token.type}`);
        assert.deepEqual(back, ast);
      }
    }
  }
  assert.ok(patched > 20, String(patched));
});

/* Independent oracle, written from docs/CONTRACTS.md. It only ever sees fully known requests. */
const holds = (c, r) => {
  const a = c.amount;
  if (a && a.min !== null && !(a.minInclusive ? r.amount >= a.min : r.amount > a.min)) return false;
  if (a && a.max !== null && !(a.maxInclusive ? r.amount <= a.max : r.amount < a.max)) return false;
  if (c.teams.length && !c.teams.some((t) => r.teams.includes(t))) return false;
  if (c.vendorStatus.length && !c.vendorStatus.includes(r.vendorStatus)) return false;
  if (c.categories.length && !c.categories.includes(r.category)) return false;
  if (c.recurring && !r.recurring) return false;
  return !(c.emergency && !r.emergency);
};
const rank = (c) => [c.kind === 'fallback' ? 2 : c.absolute ? 0 : 1,
  c.kind === 'fallback' || c.absolute ? 0 : -[c.conditions.teams.length, c.conditions.vendorStatus.length,
    c.conditions.categories.length, c.conditions.recurring, c.conditions.emergency].filter(Boolean).length, c.index];
const oracle = (ast, r) => {
  const sorted = [...ast.clauses].filter((c) => c.kind !== 'unparsed').sort((x, y) => {
    const [a, b] = [rank(x), rank(y)];
    return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  });
  return sorted.find((c) => holds(c.conditions, r) && !c.exceptions.some((e) => holds(e.conditions, r)))?.verdict ?? 'NONE';
};

test('replay never decides a request whose completions disagree (4,000 seeded cases)', () => {
  let seed = 12345;
  const rand = (n) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor((seed / 2 ** 32) * n); };
  const pick = (list) => list[rand(list.length)];
  const money = [100, 500, 1000, 2500];
  const sentence = () => {
    const team = pick(['', '', 'Marketing ', 'Support ', 'Sales and Support ']);
    const cat = pick(['', '', 'travel ', 'software ', 'gift card ']);
    const amount = pick(['', ` under ${'$'}${pick(money)}`, ` over ${'$'}${pick(money)}`, ` up to ${'$'}${pick(money)}`, ` of ${'$'}${pick(money)} or more`]);
    const vendor = pick(['', '', ' from new vendors', ' from approved vendors', ' from unverified vendors']);
    const except = pick(['', '', '', ' except travel', ' except new vendors', ' except over $1000', ' except Marketing']);
    const flag = pick(['', '', '', 'recurring ', 'emergency ']);
    const verdict = pick(['are auto-approved', 'need Finance approval', 'need VP approval', 'are refused']);
    return `${team}${flag}${cat}purchases${amount}${vendor} ${verdict}${except}.`;
  };
  const amounts = [0, 50, ...money.flatMap((m) => [m - 0.01, m, m + 0.01]), 99999];
  const worlds = {
    amount: amounts, teams: [['Marketing'], ['Support'], ['Sales'], ['Legal'], ['Marketing', 'Support'], ['Sales', 'Legal']],
    vendorStatus: ['approved', 'new', 'unverified'],
    category: ['software', 'hardware', 'travel', 'events', 'contractors', 'gift_cards', 'office', 'training'],
  };
  let undecidedThoughAgreeing = 0;
  let undecided = 0;
  let partial = 0;
  const cases = 4000;
  for (let i = 0; i < cases; i++) {
    const lines = Array.from({ length: 1 + rand(5) }, sentence);
    if (rand(2)) lines.push('Everything else needs Finance approval.');
    const ast = compilePolicy(lines.join('\n'));
    const request = { id: `r${i}`, currency: 'USD', recurring: !rand(4), emergency: !rand(4) };
    let completions = [{ ...request }];
    for (const [key, values] of Object.entries(worlds)) {
      const unknown = !rand(3);
      request[key] = unknown ? null : pick(values);
      if (unknown) partial += 1;
      completions = completions.flatMap((c) => (unknown ? values : [request[key]]).map((v) => ({ ...c, [key]: v })));
    }
    const got = evaluateRequest(ast, request).verdict;
    const truths = new Set(completions.map((c) => oracle(ast, c)));
    const agree = truths.size === 1 && !truths.has('NONE');
    if (got === 'UNDECIDED') {
      undecided += 1;
      if (agree) undecidedThoughAgreeing += 1;
    } else {
      assert.ok(agree && truths.has(got), `${lines.join(' ')} ${JSON.stringify(request)} got ${got}, completions ${[...truths]}`);
    }
  }
  console.log(`oracle: ${cases} cases, ${partial} unknown facts, ${undecided} undecided, ${undecidedThoughAgreeing} undecided although completions agree`);
});

test('hostile 50,000 character inputs stay fast', () => {
  const inputs = ['do not '.repeat(7200), 'doesn\'t need '.repeat(3900), 'no finance '.repeat(4600), 'per '.repeat(12500),
    '#'.repeat(50000), '# a\n'.repeat(12500), 'a:\n'.repeat(16000), 'never needs '.repeat(4200), `$${'1'.repeat(50000)}`, 'except '.repeat(7200)];
  let worst = 0;
  for (const input of inputs) {
    const start = performance.now();
    compilePolicy(input);
    worst = Math.max(worst, performance.now() - start);
  }
  console.log(`worst hostile input: ${Math.round(worst)} ms`);
  assert.ok(worst < 2000, String(worst));
});
