import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compilePolicy, clausePriority, patchClauseThreshold, patchClauseTeam, patchClauseVerdict,
  toggleClause, renderPolicyText, createHistory,
} from '../src/engine/policy-compiler.js';

const sliceOk = (ast, item, span = item) => assert.equal(ast.source.slice(span.start, span.end), item.rawText);
function compile(text, opts) {
  const ast = compilePolicy(text, opts);
  for (const c of ast.clauses) {
    sliceOk(ast, c, c.span);
    for (const t of c.tokens) sliceOk(ast, t);
    for (const x of c.exceptions) sliceOk(ast, x, x.span);
  }
  return ast;
}
const one = (text, opts) => {
  const ast = compile(text, opts);
  assert.equal(ast.clauses.length, 1, JSON.stringify(ast.clauses.map((c) => c.rawText)));
  return ast.clauses[0];
};
const codes = (ast) => ast.diagnostics.map((d) => d.code);
const range = (min, max, minInclusive = true, maxInclusive = true) => ({ min, max, minInclusive, maxInclusive });
const unparsed = (text) => {
  const ast = compile(text);
  assert.ok(ast.clauses.every((c) => c.kind === 'unparsed' && c.verdict === null), text);
  assert.ok(codes(ast).includes('UNPARSED_CLAUSE'), text);
};

test('inclusive upper bounds', () => {
  for (const p of ['up to', 'at most', 'no more than']) {
    assert.deepEqual(one(`Purchases ${p} $500 are auto-approved.`).conditions.amount, range(null, 500));
  }
  assert.deepEqual(one('Purchases <= $500 are auto-approved.').conditions.amount, range(null, 500));
  assert.deepEqual(one('Purchases of $500 or less are auto-approved.').conditions.amount, range(null, 500));
});

test('exclusive upper bounds', () => {
  for (const p of ['under', 'below', 'less than', '<']) {
    assert.deepEqual(one(`Purchases ${p} $500 are auto-approved.`).conditions.amount, range(null, 500, true, false), p);
  }
});

test('exclusive lower bounds', () => {
  for (const p of ['over', 'above', 'more than', '>']) {
    assert.deepEqual(one(`Purchases ${p} $1,000 need Finance approval.`).conditions.amount, range(1000, null, false), p);
  }
});

test('inclusive lower bounds', () => {
  for (const t of ['at least $500', '>= $500', 'of $500 or more', 'from $500']) {
    assert.deepEqual(one(`Purchases ${t} need Finance approval.`).conditions.amount, range(500, null), t);
  }
});

test('ranges include both ends', () => {
  for (const t of ['of $500-$2,500', 'of $500–$2,500', 'of $500 to $2,500', 'from $500 to $2.5k', 'between $500 and $2,500', 'between 500 and 2500']) {
    assert.deepEqual(one(`Purchases ${t} need Finance approval.`).conditions.amount, range(500, 2500), t);
  }
});

test('decimals, thousands and suffixes', () => {
  assert.equal(one('Purchases under $1,000.50 are auto-approved.').conditions.amount.max, 1000.5);
  assert.equal(one('Purchases over $2.5k need VP approval.').conditions.amount.min, 2500);
  assert.equal(one('Purchases over 750 need VP approval.').conditions.amount.min, 750);
});

test('numbers that are not money', () => {
  unparsed('Purchases over 30 days need Finance approval.');
  unparsed('Purchases within 30 days need Finance approval.');
  unparsed('Purchases of $500 need Finance approval.');
});

test('auto-approval phrasings', () => {
  for (const v of ['are auto-approved', 'need no approval', 'are pre-approved', 'do not need approval']) {
    assert.equal(one(`Purchases under $50 ${v}.`).verdict, 'AUTO_APPROVED', v);
  }
  assert.equal(one('No approval required for purchases under $50.').verdict, 'AUTO_APPROVED');
  assert.equal(one('Marketing may spend up to $500.').verdict, 'AUTO_APPROVED');
});

test('finance, VP and refusal phrasings', () => {
  for (const v of ['need Finance approval', 'require Finance review', 'go to Finance', 'must be reviewed by Finance']) {
    assert.equal(one(`Software purchases ${v}.`).verdict, 'NEEDS_FINANCE', v);
  }
  assert.equal(one('Contractors need VP approval.').verdict, 'NEEDS_VP');
  assert.equal(one('Contractors require vice president approval.').verdict, 'NEEDS_VP');
  for (const v of ['are refused', 'are not allowed', 'are prohibited', 'are not reimbursed', 'are never approved', 'are declined']) {
    const c = one(`Gift cards ${v}.`);
    assert.equal(c.verdict, 'REFUSED', v);
    assert.equal(c.absolute, true);
  }
});

