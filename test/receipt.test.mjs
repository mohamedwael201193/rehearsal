import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalJson, sha256, createReceipt, verifyReceipt } from '../src/engine/receipt.js';
import { compilePolicy, toggleClause } from '../src/engine/policy-compiler.js';
import { replay } from '../src/engine/replay-engine.js';
import { Q4_FINANCE_LEDGER as requests, SAMPLE_POLICIES } from '../src/data/q4-finance-ledger.js';

const ast = compilePolicy(SAMPLE_POLICIES[0].text, {
  knownTeams: ['Marketing', 'Engineering', 'Support', 'HR', 'Sales', 'Operations'],
});
const result = replay({ draft: ast, requests });
const make = (extra = {}) => createReceipt({
  ast, requests, result, timestamp: '2026-12-19T00:00:00.000Z', mode: 'sample', ...extra,
});
const payload = { ast, requests };

test('canonicalJson sorts keys at every depth and keeps array order', () => {
  assert.equal(canonicalJson({ b: [{ d: 1, c: 2 }, 3, 1], a: null }), '{"a":null,"b":[{"c":2,"d":1},3,1]}');
});

test('canonicalJson drops undefined keys as JSON does', () => {
  assert.equal(canonicalJson({ a: undefined, b: [undefined] }), '{"b":[null]}');
});

test('canonicalJson rejects values JSON cannot carry', () => {
  for (const bad of [NaN, Infinity, -Infinity, () => 1, { f() {} }, [NaN], undefined, 1n]) {
    assert.throws(() => canonicalJson(bad), TypeError);
  }
});

test('canonicalJson rejects cycles but allows a repeated object', () => {
  const loop = { list: [] };
  loop.list.push(loop);
  assert.throws(() => canonicalJson(loop), /cycle/);
  const shared = { x: 1 };
  assert.equal(canonicalJson([shared, shared]), '[{"x":1},{"x":1}]');
});

test('sha256 matches the published digest of "abc"', () => {
  assert.equal(sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('a fresh receipt verifies', () => {
  assert.deepEqual(verifyReceipt(make(), payload), { valid: true, failures: [] });
});

test('timestamp changes the receipt hash but not the content hash', () => {
  const later = make({ timestamp: '2026-12-21T00:00:00.000Z' });
  assert.equal(later.contentHash, make().contentHash);
  assert.notEqual(later.receiptHash, make().receiptHash);
});

test('request order does not change any hash', () => {
  assert.deepEqual(make({ requests: [...requests].reverse() }), make());
});

for (const field of Object.keys(make())) {
  test(`editing the receipt field ${field} is detected`, () => {
    const receipt = make();
    receipt[field] = field === 'summaryCounts' ? { ...receipt.summaryCounts, flipped: 0 } : `${receipt[field]}x`;
    const verdict = verifyReceipt(receipt, payload);
    assert.equal(verdict.valid, false);
    assert.ok(verdict.failures.length > 0);
  });
}

test('an added receipt field is detected', () => {
  assert.equal(verifyReceipt({ ...make(), note: 'extra' }, payload).valid, false);
});

test('a changed team changes the dataset and team snapshot hashes', () => {
  const changed = requests.map((r, i) => (i ? r : { ...r, teams: ['HR'] }));
  const { failures } = verifyReceipt(make(), { ast, requests: changed });
  assert.ok(failures.some((f) => f.startsWith('datasetHash')));
  assert.ok(failures.some((f) => f.startsWith('twgSnapshotHash')));
});

test('a disabled clause is detected even though the text is unchanged', () => {
  const toggled = toggleClause(ast, ast.clauses[0].id, false);
  const { failures } = verifyReceipt(make(), { ast: toggled, requests });
  assert.ok(failures.some((f) => f.startsWith('astHash')));
});

test('a missing payload or receipt is reported, not thrown', () => {
  assert.equal(verifyReceipt(make(), {}).valid, false);
  assert.equal(verifyReceipt(null, payload).valid, false);
});
