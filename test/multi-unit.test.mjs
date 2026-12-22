import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compilePolicy, patchClauseThreshold, createHistory, renderPolicyText, toggleClause } from '../src/engine/policy-compiler.js';
import { replay, evaluateRequest, computeGraphImpact } from '../src/engine/replay-engine.js';
import { createReceipt, verifyReceipt } from '../src/engine/receipt.js';
import { suggestFixes } from '../src/engine/smallest-fix.js';
import { formatThreshold, clauseThresholds } from '../src/engine/units.js';
import { Q4_FINANCE_LEDGER } from '../src/data/q4-finance-ledger.js';
import { applySampleGoalLinks } from '../src/data/sample-graph.js';
import { POLICY_PACKS, getPolicyPack, applyPackGoalLinks } from '../src/data/policy-packs.js';

const TEAMS = ['Sales', 'Operations', 'HR', 'IT'];
const compile = (text) => compilePolicy(text, { knownTeams: TEAMS });
const one = (text) => {
  const ast = compile(text);
  assert.equal(ast.clauses.length, 1, text);
  assert.equal(ast.clauses[0].kind, 'rule', text);
  return ast.clauses[0];
};
const range = (min, max, minInclusive = true, maxInclusive = true, extra = {}) => ({ min, max, minInclusive, maxInclusive, ...extra });
const req = (over) => ({ id: 'R-1', currency: 'USD', ...over });
const verdict = (text, request) => evaluateRequest(compile(text), req(request));

test('frozen: procurement ASTs, replays and receipt hashes are byte-identical to the recording', () => {
  const frozen = JSON.parse(readFileSync(new URL('./fixtures/frozen-procurement.json', import.meta.url), 'utf8'));
  assert.equal(frozen.cases.length, 24);
  for (const c of frozen.cases) {
    const requests = c.goals ? applySampleGoalLinks(Q4_FINANCE_LEDGER) : Q4_FINANCE_LEDGER;
    const ast = compilePolicy(c.text, { knownTeams: c.knownTeams });
    const result = replay({ draft: ast, requests, announcementTeam: c.announcementTeam, spaceTeams: frozen.spaceTeams });
    const label = `${c.id} ${c.variant} goals=${c.goals}`;
    assert.equal(JSON.stringify(ast), c.ast, label);
    const { routing, ...before } = result; // routing is a new key; everything recorded stays as it was
    assert.equal(JSON.stringify(before), c.replay, label);
    assert.equal(createReceipt({ ast, requests, result, timestamp: '2026-12-19T09:00:00.000Z', mode: 'sample' }).contentHash, c.contentHash, label);
  }
});

test('the six contract sentences compile to exactly these conditions', () => {
  const sales = one('Sales discounts over 15% need VP Sales approval.');
  assert.deepEqual([sales.verdict, sales.approver, sales.conditions.teams], ['NEEDS_VP', 'VP Sales', ['Sales']]);
  assert.deepEqual(sales.conditions.percent, range(15, null, false));

  const goal = one('Discounts up to 10% linked to an on-track goal are auto-approved.');
  assert.equal(goal.conditions.goalLinked, true);
  assert.deepEqual(goal.conditions.goalHealth, ['ON_TRACK']);
  assert.deepEqual(goal.conditions.percent, range(null, 10));

  assert.deepEqual(one('Leave over 10 days needs VP approval.').conditions.days, range(10, null, false));
  const pto = one('PTO up to 5 days from Operations is auto-approved.');
  assert.deepEqual([pto.conditions.days, pto.conditions.teams, pto.conditions.categories], [range(null, 5), ['Operations'], ['leave']]);
  const offsite = one('Offsites over $150 per person need Ops Lead approval.');
  assert.deepEqual([offsite.verdict, offsite.approver], ['NEEDS_FINANCE', 'Ops Lead']);
  assert.deepEqual(offsite.conditions.amount, range(150, null, false, true, { per: 'person' }));
  const euro = one('Purchases over €5,000 need CFO approval.');
  assert.deepEqual([euro.verdict, euro.approver], ['NEEDS_VP', 'CFO']);
  assert.deepEqual(euro.conditions.amount, range(5000, null, false, true, { currency: 'EUR' }));
});