test('negated verdicts are not guessed', () => {
  unparsed('Purchases under $50 are not auto-approved.');
  unparsed('Gift cards are not refused.');
  unparsed('Software does not need VP approval.');
  assert.equal(one('Software does not need Finance approval.').verdict, 'AUTO_APPROVED');
  unparsed('Software is never auto-approved.');
  unparsed('Purchases not from approved vendors need VP approval.');
});

test('unknown words are never silently dropped', () => {
  unparsed('Purchases from Mars need Finance approval.');
  unparsed('Non-Marketing purchases need Finance approval.');
  unparsed('Please be nice.');
});

test('"either" conditions are not turned into "both"', () => {
  unparsed('New vendors or purchases over $500 need Finance approval.');
  unparsed('Purchases under $100 or over $5,000 need Finance approval.');
  assert.deepEqual(one('Travel or training purchases need Finance approval.').conditions.categories, ['travel', 'training']);
});

test('team conditions and aliases', () => {
  assert.deepEqual(one('Marketing and Sales purchases need VP approval.').conditions.teams, ['Marketing', 'Sales']);
  assert.deepEqual(one('The engineering team may spend up to $900.').conditions.teams, ['Engineering']);
  assert.deepEqual(one('Human Resources purchases need VP approval.').conditions.teams, ['HR']);
  assert.deepEqual(one('Ops purchases need VP approval.').conditions.teams, ['Operations']);
  assert.deepEqual(one('People purchases need VP approval.').conditions.teams, ['People']);
  assert.deepEqual(one('IT purchases need VP approval.').conditions.teams, ['IT']);
});

test('Finance in a verdict is not a team; Finance as subject is', () => {
  assert.deepEqual(one('Software goes to Finance.').conditions.teams, []);
  assert.deepEqual(one('Finance purchases need VP approval.').conditions.teams, ['Finance']);
});

test('lower-case "people" as a noun is not a team', () => {
  const ast = compile('Requests from people who travel need Finance approval.');
  assert.ok(ast.clauses.every((c) => !c.conditions.teams.includes('People')));
});

test('known teams match longest first, case-insensitively', () => {
  const c = one('data platform team purchases need VP approval.', { knownTeams: ['Data', 'Data Platform'] });
  assert.deepEqual(c.conditions.teams, ['Data Platform']);
});

test('vendor status, without reading "approved vendor" as a verdict', () => {
  for (const [w, v] of [['new', 'new'], ['unverified', 'unverified'], ['approved', 'approved'], ['existing', 'approved']]) {
    const c = one(`Purchases from ${w} suppliers need Finance approval.`);
    assert.deepEqual(c.conditions.vendorStatus, [v]);
    assert.equal(c.verdict, 'NEEDS_FINANCE');
  }
});

test('category synonyms', () => {
  const cases = { SaaS: 'software', laptops: 'hardware', hotels: 'travel', conferences: 'events', freelancers: 'contractors', 'gift cards': 'gift_cards', 'office supplies': 'office', courses: 'training' };
  for (const [word, category] of Object.entries(cases)) {
    assert.deepEqual(one(`All ${word} purchases need Finance approval.`).conditions.categories, [category], word);
  }
});

test('recurring, subscription and emergency', () => {
  assert.equal(one('Recurring purchases need Finance approval.').conditions.recurring, true);
  const sub = one('Subscriptions need Finance approval.').conditions;
  assert.equal(sub.recurring, true);
  assert.deepEqual(sub.categories, ['software']);
  assert.equal(one('Emergency purchases under $5,000 are auto-approved.').conditions.emergency, true);
});

test('fallback phrasings', () => {
  for (const t of ['Everything else', 'All other purchases', 'Anything else']) {
    assert.equal(one(`${t} needs Finance approval.`).kind, 'fallback', t);
  }
  assert.equal(one('Otherwise, requests go to Finance.').kind, 'fallback');
  assert.equal(one('All other software purchases go to Finance.').kind, 'rule');
});

test('absolute words', () => {
  assert.equal(one('New vendors always need Finance approval.').absolute, true);
  assert.equal(one('Contractors need VP approval regardless of amount.').absolute, true);
  assert.equal(one('Contractors need VP approval.').absolute, false);
});

