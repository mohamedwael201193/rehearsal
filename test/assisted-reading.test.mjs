// A model may propose a reading. These tests hold the rules that decide whether it is shown, and what it may never do.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkReading, sentenceKey } from '../src/engine/assisted-reading.js';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { evaluateRequest } from '../src/engine/replay-engine.js';
import { createModelReader, promptFor, proposalOf } from '../src/forge/model-reader.js';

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
    [{ actions: [quotes], exception: 'except emergencies' }, /exception is not in the sentence/],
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

test('the reader survives refusals, junk and a used-up allowance, one sentence at a time', async () => {
  const answers = {
    good: { choices: [{ message: { tool_calls: [{ function: { arguments: '{"states_rule":false,"actions":[]}' } }] } }] },
    junk: { choices: [{ message: { tool_calls: [{ function: { arguments: '{not json' } }] } }] },
    empty: {},
  };
  const read = createModelReader({ chat: async (prompt) => {
    const key = /<sentence>(\w+)</.exec(prompt.messages[1].content)[1];
    if (key === 'quota') throw new Error('Forge LLM usage quota exceeded.');
    return answers[key];
  } });
  const out = await read(['good', 'junk', 'empty', 'quota']);
  assert.deepEqual(out[0].proposal, { states_rule: false, actions: [] });
  assert.ok(out[1].reason && out[2].reason);
  assert.match(out[3].reason, /allowance/);
  assert.equal(proposalOf(null), null);
  assert.equal(promptFor('x').tool_choice.function.name, 'record_reading');
});
