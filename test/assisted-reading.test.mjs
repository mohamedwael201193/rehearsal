// A model may propose a reading. These tests hold the rules that decide whether it is shown, and what it may never do.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UNSURE, checkReading, sentenceKey, settleReadings } from '../src/engine/assisted-reading.js';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { evaluateRequest } from '../src/engine/replay-engine.js';
import { MODELS, THIRD_MODEL, createModelReader, promptFor, proposalsOf } from '../src/forge/model-reader.js';

const say = (sentence, over = {}) => checkReading(sentence, { states_rule: true, actions: [], amount: null, exception: null, ...over });
const act = (type, quote, extra = {}) => ({ type, quote, who: null, count: null, ...extra });
const BIDS = 'For anything above $10,000, staff shall seek at least three written quotes before committing.';

test('a proposal that matches the words is kept as a duty', () => {
  const { body } = say(BIDS, { actions: [act('quotes', 'seek at least three written quotes', { count: 3 })], amount: { min: 10000, min_inclusive: false, max: null, max_inclusive: false } });
  assert.equal(body.kind, 'requirement');
  assert.deepEqual([body.verbatim, body.assisted, body.verdict], [true, true, null]);
  assert.equal(body.requires[0].count, 3);
  assert.equal(body.conditions.amount.min, 10000);
  assert.match(body.reading, /decides no request/);
});

test('anything the sentence does not say is dropped', () => {
  const quotes = act('quotes', 'seek at least three written quotes', { count: 3 });
  for (const [over, why] of [
    [{ actions: [act('approval', 'seek approval from the CFO')] }, /not in the sentence/],
    [{ actions: [act('purchase_order', 'seek at least three written quotes')] }, /does not show purchase order/],
    [{ actions: [act('approval', 'staff shall seek', { who: 'Chief Financial Officer' })] }, /approver is not in the sentence|does not show/],
    [{ actions: [{ ...quotes, count: 5 }] }, /number of quotes/],
    [{ actions: [quotes], amount: { min: 1000, min_inclusive: false, max: null, max_inclusive: false } }, /amount does not agree/],
    [{ actions: [quotes], amount: { min: null, max: 10000, max_inclusive: true } }, /amount does not agree/],
    [{ actions: [quotes] }, /amount in the sentence was left out/],
    [{ actions: [quotes], amount: { min: 10000, min_inclusive: false, max: null, max_inclusive: false }, exception: 'except emergencies' }, /exception is not in the sentence/],
    [{ actions: [] }, /no duty/],
    [{ actions: [act('launch', 'staff')] }, /unknown kind/],
  ]) assert.match(say(BIDS, over).dropped ?? 'kept', why, JSON.stringify(over));
  for (const junk of [null, 'yes', {}, { states_rule: 'true' }]) assert.ok(checkReading(BIDS, junk).dropped);
});

test('a description is no rule, whatever the model says', () => {
  const claim = (s) => say(s, { actions: [act('other', s)] });
  for (const s of [
    'The purchasing office is on the second floor.',
    'Contracts are concluded with suppliers who offered the best price for the required goods.',
    'Card controls are set by supervisors, as well as any additional approvals an agency may require.',
  ]) assert.deepEqual(claim(s), { notARule: true }, s);
  assert.ok(claim('Staff must keep the required forms.').body);
  assert.deepEqual(checkReading(BIDS, { states_rule: false }), { notARule: true });
});

test('a thing the sentence only mentions is not a duty', () => {
  const order = (s, quote) => say(s, { actions: [act('purchase_order', quote)] });
  assert.ok(order('A purchase order must be raised before any goods are bought.', 'A purchase order must be raised').body);
  assert.ok(order('No goods may be bought without a purchase order.', 'without a purchase order').body);
  assert.ok(order('The purchase order will be amended when quantities must change.', 'The purchase order will be amended').dropped);
  assert.deepEqual(order('Once the requisition has been authorized, it is converted to a purchase order.', 'converted to a purchase order'), { notARule: true });
  const s = 'Your supervisor must sign the form and then forward the information to the office.';
  const { body } = say(s, { actions: [act('approval', 'supervisor must sign', { who: 'Your supervisor' }), act('documentation', 'forward the information to the office')] });
  assert.deepEqual(body.requires.map((r) => r.type), ['approval']);
});

test('an amount written in words is reported, never dropped', () => {
  const [c] = compilePolicy('All staff are required to use the card for all transactions below the threshold of five thousand dollars.').clauses;
  assert.equal(c.kind, 'unparsed');
});