test('trailing exception with two alternatives', () => {
  const c = one('Purchases under $500 are auto-approved except gift cards or new vendors.');
  assert.deepEqual(c.conditions.categories, []);
  assert.equal(c.exceptions.length, 2);
  assert.deepEqual(c.exceptions[0].conditions.categories, ['gift_cards']);
  assert.deepEqual(c.exceptions[1].conditions.vendorStatus, ['new']);
  assert.match(c.exceptions[0].rawText, /^except gift cards or new vendors$/);
});

test('leading, middle and amount/team/emergency exceptions', () => {
  assert.deepEqual(one('Except for Marketing, purchases over $100 need Finance approval.').exceptions[0].conditions.teams, ['Marketing']);
  const mid = one('Purchases, other than travel, are auto-approved.');
  assert.deepEqual(mid.exceptions[0].conditions.categories, ['travel']);
  assert.equal(mid.verdict, 'AUTO_APPROVED');
  assert.deepEqual(one('Software is auto-approved unless over $900.').exceptions[0].conditions.amount, range(900, null, false));
  const em = one('Contractors need VP approval unless emergency.');
  assert.equal(em.exceptions[0].conditions.emergency, true);
  assert.equal(em.conditions.emergency, null);
});

test('an exception that is not understood blocks the clause', () => {
  unparsed('Software is auto-approved except on Tuesdays.');
});

test('two verdicts become two non-overlapping clauses', () => {
  const text = 'Marketing purchases up to $500 are auto-approved and above that goes to Finance.';
  const [a, b] = compile(text).clauses;
  assert.equal(a.rawText, 'Marketing purchases up to $500 are auto-approved');
  assert.equal(b.rawText, 'above that goes to Finance.');
  assert.ok(a.span.end <= b.span.start);
  assert.deepEqual(a.conditions.amount, range(null, 500));
  assert.deepEqual(b.conditions.amount, range(500, null, false));
  assert.deepEqual(b.conditions.teams, ['Marketing']);
  assert.equal(b.verdict, 'NEEDS_FINANCE');
});

test('two verdicts that cannot be separated are unparsed', () => {
  unparsed('Software is auto-approved needs VP approval.');
  unparsed('Travel under $100 is auto-approved, otherwise it goes to Finance.');
});

test('splitting keeps abbreviations, decimals and list markers intact', () => {
  const text = '- Purchases under $1,000.50 are auto-approved.\r\n2. Travel goes to Finance; gift cards are refused.\r\n';
  const ast = compile(text);
  assert.deepEqual(ast.clauses.map((c) => c.verdict), ['AUTO_APPROVED', 'NEEDS_FINANCE', 'REFUSED']);
  assert.equal(ast.clauses[0].span.start, 2);
  assert.equal(ast.clauses[1].span.start, text.indexOf('Travel'));
  assert.equal(ast.clauses[2].rawText, 'gift cards are refused.');
});

test('"e.g." does not split a sentence, and its example is not taken as a condition', () => {
  const text = 'Purchases under $1,000.50, e.g. laptops, are auto-approved.';
  const c = one(text);
  assert.equal(c.rawText, text);
  assert.equal(c.kind, 'unparsed');
});

test('"Q1." does not split and headings are ignored', () => {
  assert.equal(compile('Q1. travel goes to Finance.').clauses.length, 1);
  assert.equal(compile('# Rules\nPurchasing rules:\nTravel goes to Finance.').clauses.length, 1);
});

test('exact token spans', () => {
  const c = one('New vendors over $2.5k need VP approval.');
  assert.deepEqual(c.tokens.map((t) => [t.type, t.value, t.start, t.end]), [
    ['vendor', 'new', 0, 11], ['amount', 2500, 17, 22], ['verdict', 'NEEDS_VP', 23, 39],
  ]);
});

test('evaluation order: absolute, then specificity, then text, then fallback', () => {
  const ast = compile('Everything else needs Finance approval.\nSoftware is auto-approved.\nNew vendor software needs VP approval.\nGift cards are refused.');
  assert.deepEqual(clausePriority(ast).map((c) => c.id), ['c4', 'c3', 'c2', 'c1']);
});

test('UNPARSED_CLAUSE positive and negative', () => {
  assert.ok(codes(compile('Ask Sam.')).includes('UNPARSED_CLAUSE'));
  assert.ok(!codes(compile('Travel goes to Finance.')).includes('UNPARSED_CLAUSE'));
});