test('approvers never add their words as teams, and USD rules gain no new keys', () => {
  assert.deepEqual(one('Discounts need VP Sales approval.').conditions.teams, []);
  assert.deepEqual(one('Travel needs Operations Lead approval.').conditions.teams, []);
  assert.equal(one('Travel needs Manager approval.').approver, 'Manager');
  const usd = one('Purchases over $500 need VP approval.');
  assert.equal('approver' in usd, false);
  assert.deepEqual(Object.keys(usd.conditions.amount), ['min', 'max', 'minInclusive', 'maxInclusive']);
  for (const key of ['percent', 'days', 'goalHealth']) assert.equal(key in usd.conditions, false);
});

test('what is not understood is reported, never guessed', () => {
  for (const text of [
    'Offsites over $150 per month need VP approval.', 'Purchases over ¥500 need CFO approval.',
    'Discounts over 15 percent points need VP approval.', 'Discounts over 15% or over $5,000 need VP approval.',
    'Leave over 10 business days needs VP approval.', 'Leave over 2 months needs VP approval.',
    'Purchases over 30 days need Finance approval.', 'Purchases over 15% need VP approval.',
    'Purchases over €500 dollars need CFO approval.', 'Purchases over $100 or €90 need CFO approval.',
    'Discounts not linked to an on-track goal need VP approval.', 'Discounts over 15% and offsites over $500 need VP approval.',
    'Offsites over $150/person need VP approval.', 'Purchases over $500 do not need CFO approval.',
  ]) {
    const ast = compile(text);
    assert.ok(ast.clauses.every((c) => c.kind === 'unparsed'), text);
  }
});

test('percent and amount together are both required', () => {
  const text = 'Discounts over 15% and over $5,000 need VP approval.\nEverything else goes to Finance.';
  const at = (percent, amount) => verdict(text, { category: 'discounts', percent, amount }).verdict;
  assert.equal(at(16, 6000), 'NEEDS_VP');
  assert.equal(at(16, 5000), 'NEEDS_FINANCE');
  assert.equal(at(15, 6000), 'NEEDS_FINANCE');
});

test('exact thresholds: percent, days, euros and per person', () => {
  const cases = [
    ['Discounts over 15% need VP approval.', { category: 'discounts' }, 'percent', 15, 'NEEDS_FINANCE', 15.01, 'NEEDS_VP'],
    ['Discounts at least 15% need VP approval.', { category: 'discounts' }, 'percent', 14.99, 'NEEDS_FINANCE', 15, 'NEEDS_VP'],
    ['Leave over 10 days needs VP approval.', { category: 'leave' }, 'days', 10, 'NEEDS_FINANCE', 10.5, 'NEEDS_VP'],
    ['Purchases over €5,000 need VP approval.', { currency: 'EUR' }, 'amount', 5000, 'NEEDS_FINANCE', 5000.01, 'NEEDS_VP'],
    ['Offsites over $150 per person need VP approval.', { category: 'offsites', attendees: 7 }, 'amount', 1050, 'NEEDS_FINANCE', 1050.01, 'NEEDS_VP'],
  ];
  for (const [rule, base, fact, at, before, past, after] of cases) {
    const text = `${rule}\nEverything else goes to Finance.`;
    assert.equal(verdict(text, { ...base, [fact]: at }).verdict, before, `${rule} at ${at}`);
    assert.equal(verdict(text, { ...base, [fact]: past }).verdict, after, `${rule} at ${past}`);
  }
});

