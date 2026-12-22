import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePolicyWithFailover } from '../src/llm-parser.js';

const TEXT = 'Marketing requests up to $1,000 are auto-approved.\nEverything else goes to Finance.';
const env = { GROQ_API_KEY: 'k1-secret', CEREBRAS_API_KEY: 'k2-secret', OPENROUTER_API_KEY_FREE: 'k3-secret' };
const reply = (content) => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }] }) });

test('uses Groq first and reports the route', async () => {
  const urls = [];
  const out = await parsePolicyWithFailover(TEXT, { env, fetch: async (url) => { urls.push(url); return reply(TEXT); } });
  assert.equal(out.route, 'groq-1');
  assert.equal(urls.length, 1);
  assert.match(urls[0], /groq/);
});

test('a changed number is rejected', async () => {
  const out = await parsePolicyWithFailover(TEXT, { env, fetch: async () => reply(TEXT.replace('1,000', '10,000')) });
  assert.equal(out.route, 'deterministic');
  assert.ok(out.attempts.every((a) => a.reason === 'NUMBERS_CHANGED'));
  assert.equal(out.text, TEXT);
});

test('an added or dropped team is rejected', async () => {
  for (const rewrite of [TEXT.replace('Marketing', 'Sales'), TEXT.replace('Marketing requests', 'Requests')]) {
    const out = await parsePolicyWithFailover(TEXT, { env, fetch: async () => reply(rewrite) });
    assert.equal(out.route, 'deterministic');
    assert.equal(out.attempts[0].reason, 'TEAMS_CHANGED');
  }
});

test('fails over across providers without repeating keys or error text', async () => {
  let n = 0;
  const out = await parsePolicyWithFailover(TEXT, {
    env,
    fetch: async (_url, init) => {
      n++;
      if (n === 1) return { ok: false, status: 429 };
      if (n === 2) throw new Error(`bad header ${init.headers.Authorization}`);
      return reply(TEXT);
    }
  });
  assert.equal(out.route, 'openrouter-free');
  assert.deepEqual(out.attempts.map((a) => a.reason), ['HTTP_429', 'REQUEST_FAILED']);
  assert.doesNotMatch(JSON.stringify(out), /secret/);
});

test('a slow provider times out', async () => {
  const out = await parsePolicyWithFailover(TEXT, { env: { GROQ_API_KEY: 'k' }, timeoutMs: 10, fetch: () => new Promise(() => {}) });
  assert.equal(out.route, 'deterministic');
  assert.equal(out.attempts[0].reason, 'TIMEOUT');
});

test('without keys nothing is fetched', async () => {
  const out = await parsePolicyWithFailover(TEXT, { env: {}, fetch: () => assert.fail('no call expected') });
  assert.equal(out.route, 'deterministic');
  assert.equal(out.ast.clauses.length, 2);
});