test('AMBIGUOUS_WORDING positive and negative', () => {
  for (const t of ['Large purchases need VP approval.', 'Software may require Finance approval.', 'Reasonable travel is auto-approved.']) {
    const ast = compile(t);
    assert.ok(codes(ast).includes('AMBIGUOUS_WORDING'), t);
    assert.equal(ast.clauses[0].kind, 'unparsed');
  }
  assert.ok(!codes(compile('Travel goes to Finance.')).includes('AMBIGUOUS_WORDING'));
});

test('MISSING_FALLBACK positive and negative', () => {
  assert.ok(codes(compile('Travel goes to Finance.')).includes('MISSING_FALLBACK'));
  assert.ok(!codes(compile('Everything else goes to Finance.')).includes('MISSING_FALLBACK'));
});

test('INVALID_RANGE positive and negative', () => {
  assert.ok(codes(compile('Purchases between $900 and $100 need VP approval.')).includes('INVALID_RANGE'));
  assert.ok(codes(compile('Purchases over $500 and under $500 need VP approval.')).includes('INVALID_RANGE'));
  assert.ok(!codes(compile('Purchases between $500 and $500 need VP approval.')).includes('INVALID_RANGE'));
});

test('SHADOWED_CLAUSE positive and negative', () => {
  const bad = compile('Purchases over $100 need Finance approval.\nPurchases over $500 need VP approval.');
  assert.deepEqual(bad.diagnostics.find((d) => d.code === 'SHADOWED_CLAUSE').clauseIds, ['c2', 'c1']);
  const good = compile('Purchases over $500 need VP approval.\nPurchases over $100 need Finance approval.');
  assert.ok(!codes(good).includes('SHADOWED_CLAUSE'));
  const excepted = compile('Purchases over $100 need Finance approval except travel.\nPurchases over $500 need VP approval.');
  assert.ok(!codes(excepted).includes('SHADOWED_CLAUSE'));
});

test('OVERLAPPING_RANGES positive and negative', () => {
  const has = (t) => codes(compile(t)).includes('OVERLAPPING_RANGES');
  assert.ok(has('Purchases under $1,000 are auto-approved.\nPurchases over $500 need Finance approval.'));
  assert.ok(!has('Purchases up to $500 are auto-approved.\nPurchases over $500 need Finance approval.'));
  assert.ok(!has('Travel under $1,000 is auto-approved.\nHardware over $500 needs Finance approval.'));
  assert.ok(!has('Purchases under $1,000 are auto-approved.\nTravel over $500 needs Finance approval.'));
});

const POLICY = 'Rules:\n- Marketing purchases up to $500 are auto-approved.\n- Purchases over $2,000 need VP approval.\n- Everything else needs Finance approval.';

test('threshold patch re-renders money and preserves other text', () => {
  const ast = compile(POLICY);
  const next = patchClauseThreshold(ast, 'c1', 'max', 1500);
  assert.equal(next.source, POLICY.replace('$500', '$1,500'));
  assert.equal(next.clauses[0].conditions.amount.max, 1500);
  assert.equal(ast.source, POLICY);
});

test('patching "above that" moves the shared boundary', () => {
  const next = patchClauseThreshold(compile('Purchases up to $500 are auto-approved and above that goes to Finance.'), 'c2', 'min', 800);
  assert.equal(next.clauses[0].conditions.amount.max, 800);
  assert.equal(next.clauses[1].conditions.amount.min, 800);
});

test('patch that inverts a range is diagnosed', () => {
  const next = patchClauseThreshold(compile('Purchases between $100 and $900 need VP approval.'), 'c1', 'min', 1000);
  assert.ok(codes(next).includes('INVALID_RANGE'));
});

test('team and verdict patches', () => {
  const ast = compile(POLICY);
  assert.deepEqual(patchClauseTeam(ast, 'c1', 'Marketing', 'sales').clauses[0].conditions.teams, ['Sales']);
  const refused = patchClauseVerdict(ast, 'c2', 'REFUSED');
  assert.match(refused.source, /over \$2,000 are refused\./);
  assert.equal(refused.clauses[1].verdict, 'REFUSED');
  for (const v of ['AUTO_APPROVED', 'NEEDS_FINANCE', 'NEEDS_VP', 'REFUSED']) {
    assert.equal(patchClauseVerdict(ast, 'c1', v).clauses[0].verdict, v);
  }
});