test('missing facts and other currencies stay undecided, with the fact named', () => {
  const rule = (r) => `${r}\nEverything else goes to Finance.`;
  const facts = (text, request) => {
    const out = verdict(rule(text), request);
    assert.equal(out.verdict, 'UNDECIDED', text);
    return out.missingFacts;
  };
  assert.deepEqual(facts('Discounts over 15% need VP approval.', { category: 'discounts', amount: 10 }), ['percent']);
  assert.deepEqual(facts('Leave over 10 days needs VP approval.', { category: 'leave' }), ['days']);
  assert.deepEqual(facts('Offsites over $150 per person need VP approval.', { category: 'offsites', amount: 900 }), ['attendees']);
  assert.deepEqual(facts('Offsites over $150 per person need VP approval.', { category: 'offsites', amount: 900, attendees: 0 }), ['attendees']);
  assert.deepEqual(facts('Purchases over €500 need VP approval.', { amount: 900, currency: 'JPY' }), ['currency']);
  assert.match(verdict(rule('Purchases over €500 need VP approval.'), { amount: 900, currency: 'JPY' }).explanation, /euro amount/);
  assert.deepEqual(facts('Purchases over $500 need VP approval.', { amount: 900, currency: 'JPY' }), ['currency']);

  const health = 'Purchases linked to an off-track goal need VP approval.';
  assert.deepEqual(facts(health, { goalLinked: null }), ['goal_link']);
  assert.deepEqual(facts(health, { goalLinked: true, goals: [{ id: 'g', state: null }] }), ['goal_health']);
  const known = (goals, goalLinked = true) => verdict(rule(health), { goalLinked, goals }).verdict;
  assert.equal(known([{ id: 'a', state: null }, { id: 'b', state: 'OFF_TRACK' }]), 'NEEDS_VP');
  assert.equal(known([{ id: 'a', state: 'ON_TRACK' }]), 'NEEDS_FINANCE');
  assert.equal(known([], false), 'NEEDS_FINANCE');
});

test('the named approver is given only when open clauses agree on it', () => {
  const text = 'Sales purchases over $100 need CFO approval.\nPurchases over $100 need VP approval.';
  const euro = verdict(text, { amount: 500, teams: ['Sales'] });
  assert.deepEqual([euro.verdict, euro.approver], ['NEEDS_VP', 'CFO']);
  const usd = verdict(text, { amount: 500, teams: null });
  assert.equal(usd.verdict, 'NEEDS_VP');
  assert.equal('approver' in usd, false);
});

test('priority and conflict diagnostics read the new conditions', () => {
  const codes = (t) => compile(t).diagnostics.map((d) => d.code);
  assert.ok(codes('Discounts over 10% need Manager approval.\nDiscounts over 20% need VP approval.').includes('SHADOWED_CLAUSE'));
  assert.ok(codes('Discounts over 20% need VP approval.\nDiscounts under 30% are auto-approved.').includes('OVERLAPPING_RANGES'));
  assert.ok(!codes('Discounts over 20% need VP approval.\nDiscounts up to 20% are auto-approved.').includes('OVERLAPPING_RANGES'));
  assert.ok(!codes('Purchases over €100 need VP approval.\nPurchases under $50 are auto-approved.').includes('OVERLAPPING_RANGES'));
  assert.ok(!codes('Discounts linked to an on-track goal are auto-approved.\nDiscounts linked to an off-track goal need VP approval.').includes('OVERLAPPING_RANGES'));
  assert.ok(codes('Leave between 9 and 3 days needs VP approval.').includes('INVALID_RANGE'));
  const ast = compile('Discounts linked to a goal are auto-approved.\nDiscounts linked to an at-risk goal need Manager approval.');
  assert.equal(evaluateRequest(ast, req({ category: 'discounts', goalLinked: true, goals: [{ state: 'AT_RISK' }] })).matchedClauseId, 'c2');
});

