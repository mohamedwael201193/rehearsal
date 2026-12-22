import test from 'node:test';
import assert from 'node:assert/strict';
import { rolesModel, SHOWN } from '../web/src/features/rolesModel.js';
import { Q4_FINANCE_LEDGER, SAMPLE_POLICIES } from '../src/data/q4-finance-ledger.js';

/* Every expectation below was counted by hand from the ledger rows and the draft sentences. */
const roles = Object.fromEntries(rolesModel().map((role) => [role.id, role]));
const ids = (...numbers) => numbers.map((n) => `FIN-${n}`);

test('four roles, each with a real sentence from its own draft', () => {
  assert.deepEqual(Object.keys(roles), ['finance', 'marketing', 'support', 'legal']);
  for (const role of Object.values(roles)) {
    const policy = SAMPLE_POLICIES.find((p) => p.id === role.policyId);
    assert.ok(role.sentence && policy.text.includes(role.sentence), role.id);
    assert.ok(role.rows.length >= 1 && role.rows.length <= SHOWN, role.id);
    assert.equal(role.requestId, role.rows[0].id);
  }
});

test('finance: 26 reviews before, 17 after', () => {
  const undecided = ids(143, 144, 145);
  const before = Q4_FINANCE_LEDGER.filter((r) => r.previousOutcome === 'NEEDS_FINANCE' && !undecided.includes(r.id)).length;
  assert.equal(before, 26);
  const leave = ids(101, 103, 105, 109, 112, 121, 122, 125, 127, 129, 133, 136, 146, 147);
  const join = ids(114, 123, 128, 131, 141);
  assert.equal(before - leave.length + join.length, 17);
  assert.equal(roles.finance.figure, '26 to 17');
  assert.equal(roles.finance.count, leave.length);
  for (const row of roles.finance.rows) assert.ok(leave.includes(row.id), row.id);
});

test('marketing: 3 of its 7 requests change', () => {
  assert.equal(roles.marketing.figure, '3 of 7');
  assert.deepEqual(roles.marketing.rows.map((r) => r.id).sort(), ids(101, 125, 131));
});

test('support: 6 of its 8 requests change on the fast track', () => {
  assert.equal(roles.support.policyId, 'fast-track');
  assert.equal(roles.support.figure, '6 of 8');
  const changed = ids(103, 109, 115, 121, 133, 146);
  assert.equal(roles.support.count, changed.length);
  for (const row of roles.support.rows) assert.ok(changed.includes(row.id), row.id);
});

test('legal: 3 of 14 new or unverified vendor requests are newly refused', () => {
  assert.equal(roles.legal.figure, '3 of 14');
  assert.deepEqual(roles.legal.rows.map((r) => r.id).sort(), ids(112, 126, 133));
  assert.ok(roles.legal.rows.every((r) => r.after === 'Refused' && r.kind === 'refused'));
});

test('a missing draft drops its role instead of inventing figures', () => {
  const only = rolesModel({ policies: SAMPLE_POLICIES.filter((p) => p.id === 'fast-track') });
  assert.deepEqual(only.map((r) => r.id), ['support']);
});
