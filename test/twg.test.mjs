import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeKvs } from './fake-kvs.mjs';
import { createTwgClient, cacheKey, OPERATION } from '../src/forge/twg-client.js';

const body = (names, pageInfo = { hasNextPage: false, endCursor: null }) => ({
  data: { atlassianUserInTeams: { edges: names.map((n) => ({ node: { id: `t-${n}`, displayName: n } })), pageInfo } }
});
const reply = (json, status = 200) => ({ status, json: async () => json });
function graph(fn) {
  const calls = [];
  const requestTeamworkGraph = async (query, variables, operationName) => {
    calls.push({ query, variables, operationName });
    return fn(variables, calls.length);
  };
  return { calls, requestTeamworkGraph };
}
const memoryKvs = fakeKvs;

test('parses a live-shaped response and uses the named operation and user ARI', async () => {
  const g = graph(() => reply(body(['Marketing', 'Sales'])));
  const out = await createTwgClient(g).resolveTeams(['a1'], { viewerId: 'v' });
  assert.deepEqual(out.byAccount.a1, { teams: ['Marketing', 'Sales'], provenance: 'TEAMWORK_GRAPH_LIVE', reason: null });
  assert.equal(out.status, 'ok');
  assert.equal(g.calls[0].operationName, OPERATION);
  assert.deepEqual(g.calls[0].variables, { userId: 'ari:cloud:identity::user/a1', first: 25 });
});

test('no rows is unknown with NO_ROWS, never an empty team list', async () => {
  const out = await createTwgClient(graph(() => reply(body([])))).resolveTeams(['a1'], { viewerId: 'v' });
  assert.deepEqual(out.byAccount.a1, { teams: null, provenance: 'UNKNOWN', reason: 'NO_ROWS' });
  assert.equal(out.status, 'empty');
});

test('errors inside HTTP 200 discard partial data and retry exactly once', async () => {
  const g = graph(() => reply({ ...body(['Marketing']), errors: [{ message: 'User is not permitted' }] }));
  const out = await createTwgClient(g).resolveTeams(['a1'], { viewerId: 'v' });
  assert.equal(g.calls.length, 2);
  assert.equal(out.byAccount.a1.teams, null);
  assert.equal(out.byAccount.a1.reason, 'QUERY_ERROR');
  assert.equal(out.status, 'unavailable');
});

test('one failure then success recovers', async () => {
  const g = graph((_v, n) => (n === 1 ? reply({ errors: [{ message: 'flaky' }] }) : reply(body(['HR']))));
  const out = await createTwgClient(g).resolveTeams(['a1'], { viewerId: 'v' });
  assert.deepEqual(out.byAccount.a1.teams, ['HR']);
  assert.deepEqual(out.errors, []);
});

test('partial failure is reported as partial', async () => {
  const g = graph((v) => (v.userId.endsWith('/bad') ? reply({}, 500) : reply(body(['Support']))));
  const out = await createTwgClient(g).resolveTeams(['good', 'bad'], { viewerId: 'v' });
  assert.equal(out.status, 'partial');
  assert.deepEqual(out.errors.map((e) => e.accountId), ['bad']);
});