test('money in a currency the app does not read is reported, never dropped', () => {
  for (const s of [
    'Contracts above the value of R10 million must be approved by the Chief Financial Officer in writing.',
    'Orders above CHF 5,000 must be supported by a written justification from the department.',
  ]) assert.equal(compilePolicy(s).clauses[0].kind, 'unparsed', s);
});

test('an accepted reading is used only for its own sentence, is checked again, and decides nothing', () => {
  const text = 'Kindly loop in the finance desk to endorse every order of more than $900.\nEverything else is auto-approved.';
  const [sentence] = text.split('\n');
  assert.equal(compilePolicy(text).clauses[0].assisted, undefined);
  const good = { states_rule: true, actions: [act('approval', 'endorse every order', { who: 'finance desk' })], amount: { min: 900, min_inclusive: false, max: null, max_inclusive: false }, exception: null };
  const read = say(sentence, good);
  // The sentence needs a demand or an order; if the check refuses it, the compiler must refuse it too.
  const ast = compilePolicy(text, { readings: { [sentenceKey(sentence)]: good } });
  assert.equal(Boolean(ast.readings), Boolean(read.body));
  const ban = 'Staff must have the finance desk endorse every order of more than $900.';
  const duty = compilePolicy(`${ban}\nEverything else is auto-approved.`, { readings: { [sentenceKey(ban)]: good } });
  const request = { id: '1', amount: 5000, currency: 'USD', teams: null, goalLinked: null };
  if (duty.clauses[0].assisted) assert.equal(evaluateRequest(duty, request).verdict, 'AUTO_APPROVED');
  const forged = compilePolicy(`${ban}\nEverything else is auto-approved.`, { readings: { [sentenceKey(ban)]: { ...good, actions: [act('approval', 'the CEO approves', { who: 'CEO' })] } } });
  assert.ok(!forged.clauses[0].assisted);
});

test('a sentence the app reads itself is never handed to a model reading', () => {
  const text = 'Purchases over $5,000 need VP approval.';
  const ast = compilePolicy(text, { readings: { [sentenceKey(text)]: { states_rule: true, actions: [act('approval', 'need VP approval')], amount: null, exception: null } } });
  assert.equal(ast.clauses[0].kind, 'rule');
  assert.equal(ast.readings, undefined);
});

test('two readers have to agree; otherwise the sentence is left to a person', () => {
  const quotes = { states_rule: true, actions: [act('quotes', 'seek at least three written quotes', { count: 3 })], amount: { min: 10000, min_inclusive: false, max: null }, exception: null };
  const papers = { states_rule: true, actions: [act('documentation', 'written quotes')], amount: null, exception: null };
  const remark = { states_rule: false, actions: [], amount: null, exception: null };
  const wrong = { ...quotes, amount: { min: 1000, min_inclusive: false, max: null } };
  const own = compilePolicy(BIDS).clauses[0];
  assert.equal(settleReadings(BIDS, [quotes, quotes]).body.requires[0].count, 3);
  for (const pair of [[quotes, papers], [quotes, remark], [wrong, wrong], [quotes, { ...quotes, amount: null }], [quotes]]) assert.ok(settleReadings(BIDS, pair).unsure, JSON.stringify(pair));
  assert.deepEqual(settleReadings(BIDS, [remark, remark]), { notARule: true });
  assert.ok(settleReadings(BIDS, [quotes, remark, quotes]).body, 'a third answer can settle it');
  assert.deepEqual(settleReadings(BIDS, [quotes, remark, remark]), { notARule: true });
  assert.ok(settleReadings(BIDS, [quotes, papers, remark]).unsure);
  assert.equal(own.requires[0].type, 'quotes');
  assert.ok(settleReadings(BIDS, [papers, quotes], own).body, 'the app\'s own reader has a voice');
  assert.ok(settleReadings(BIDS, [quotes, remark], { ...own, requires: [{ type: 'other' }], conditions: { amount: null } }).unsure, 'but not when it recognised no kind');
});

test('a sentence the readers differ on is reported, and gives up the app\'s own duty too', () => {
  assert.equal(compilePolicy(BIDS).clauses[0].kind, 'requirement');
  const ast = compilePolicy(BIDS, { readings: { [sentenceKey(BIDS)]: UNSURE } });
  assert.equal(ast.clauses[0].kind, 'unparsed');
  assert.match(ast.diagnostics.find((d) => d.severity === 'error').message, /do not agree/);
  const rule = 'Purchases over $5,000 need VP approval.';
  assert.equal(compilePolicy(rule, { readings: { [sentenceKey(rule)]: UNSURE } }).clauses[0].kind, 'rule', 'a deciding rule is never touched');
});

