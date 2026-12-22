import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SERVER = fileURLToPath(new URL('../mcp/server.mjs', import.meta.url));

function start() {
  const child = spawn(process.execPath, [SERVER], { stdio: ['pipe', 'pipe', 'pipe'] });
  const lines = [];
  const waiting = [];
  let out = '';
  let nextId = 1;
  child.stdout.setEncoding('utf8');
  child.stderr.resume();
  child.stdout.on('data', (chunk) => {
    out += chunk;
    for (let end = out.indexOf('\n'); end !== -1; end = out.indexOf('\n')) {
      lines.push(out.slice(0, end));
      out = out.slice(end + 1);
      waiting.shift()?.();
    }
  });
  let read = 0;
  const receive = async () => {
    if (read >= lines.length) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('no response')), 10000);
        waiting.push(() => { clearTimeout(timer); resolve(); });
      });
    }
    const message = JSON.parse(lines[read++]);
    assert.equal(message.jsonrpc, '2.0');
    return message;
  };
  const write = (text) => child.stdin.write(text);
  const request = async (method, params) => {
    const id = nextId++;
    write(`${JSON.stringify({ jsonrpc: '2.0', id, method, ...(params && { params }) })}\n`);
    const reply = await receive();
    assert.equal(reply.id, id);
    return reply;
  };
  return { child, lines, receive, write, request, leftover: () => out };
}

const call = async (client, name, args) => {
  const { result } = await client.request('tools/call', { name, arguments: args });
  assert.ok(!result.isError, result.content[0].text);
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
  return result.structuredContent;
};

let client;
before(() => { client = start(); });
after(() => { client.child.kill(); });

const POLICY = 'Gift cards are always refused. Purchases over $500 need VP approval. Everything else goes to Finance.';
const REQUESTS = [
  { id: 'A-1', amount: 100, category: 'gift_cards', previousOutcome: 'NEEDS_FINANCE' },
  { id: 'A-2', amount: 900, category: 'travel', previousOutcome: 'NEEDS_FINANCE' },
  { id: 'A-3', amount: 200, category: 'travel', previousOutcome: 'NEEDS_FINANCE' },
];
const row = (id, amount, after, changed, decidingSentenceId, decidingSentence) => ({
  id, summary: null, amount, currency: 'USD', before: 'NEEDS_FINANCE', after, changed, decidingSentenceId, decidingSentence, missingFacts: [],
});

test('initialize, initialized and tools/list', async () => {
  const init = await client.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.deepEqual(init.result.capabilities, { tools: {} });
  assert.equal(init.result.serverInfo.name, 'rehearsal');
  client.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  const { result } = await client.request('tools/list'); // the next line answers this, not the notification
  assert.deepEqual(result.tools.map((t) => t.name), [
    'rehearsal_compile_policy', 'rehearsal_replay_policy', 'rehearsal_find_smallest_fix', 'rehearsal_measure_graph_impact',
    'rehearsal_rehearse_live_jira',
  ]);
  for (const t of result.tools.slice(0, 4)) {
    assert.match(t.description, /no network call and reads no Jira site/);
    assert.equal(t.inputSchema.type, 'object');
    assert.equal(t.outputSchema.type, 'object');
    assert.equal(t.annotations.readOnlyHint, true);
  }
  const other = await client.request('initialize', { protocolVersion: '1999-01-01' });
  assert.equal(other.result.protocolVersion, '2025-06-18');
});

test('compile gives clauses and what was not understood', async () => {
  const out = await call(client, 'rehearsal_compile_policy', { policyText: 'Gift cards are always refused. Be sensible.' });
  assert.deepEqual(out, {
    status: 'PARTIAL', message: '1 sentence was not understood and is left out of these results.',
    dataSource: 'caller',
    clauses: [{
      id: 'c1', sentence: 'Gift cards are always refused.', kind: 'rule', verdict: 'REFUSED',
      conditions: { amount: null, teams: [], vendorStatus: [], categories: ['gift_cards'], recurring: null, emergency: null },
      exceptions: [],
    }],
    notUnderstood: [{ id: 'c2', sentence: 'Be sensible.', reason: 'No limit, approval or duty was recognised in this sentence, so it is not applied.', suggestion: null }],
    diagnostics: [
      { code: 'UNPARSED_CLAUSE', severity: 'error', message: 'No limit, approval or duty was recognised in this sentence, so it is not applied.', clauseIds: ['c2'] },
      { code: 'MISSING_FALLBACK', severity: 'warning', message: 'No fallback such as "Everything else needs Finance approval".', clauseIds: [] },
    ],
  });
});

test('replay of caller requests gives the exact answers', async () => {
  const args = { policyText: POLICY, requests: REQUESTS };
  const out = await call(client, 'rehearsal_replay_policy', args);
  const { routing, ...figures } = out; // present once the engine returns routing lanes
  assert.deepEqual(figures, {
    status: 'COMPLETE', message: null, dataSource: 'caller', total: 3, changed: 2, amountAffectedUSD: 1000, undecided: 0, undecidedAmountUSD: 0,
    outcomes: { AUTO_APPROVED: 0, NEEDS_FINANCE: 1, NEEDS_VP: 1, REFUSED: 1, UNDECIDED: 0 },
    changesByDirection: {
      TIGHTENED: { count: 1, amount: 900 }, NEWLY_BLOCKED: { count: 1, amount: 100 }, LOOSENED: { count: 0, amount: 0 },
      UNCHANGED: { count: 1, amount: 200 }, UNRESOLVED: { count: 0, amount: 0 },
    },
    requests: [
      row('A-1', 100, 'REFUSED', true, 'c1', 'Gift cards are always refused.'),
      row('A-2', 900, 'NEEDS_VP', true, 'c2', 'Purchases over $500 need VP approval.'),
      row('A-3', 200, 'NEEDS_FINANCE', false, 'c3', 'Everything else goes to Finance.'),
    ],
    notUnderstood: [],
  });
  assert.deepEqual(await call(client, 'rehearsal_replay_policy', args), out);
});