test('patching, undo and rendering work with the new tokens', () => {
  const cases = [
    ['Discounts over 15% need VP approval.', 'min', 20, 'percent', 'Discounts over 20% need VP approval.'],
    ['Leave between 5 and 10 days needs VP approval.', 'min', 6, 'days', 'Leave between 6 and 10 days needs VP approval.'],
    ['Leave over 10 days needs VP approval.', 'min', 1, 'days', 'Leave over 1 day needs VP approval.'],
    ['Purchases over 5,000 EUR need CFO approval.', 'min', 6000, 'amount', 'Purchases over €6,000 need CFO approval.'],
    ['Offsites over $150 per person need Ops Lead approval.', 'min', 175, 'amount', 'Offsites over $175 per person need Ops Lead approval.'],
    ['Discounts up to 10% are auto-approved and above that need VP Sales approval.', 'min', 12, 'percent', 'Discounts up to 12% are auto-approved and above that need VP Sales approval.'],
  ];
  for (const [text, field, value, unit, expected] of cases) {
    const ast = compile(text);
    const history = createHistory(ast);
    history.push(patchClauseThreshold(ast, ast.clauses.at(-1).id, field, value, unit));
    assert.equal(history.current.source, expected);
    assert.equal(history.undo().source, text);
    assert.equal(renderPolicyText(ast), text);
  }
  const two = compile('Discounts over 15% need VP Sales approval.\nLeave over 10 days needs Manager approval.');
  assert.equal(renderPolicyText(toggleClause(two, 'c1', false)), 'Leave over 10 days needs Manager approval.');
  assert.throws(() => patchClauseThreshold(two, 'c1', 'min', 5, 'days'), TypeError);
  assert.throws(() => patchClauseThreshold(two, 'c1', 'min', 5, 'weeks'), TypeError);
});

test('shared formatting helpers', () => {
  assert.equal(formatThreshold(15, 'percent'), '15%');
  assert.equal(formatThreshold(10, 'days'), '10 days');
  assert.equal(formatThreshold(1, 'days'), '1 day');
  assert.equal(formatThreshold(5000, 'amount', { currency: 'EUR' }), '€5,000');
  assert.equal(formatThreshold(150, 'amount', { per: 'person' }), '$150 per person');
  assert.deepEqual(clauseThresholds(one('Offsites over $150 per person need VP approval.')).map((t) => [t.unit, t.field, t.value, t.label]),
    [['amount', 'min', 150, '$150 per person']]);
});

function packRun(packId, draftId) {
  const pack = getPolicyPack(packId);
  const knownTeams = [...new Set(pack.requests.flatMap((r) => r.teams ?? []))].sort();
  const requests = applyPackGoalLinks(pack.requests, packId);
  const draft = pack.policies.find((p) => p.id === draftId);
  const ast = compilePolicy(draft.text, { knownTeams });
  const input = { draft: ast, requests, announcementTeam: draft.announcementTeam, spaceTeams: pack.spaceTeams.teams };
  return { ast, requests, input, result: replay(input) };
}

test('strict leave caps: flips and dollars counted by hand from the rows', () => {
  // Worked out row by row from the sentences: VP for long leave and large access, Manager for 6 to 15 days,
  // refusals, auto-approvals, and the fallback against each past decision.
  // 412 (unverified agency, not an access request) and 421 (gift cards) stay with the manager, as before.
  const flipped = [401, 402, 403, 404, 405, 406, 408, 411, 414, 415, 416, 417, 418, 423, 424, 426, 427, 430, 441, 442, 443, 447];
  const { result } = packRun('hr-leave-access', 'hr-contractor-tight');
  assert.deepEqual(result.traces.filter((t) => t.flipped).map((t) => t.requestId), flipped.map((n) => `PPL-${n}`));
  assert.equal(result.summary.flippedAmount, 68450);
  assert.deepEqual(result.traces.filter((t) => t.rehearsedOutcome === 'UNDECIDED').map((t) => t.requestId), ['PPL-439', 'PPL-445', 'PPL-446']);
});