test('bad patch arguments throw TypeError', () => {
  const ast = compile(POLICY);
  assert.throws(() => patchClauseThreshold(ast, 'c9', 'max', 1), TypeError);
  assert.throws(() => patchClauseThreshold(ast, 'c1', 'median', 1), TypeError);
  assert.throws(() => patchClauseThreshold(ast, 'c1', 'min', 1), TypeError);
  assert.throws(() => patchClauseThreshold(ast, 'c1', 'max', NaN), TypeError);
  assert.throws(() => patchClauseTeam(ast, 'c1', 'Legal', 'Sales'), TypeError);
  assert.throws(() => patchClauseTeam(ast, 'c1', 'Marketing', 'Nobody'), TypeError);
  assert.throws(() => patchClauseVerdict(ast, 'c1', 'MAYBE'), TypeError);
  assert.throws(() => toggleClause(ast, 'zz'), TypeError);
});

test('toggle leaves text alone, updates diagnostics, survives patches', () => {
  const ast = compile(POLICY);
  const off = toggleClause(ast, 'c3');
  assert.equal(off.source, POLICY);
  assert.equal(off.clauses[2].enabled, false);
  assert.ok(codes(off).includes('MISSING_FALLBACK'));
  assert.deepEqual(clausePriority(off).map((c) => c.id), ['c1', 'c2']);
  assert.equal(patchClauseThreshold(off, 'c1', 'max', 50).clauses[2].enabled, false);
  assert.equal(toggleClause(off, 'c3', true).clauses[2].enabled, true);
});

test('renderPolicyText drops disabled clauses with their bullets', () => {
  const off = toggleClause(compile(POLICY), 'c2', false);
  assert.equal(renderPolicyText(off), POLICY.replace('- Purchases over $2,000 need VP approval.\n', ''));
  assert.equal(renderPolicyText(compile(POLICY)), POLICY);
});

test('25-step undo and redo returns identical text and AST', () => {
  const history = createHistory(compile(POLICY));
  const snapshots = [structuredClone(history.current)];
  for (let i = 1; i <= 25; i++) {
    const next = i % 5 === 0 ? toggleClause(history.current, 'c2') : patchClauseThreshold(history.current, 'c1', 'max', 500 + i);
    history.push(next);
    snapshots.push(structuredClone(next));
  }
  for (let i = 24; i >= 0; i--) assert.deepEqual(history.undo(), snapshots[i]);
  assert.equal(history.canUndo, false);
  assert.equal(history.current.source, POLICY);
  for (let i = 1; i <= 25; i++) assert.deepEqual(history.redo(), snapshots[i]);
  assert.equal(history.canRedo, false);
});

test('push after undo discards the redo branch', () => {
  const history = createHistory(compile(POLICY));
  history.push(toggleClause(history.current, 'c1'));
  history.undo();
  assert.equal(history.canRedo, true);
  history.push(toggleClause(history.current, 'c2'));
  assert.equal(history.canRedo, false);
});

test('empty and punctuation-only input', () => {
  for (const t of ['', '   \r\n\r\n', '... ;;; !!! --- •']) {
    const ast = compile(t);
    assert.deepEqual(ast.clauses, []);
    assert.deepEqual(codes(ast), ['MISSING_FALLBACK']);
  }
});

test('non-string input throws TypeError', () => {
  for (const bad of [undefined, null, 5, {}, ['a']]) assert.throws(() => compilePolicy(bad), TypeError);
  assert.throws(() => compilePolicy('x', { knownTeams: 'Sales' }), TypeError);
});

test('Unicode is kept with exact spans and not guessed', () => {
  const ast = compile('• Purchases under £500 are auto-approved.\n• Travel goes to Finance. 🚀 İstanbul rules apply.');
  assert.deepEqual(ast.clauses.map((c) => c.kind), ['rule', 'rule', 'unparsed']);
});

test('50,000 characters finish quickly', () => {
  const inputs = [
    'a'.repeat(50000), ' '.repeat(50000), '$1,000'.repeat(8000), 'over '.repeat(10000), '1,'.repeat(25000),
    'Purchases under $5 are auto-approved. '.repeat(1350), 'needs no approval and '.repeat(2300),
  ];
  const started = performance.now();
  for (const input of inputs) compilePolicy(input);
  assert.ok(performance.now() - started < 5000);
});

test('an initialism such as U.S. does not end a sentence, unless a new one clearly starts', () => {
  const texts = (t) => compilePolicy(t).clauses.map((c) => c.rawText);
  assert.equal(texts('Accounts with U.S. Bank must be approved by the Controller.').length, 1);
  assert.equal(texts('Forward the form to the D.O. business department.').length, 1);
  assert.deepEqual(texts('Purchases over $500 need approval in the U.S. All other purchases are auto-approved.').length, 2);
});