test('replay of the bundled sample pack', async () => {
  const out = await call(client, 'rehearsal_replay_policy', { policyId: 'q1-2027' });
  const { requests, outcomes, changesByDirection, routing, ...head } = out;
  assert.deepEqual(head, {
    status: 'COMPLETE', message: null, dataSource: 'sample', pack: 'procurement', policyId: 'q1-2027', total: 48, changed: 21, amountAffectedUSD: 40621,
    undecided: 3, undecidedAmountUSD: head.undecidedAmountUSD, notUnderstood: [],
  });
  assert.equal(requests.length, 48);
  assert.equal(requests.filter((r) => r.changed).length, 21);
  assert.deepEqual(requests[0], {
    id: 'FIN-101', summary: 'Booth fee for a regional meetup', amount: 1450, currency: 'USD', before: 'NEEDS_FINANCE', after: 'AUTO_APPROVED',
    changed: true, decidingSentenceId: 'c3', decidingSentence: 'Marketing requests under $2,000 from approved vendors are auto-approved.', missingFacts: [],
  });
});

test('smallest fix', async () => {
  const args = { policyId: 'q1-2027', limit: 1 };
  const out = await call(client, 'rehearsal_find_smallest_fix', args);
  const { suggestions: [best, ...rest], ...head } = out;
  assert.deepEqual(head, {
    status: 'COMPLETE', notUnderstood: [],
    dataSource: 'sample', pack: 'procurement', policyId: 'q1-2027', goal: 'fewer_finance', testedCount: 101, before: 17,
    basis: 'Best of 101 edits tested', message: null,
  });
  assert.equal(rest.length, 0);
  const { policyText, ...fix } = best;
  assert.deepEqual(fix, {
    kind: 'threshold', sentenceId: 'c7', change: 'Change $10,000 to $8,199 in Clause 7 (Requests over $10,000 need VP approval.)',
    before: 17, after: 15, otherAnswersMoved: 0, changed: 21, undecided: 3, disabledClauseIds: [],
  });
  assert.match(policyText, /Requests over \$8,199 need VP approval\./);
  assert.deepEqual(await call(client, 'rehearsal_find_smallest_fix', args), out);
});

test('graph impact ladder', async () => {
  assert.deepEqual(await call(client, 'rehearsal_measure_graph_impact', { policyId: 'goal-backed' }), {
    status: 'COMPLETE', message: null, notUnderstood: [],
    dataSource: 'sample', pack: 'procurement', policyId: 'goal-backed', total: 48,
    steps: [
      { step: 'with_graph', undecided: 2, answersLost: 0 },
      { step: 'without_teams', undecided: 6, answersLost: 4 },
      { step: 'without_goals', undecided: 21, answersLost: 19 },
      { step: 'without_graph', undecided: 23, answersLost: 21 },
    ],
  });
});

test('ping and errors', async () => {
  assert.deepEqual((await client.request('ping')).result, {});
  assert.equal((await client.request('nope/nope')).error.code, -32601);
  assert.equal((await client.request('tools/call', { name: 'nope' })).error.code, -32602);
  const bad = [
    {}, { policyText: 5 }, { policyText: 'x'.repeat(10001) }, { policyText: 'a', extra: 1 },
    { policyText: 'a', requests: [{ amount: 1 }] }, { policyText: 'a', requests: Array.from({ length: 501 }, (_, i) => ({ id: `r${i}` })) },
  ];
  for (const args of bad.slice(1)) {
    assert.equal((await client.request('tools/call', { name: 'rehearsal_replay_policy', arguments: args })).error.code, -32602);
  }
  for (const args of [bad[0], { policyId: 'missing' }, { policyText: 'a', requests: [{ id: 'x' }, { id: 'x' }] }]) {
    const { result } = await client.request('tools/call', { name: 'rehearsal_replay_policy', arguments: args });
    assert.equal(result.isError, true);
    assert.equal(result.structuredContent, undefined);
  }
  for (const [line, code, id] of [['{oops', -32700, null], ['[]', -32600, null], ['{"id":7,"method":"ping"}', -32600, 7], ['{"jsonrpc":"2.0","id":null,"method":"ping"}', -32600, null]]) {
    client.write(`${line}\n`);
    const reply = await client.receive();
    assert.deepEqual([reply.error.code, reply.id], [code, id]);
  }
});

test('chunked input, several messages per chunk, silent notifications and clean exit', async () => {
  const own = start();
  try {
    own.write('{"jsonrpc":"2.0","id":1,"me');
    await new Promise((resolve) => setTimeout(resolve, 50));
    own.write('thod":"ping"}\n{"jsonrpc":"2.0","method":"unknown/notification"}\n{"jsonrpc":"2.0","id":2,"method":"ping"}\r\n');
    assert.equal((await own.receive()).id, 1);
    assert.equal((await own.receive()).id, 2);
    // Large output followed at once by end of input, with no final newline.
    const exited = new Promise((resolve) => own.child.on('close', resolve));
    own.child.stdin.end('{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"rehearsal_replay_policy","arguments":{"policyId":"q1-2027"}}}\n{"jsonrpc":"2.0","id":4,"method":"ping"}');
    assert.equal(await exited, 0);
    assert.deepEqual(own.lines.map((l) => JSON.parse(l).id), [1, 2, 3, 4]);
    assert.equal(own.leftover(), '');
  } finally {
    own.child.kill();
  }
});