test('each rewritten pack reads goal health, and removing it changes answers', () => {
  for (const [packId, draftId, without] of [['sales-discounts', 'revops-goal', 11], ['travel-offsites', 'ops-goal-travel', 18], ['hr-leave-access', 'hr-goal-backed', 15]]) {
    const { input, ast, requests, result } = packRun(packId, draftId);
    const impact = computeGraphImpact(input);
    assert.equal(impact.undecided.withoutHealth, without, draftId);
    assert.deepEqual(impact.health, { answersDecided: without - result.summary.undecided, undecidedWithout: without });
    const receipt = createReceipt({ ast, requests, result, timestamp: 't', mode: 'sample' });
    const changed = requests.map((r) => ({ ...r, goals: (r.goals ?? []).map((g) => ({ ...g, state: 'AT_RISK' })) }));
    assert.equal(verifyReceipt(receipt, { ast, requests: changed, announcementTeam: input.announcementTeam }).valid, false);
  }
});

test('Sales and HR drafts use their own language, not purchasing language', () => {
  const sentences = (packId) => getPolicyPack(packId).policies.flatMap((p) => p.text.split('\n'));
  for (const s of sentences('sales-discounts')) assert.doesNotMatch(s, /vendor|gift|purchase/i);
  for (const s of sentences('hr-leave-access')) {
    assert.doesNotMatch(s, /gift|purchase/i);
    if (/vendor/i.test(s)) assert.match(s, /access/i);
    if (/leave|PTO/i.test(s)) assert.doesNotMatch(s, /vendor|\$/i);
  }
  for (const draft of getPolicyPack('hr-leave-access').policies) {
    const fallback = compilePolicy(draft.text).clauses.find((c) => c.kind === 'fallback');
    assert.deepEqual([fallback.verdict, fallback.approver], ['NEEDS_FINANCE', 'Manager']);
  }
});

test('pack facts are real values and euro money is never added to dollar totals', () => {
  const [, sales, travel, hr] = POLICY_PACKS;
  // Every discount request states its percentage, except two flat credits.
  assert.deepEqual(sales.requests.filter((r) => r.category === 'discounts' && r.percent === undefined).map((r) => r.id), ['REV-214', 'REV-241']);
  assert.ok(sales.requests.every((r) => r.category === 'discounts' || r.percent === undefined));
  assert.ok(hr.requests.every((r) => r.category === 'leave' || r.days === undefined));
  assert.equal(travel.requests.filter((r) => r.currency === 'EUR').length, 8);

  const { result, requests } = packRun('travel-offsites', 'ops-travel-q1');
  const usd = requests.filter((r) => r.currency === 'USD');
  const flippedUsd = result.traces.filter((t) => t.flipped && usd.some((r) => r.id === t.requestId)).reduce((sum, t) => sum + t.amount, 0);
  assert.equal(result.summary.flippedAmount, flippedUsd);
  assert.equal(result.summary.otherCurrencies.EUR.requests, 8);
  assert.equal('otherCurrencies' in packRun('hr-leave-access', 'hr-q1').result.summary, false);
});

test('smallest fix suggests thresholds in the right units', () => {
  const labels = (packId, draftId) => {
    const { ast, requests } = packRun(packId, draftId);
    return suggestFixes({ ast, requests, goal: 'fewer_finance', limit: 50 }).suggestions;
  };
  assert.ok(labels('sales-discounts', 'revops-q1').some((s) => s.unit === 'percent' && /Change \d+% to \d+%/.test(s.label)));
  assert.ok(labels('hr-leave-access', 'hr-contractor-tight').some((s) => s.unit === 'days' && /Change \d+ days to \d+ days/.test(s.label)));
  assert.ok(labels('travel-offsites', 'ops-travel-q1').some((s) => /per person to \$[\d,]+ per person/.test(s.label)));
  assert.ok(labels('travel-offsites', 'ops-goal-travel').some((s) => /Change €2,500 to €/.test(s.label) && s.dollarsMoved === 0));
});
