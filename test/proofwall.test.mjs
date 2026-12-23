import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { changedRows, checks, twoRows } from '../web/src/proof/proofModel.js';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { replay } from '../src/engine/replay-engine.js';
import { Q4_FINANCE_LEDGER, SAMPLE_POLICIES } from '../src/data/q4-finance-ledger.js';

const record = { tests: { passed: 5, total: 5 }, verify: { passed: 2, total: 3 }, externalHosts: 0, runsOnAtlassian: null };

test('a check mark is only given to what passed', () => {
  const list = checks(record);
  assert.deepEqual(list.map((c) => [c.figure, c.ok]), [['5/5', true], ['2/3', false], ['Forge', true], ['0', true]]);
  assert.equal(checks({ ...record, externalHosts: 1 })[3].ok, false);
});

test('the bands hold changed requests only, split in two rows', () => {
  const draft = compilePolicy(SAMPLE_POLICIES[0].text, { knownTeams: ['Marketing', 'Support'] });
  const result = replay({ draft, requests: Q4_FINANCE_LEDGER });
  const rows = changedRows(result, Q4_FINANCE_LEDGER);
  assert.equal(rows.length, 21);
  assert.ok(rows.every((r) => r.kind !== 'same' && r.kind !== 'undecided' && r.before !== r.after));
  const [first, second] = twoRows(rows);
  assert.equal(first.length + second.length, 21);
  assert.equal(first[0].key, 'FIN-101');
});

test('every attack shown on the page is one the suite runs', async () => {
  const { attackList } = await import('../scripts/attacks.mjs');
  const names = new Set(attackList().map(([name]) => name));
  const page = readFileSync(new URL('../web/src/app/proof/Attacks.jsx', import.meta.url), 'utf8');
  const list = page.slice(page.indexOf('const EXAMPLES'), page.indexOf('];'));
  const shown = [...list.matchAll(/^\s*\['([^']+)'/gm)].map((m) => m[1]);
  assert.equal(shown.length, 7);
  for (const name of shown) assert.ok(names.has(name), name);
});
