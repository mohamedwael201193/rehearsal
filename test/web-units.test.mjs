import test from 'node:test';
import assert from 'node:assert/strict';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { clauseParts, currencyNote, largestChange, parseAmount, sliderSpec, valueWords } from '../web/src/workspace/model.js';
import { applyGraphEdges } from '../web/src/rehearsalModel.js';
import { createHandlers } from '../src/forge/handlers.js';

test('a request without a dollar amount never reads as $0', () => {
  assert.equal(valueWords({ amount: null, currency: 'USD', days: 10 }), '10 days');
  assert.equal(valueWords({ currency: 'USD', percent: 15 }), '15%');
  assert.equal(valueWords({ amount: 900, currency: 'EUR', attendees: 3 }), '€900 · 3 attendees · €300 per person');
  assert.equal(valueWords({}), 'No amount');
});

test('units are editable, named approvers and goal health are only highlighted', () => {
  const ast = compilePolicy('Discounts over 20% need VP Sales approval. Requests over €500 per person need CFO approval.', { knownTeams: [] });
  const parts = ast.clauses.flatMap(clauseParts);
  assert.deepEqual(parts.filter((p) => p.token).map((p) => p.token.type), ['percent', 'amount']);
  assert.equal(parts.filter((p) => p.fact === 'verdict').length, 2);
  assert.deepEqual(sliderSpec(15, 'percent'), { min: 0, max: 100, step: 1 });
  assert.equal(parseAmount('12 days', 'days'), 12);
  assert.equal(parseAmount('120%', 'percent'), null);
});

test('dollar notes and the largest change respect currency and days', () => {
  assert.match(currencyNote({ otherCurrencies: { EUR: { requests: 2 } } }), /US dollars only.*2 EUR requests/);
  assert.equal(currencyNote({}), null);
  const requests = [{ id: 'a', key: 'A-1', days: 3 }, { id: 'b', key: 'A-2', days: 20 }];
  assert.equal(largestChange(requests, requests.map((q) => ({ requestId: q.id, flipped: true }))).id, 'b');
});

test('sample goal links are dropped from live data once the sample switch is off', () => {
  const [row] = applyGraphEdges([{ id: 'x', goalLinked: true, goals: [{}], goalProvenance: 'DEMO_GRAPH' }]);
  assert.equal(row.goalLinked, null);
  assert.deepEqual(row.goals, []);
});

test('the space edge says not chosen, live, empty or unavailable and never borrows sample teams', async () => {
  let answer;
  const handlers = createHandlers({
    storage: { getOverrides: async () => ({}) },
    jira: { fetchRequests: async () => ({ source: 'JIRA_LIVE', fetched: 1, skipped: 0, requests: [{ id: '1', key: 'P-1', amount: 100, currency: 'USD', requester: { accountId: 'u' } }] }) },
    twg: { resolveTeams: async () => ({ byAccount: {}, status: 'empty', errors: [] }), spaceTeams: async () => answer() },
  });
  const edge = async (spaceId) => {
    const out = await handlers.runRehearsal({ payload: { text: 'Everything goes to Finance.', spaceId }, context: { accountId: 'v', cloudId: 'c' } });
    assert.equal(out.ok, true);
    return out.data.graphEdges.space;
  };
  assert.equal((await edge(undefined)).status, 'not_chosen');
  answer = () => ({ status: 'live', teams: ['Finance'] });
  assert.deepEqual((await edge('9')).linkedTeams, ['Finance']);
  answer = () => ({ status: 'empty', teams: [] });
  assert.equal((await edge('9')).status, 'empty');
  answer = () => { throw new Error('boom'); };
  const failed = await edge('9');
  assert.equal(failed.status, 'unavailable');
  assert.deepEqual(failed.linkedTeams, []);
});