test('limits in other currencies and written several ways are taken out for a duty, or refused', () => {
  const limit = (s, amount) => say(s, { actions: [act('other', s)], amount });
  const of = (r) => r.body?.conditions.amount && [r.body.conditions.amount.min ?? r.body.conditions.amount.max, r.body.conditions.amount.currency ?? 'USD'];
  assert.deepEqual(of(limit('Orders above R10 million must be checked.', { min: 1e7, min_inclusive: false })), [1e7, 'ZAR']);
  assert.deepEqual(of(limit('Orders must not exceed Rs. 5 lakhs.', { max: 5e5, max_inclusive: true })), [5e5, 'INR']);
  assert.deepEqual(of(limit('Orders must not exceed Rs 5,00,000.', { max: 5e5, max_inclusive: true })), [5e5, 'INR']);
  assert.deepEqual(of(limit('Orders over S$5,000 must be checked.', { min: 5000, min_inclusive: false })), [5000, 'SGD']);
  assert.deepEqual(of(limit('Orders over US$5,000 must be checked.', { min: 5000, min_inclusive: false })), [5000, 'USD']);
  const two = limit('Allowances of up to £20 for dinner and £10 for lunch may be paid.', { max: 20, max_inclusive: true });
  assert.deepEqual(of(two), [20, 'GBP']);
  assert.match(two.body.notes[0], /several limits/);
  assert.ok(limit('Orders over $5,000 and up to R900 must be checked.', { min: 5000, min_inclusive: false }).dropped);
  assert.ok(limit('Orders must not exceed $5,000.', { min: 5000, min_inclusive: false }).dropped, 'a limit is never turned around');
});

test('"other than" is shown even when no model points at it', () => {
  const s = 'If a tender other than the lowest one is accepted, the officer must record the reasons in writing.';
  assert.equal(say(s, { actions: [act('documentation', 'record the reasons in writing')] }).body.exceptions.length, 1);
});

const answer = (readings) => ({ choices: [{ message: { tool_calls: [{ function: { arguments: JSON.stringify({ readings }) } }] } }] });
const no = { states_rule: false, actions: [], amount: null, exception: null };

test('the reader survives refusals, junk, missing answers and a used-up allowance', async () => {
  const reader = (reply) => createModelReader({ chat: async (prompt) => reply(prompt) });
  const good = await reader(() => answer([{ number: 1, ...no }]))(['x']);
  assert.deepEqual(good[0].proposals, [no, no]);
  for (const reply of [() => ({}), () => ({ choices: [{ message: { tool_calls: [{ function: { arguments: '{not json' } }] } }] }), () => answer([]), () => answer([{ number: 1, ...no }, { number: 1, ...no }])]) {
    const [r] = await reader(reply)(['x']);
    assert.ok(r.reason && !r.proposals);
  }
  const [spent] = await reader(() => { throw new Error('Forge LLM usage quota exceeded.'); })(['x']);
  assert.match(spent.reason, /allowance/);
  assert.deepEqual(proposalsOf(null, 2), [null, null]);
});

test('sentences share calls, keep their order, and a third model is asked only where two differ', async () => {
  const calls = [];
  const settled = (sentence) => sentence !== 's3';
  const chat = async (prompt) => {
    const list = [...prompt.messages[1].content.matchAll(/<sentence number="(\d+)">(\w+)</g)];
    calls.push([prompt.model, list.length]);
    return answer(list.map(([, n, name]) => ({ number: Number(n), ...no, exception: name })).reverse());
  };
  const out = await createModelReader({ chat, settled })(Array.from({ length: 8 }, (_, i) => `s${i}`));
  assert.deepEqual(out.map((r) => r.proposals[0].exception), out.map((r) => r.sentence));
  assert.deepEqual(calls.map((c) => c.join(' ')).sort(), [`${THIRD_MODEL} 1`, ...MODELS.flatMap((m) => [`${m} 2`, `${m} 6`])].sort());
  assert.deepEqual(out.map((r) => r.proposals.length), [2, 2, 2, 3, 2, 2, 2, 2]);
  assert.equal(promptFor(['x'], MODELS[0]).tool_choice.function.name, 'record_readings');
});