test('duplicate accounts are looked up once and at most four run at a time', async () => {
  let active = 0;
  let peak = 0;
  const g = graph(async () => {
    peak = Math.max(peak, ++active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
    return reply(body(['Ops']));
  });
  const ids = Array.from({ length: 12 }, (_, i) => `u${i}`);
  await createTwgClient(g).resolveTeams([...ids, ...ids, null], { viewerId: 'v' });
  assert.equal(g.calls.length, 12);
  assert.equal(peak, 4);
});

test('a hanging query ends at the time budget', async () => {
  const g = graph(() => new Promise(() => {}));
  const out = await createTwgClient({ ...g, budgetMs: 30 }).resolveTeams(['a', 'b', 'c', 'd', 'e'], { viewerId: 'v' });
  assert.ok(Object.values(out.byAccount).every((r) => r.reason === 'TIME_BUDGET'));
  assert.equal(g.calls.length, 4);
});

test('follows pagination', async () => {
  const g = graph((v) => reply(v.after ? body(['Two']) : body(['One'], { hasNextPage: true, endCursor: 'c1' })));
  const out = await createTwgClient(g).resolveTeams(['a'], { viewerId: 'v' });
  assert.deepEqual(out.byAccount.a.teams, ['One', 'Two']);
  assert.equal(g.calls[1].variables.after, 'c1');
});

test('successful results are cached per viewer and account', async () => {
  const kvs = memoryKvs();
  const g = graph((_v, n) => reply(body([`Team${n}`])));
  const client = createTwgClient({ ...g, kvs });
  await client.resolveTeams(['a'], { viewerId: 'viewer1' });
  const again = await client.resolveTeams(['a'], { viewerId: 'viewer1' });
  const other = await client.resolveTeams(['a'], { viewerId: 'viewer2' });
  assert.deepEqual(again.byAccount.a.teams, ['Team1']);
  assert.deepEqual(other.byAccount.a.teams, ['Team2']);
  assert.ok(kvs.map.has(cacheKey('viewer1', 'a')) && kvs.map.has(cacheKey('viewer2', 'a')));
  assert.notEqual(cacheKey('a:b', 'c'), cacheKey('a', 'b:c'));
});

test('cache survives a new client and expires after one hour', async () => {
  const kvs = memoryKvs();
  let time = 1000;
  const g = graph(() => reply(body(['X'])));
  const make = () => createTwgClient({ ...g, kvs, now: () => time });
  await make().resolveTeams(['a'], { viewerId: 'v' });
  await make().resolveTeams(['a'], { viewerId: 'v' });
  assert.equal(g.calls.length, 1);
  time += 3600001;
  await make().resolveTeams(['a'], { viewerId: 'v' });
  assert.equal(g.calls.length, 2);
});

test('empty and failed results are not cached', async () => {
  const kvs = memoryKvs();
  const g = graph((v) => (v.userId.endsWith('/e') ? reply(body([])) : reply({ errors: [{ message: 'x' }] })));
  const client = createTwgClient({ ...g, kvs });
  await client.resolveTeams(['e', 'f'], { viewerId: 'v' });
  await client.resolveTeams(['e', 'f'], { viewerId: 'v' });
  assert.equal(kvs.map.size, 0);
  assert.equal(g.calls.length, 6);
});

test('a failing cache does not fail the lookup', async () => {
  const kvs = { get: async () => { throw new Error('down'); }, set: async () => { throw new Error('down'); } };
  const out = await createTwgClient({ ...graph(() => reply(body(['A']))), kvs }).resolveTeams(['a'], { viewerId: 'v' });
  assert.deepEqual(out.byAccount.a.teams, ['A']);
});

test('manual overrides win without a network call', async () => {
  const g = graph(() => reply(body(['Graph'])));
  const out = await createTwgClient(g).resolveTeams(['a'], { viewerId: 'v', overrides: { a: { teams: ['Legal'] } } });
  assert.deepEqual(out.byAccount.a, { teams: ['Legal'], provenance: 'MANUAL_OVERRIDE', reason: null });
  assert.equal(g.calls.length, 0);
});

test('simulateEmpty never calls the graph but keeps overrides', async () => {
  const g = graph(() => reply(body(['Graph'])));
  const out = await createTwgClient(g).resolveTeams(['a', 'b'], { viewerId: 'v', simulateEmpty: true, overrides: { b: ['HR'] } });
  assert.equal(out.byAccount.a.teams, null);
  assert.equal(out.byAccount.b.provenance, 'MANUAL_OVERRIDE');
  assert.equal(out.status, 'empty');
  assert.equal(g.calls.length, 0);
});
