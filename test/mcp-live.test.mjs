import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '../mcp/live.mjs';

const SERVER = fileURLToPath(new URL('../mcp/server.mjs', import.meta.url));
const MOCK = new URL('./mcp-live-mock.mjs', import.meta.url).href;
const TOKEN = 'secret-token-value';
const EMAIL = 'someone@example.test';
const SECRETS = [TOKEN, Buffer.from(`${EMAIL}:${TOKEN}`).toString('base64')];
const ENV = { JIRA_BASE_URL: 'https://example.atlassian.net', FORGE_EMAIL: EMAIL, FORGE_API_TOKEN: TOKEN };
const POLICY = 'Software over $250 needs VP approval. Everything else goes to Finance.';

/* One server process, one tools/call; returns the reply and every request the mock saw. */
async function run(args = { policyText: POLICY }, { env = ENV, mode = 'ok' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'mcp-live-'));
  const log = join(dir, 'log');
  writeFileSync(log, '');
  const child = spawn(process.execPath, ['--import', MOCK, SERVER], { env: { PATH: process.env.PATH, ...env, MOCK_MODE: mode, MOCK_LOG: log } });
  let out = '';
  let err = '';
  child.stdout.on('data', (c) => { out += c; });
  child.stderr.on('data', (c) => { err += c; });
  const closed = new Promise((resolve) => child.on('close', resolve));
  child.stdin.end(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'rehearsal_rehearse_live_jira', arguments: args } })}\n`);
  await closed;
  const calls = readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  rmSync(dir, { recursive: true });
  for (const secret of SECRETS) assert.ok(!(out + err).includes(secret), 'token leaked');
  for (const c of calls) {
    assert.ok(c.method === 'GET' || (c.method === 'POST' && c.pathname === '/rest/api/3/search/jql'), `${c.method} ${c.pathname}`);
    assert.equal(c.host, 'example.atlassian.net');
    assert.equal(c.redirect, 'manual');
  }
  const reply = JSON.parse(out);
  return { result: reply.result, error: reply.error, calls };
}

const failsWith = async (pattern, options, args) => {
  const { result, calls } = await run(args, options);
  assert.equal(result.isError, true);
  assert.equal(result.structuredContent, undefined);
  assert.match(result.content[0].text, pattern);
  return calls;
};

test('replays live issues across pages', async () => {
  const { result, calls } = await run({ policyText: POLICY, projectKey: 'PUR' });
  assert.ok(!result.isError, result.content[0].text);
  const out = result.structuredContent;
  assert.deepEqual(
    [out.dataSource, out.site, out.fetched, out.skipped, out.truncated, out.graph, out.total, out.changed, out.amountAffectedUSD, out.undecided],
    ['jira_live', 'example.atlassian.net', 5, 0, false, 'not_available_over_api_token', 5, 3, 1200, 0],
  );
  assert.deepEqual(out.requests.map((r) => [r.key, r.amount, r.before, r.after]).slice(1, 3), [
    ['PUR-2', 200, 'NEEDS_FINANCE', 'NEEDS_FINANCE'], ['PUR-3', 300, 'NEEDS_FINANCE', 'NEEDS_VP'],
  ]);
  const searches = calls.filter((c) => c.method === 'POST');
  assert.equal(searches.length, 3);
  assert.match(JSON.parse(searches[0].body).jql, /^project = "PUR" AND/);
});

test('maxIssues truncates, and teams are unknown', async () => {
  const { result } = await run({ policyText: 'Marketing purchases need VP approval.', maxIssues: 3 });
  const out = result.structuredContent;
  assert.deepEqual([out.fetched, out.truncated, out.undecided], [3, true, 3]);
});

test('unset variables name all three and send nothing', async () => {
  for (const name of Object.keys(ENV)) {
    const calls = await failsWith(/JIRA_BASE_URL, FORGE_EMAIL, FORGE_API_TOKEN/, { env: { ...ENV, [name]: '' } });
    assert.equal(calls.length, 0);
  }
});

test('only a bare https atlassian.net address is used', async () => {
  for (const url of [
    'http://example.atlassian.net', 'https://demo.example.com', 'https://atlassian.net.example.com', 'https://exampleatlassian.net',
    'https://u:p@example.atlassian.net', 'https://example.atlassian.net:443', 'https://example.atlassian.net/jira', 'https://example.atlassian.net?x=1',
    'https://example.com\\@example.atlassian.net',
  ]) {
    assert.equal((await failsWith(/JIRA_BASE_URL must look like/, { env: { ...ENV, JIRA_BASE_URL: url } })).length, 0, url);
  }
});

test('Jira failures are reported without the token', async () => {
  await failsWith(/HTTP 401/, { mode: '401' });
  await failsWith(/HTTP 429/, { mode: '429' });
  await failsWith(/did not answer in time/, { mode: 'timeout' });
  await failsWith(/could not be reached/, { mode: 'throw' });
  await failsWith(/size limit/, { mode: 'huge' });
  const calls = await failsWith(/redirect/, { mode: 'redirect' });
  assert.ok(calls.length > 0);
});

test('bad input sends nothing', async () => {
  assert.equal((await failsWith(/valid Jira project key/, {}, { policyText: POLICY, projectKey: 'A" OR project != "B' })).length, 0);
  assert.equal((await failsWith(/exactly one/, {}, {})).length, 0);
  for (const maxIssues of [0, 301]) assert.equal((await run({ policyText: POLICY, maxIssues })).error.code, -32602);
});

test('the client cannot send a write', async () => {
  const original = globalThis.fetch;
  let sent = 0;
  globalThis.fetch = async () => { sent += 1; throw new Error('sent'); };
  try {
    const { requestJira } = createClient({ origin: 'https://example.atlassian.net', authorization: 'x' });
    for (const [path, method] of [
      ['/rest/api/3/issue/bulk', 'POST'], ['/rest/api/3/issue/A-1/assignee', 'PUT'], ['/rest/api/3/issue/A-1', 'DELETE'],
      ['/rest/api/3/issue/A-1', 'patch'], ['/rest/api/3/search/jql/../../issue', 'POST'], ['https://example.com/rest/api/3/field', 'GET'],
    ]) {
      await assert.rejects(requestJira(path, { method }), /only reads/, `${method} ${path}`);
    }
    assert.equal(sent, 0);
  } finally {
    globalThis.fetch = original;
  }
});
