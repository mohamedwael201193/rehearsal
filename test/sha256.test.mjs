import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { sha256Hex } from '../src/engine/sha256.js';
import { canonicalJson, createReceipt } from '../src/engine/receipt.js';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { replay } from '../src/engine/replay-engine.js';
import { Q4_FINANCE_LEDGER as requests, SAMPLE_POLICIES } from '../src/data/q4-finance-ledger.js';

async function same(text) {
  const node = createHash('sha256').update(text, 'utf8').digest('hex');
  const web = Buffer.from(await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(text))).toString('hex');
  assert.equal(sha256Hex(text), node);
  assert.equal(sha256Hex(text), web);
}

test('standard vectors', async () => {
  assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  for (const v of ['', 'abc', 'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq']) await same(v);
});

test('every length from 0 to 130, and 100 KB', async () => {
  for (let n = 0; n <= 130; n++) await same('a'.repeat(n));
  await same('0123456789'.repeat(10240));
});

test('Unicode, emoji and lone surrogates', async () => {
  for (const v of ['é€漢', '🎉👩‍💻', '\uD800', 'a\uDC00b', '\uDC00\uD800', '\u0000\uFFFF']) await same(v);
});

test('the full default receipt', async () => {
  const ast = compilePolicy(SAMPLE_POLICIES[0].text, { knownTeams: ['Marketing', 'Support', 'Operations'] });
  const receipt = createReceipt({ ast, requests, result: replay({ draft: ast, requests }), timestamp: 't', mode: 'ledger' });
  await same(canonicalJson(receipt));
});

test('the receipt module has no Node import', () => {
  for (const file of ['receipt.js', 'sha256.js']) {
    assert.doesNotMatch(readFileSync(new URL(`../src/engine/${file}`, import.meta.url), 'utf8'), /node:|require\(/);
  }
});
