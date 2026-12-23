import test from 'node:test';
import assert from 'node:assert/strict';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { suggestFixes, FIX_GOALS } from '../src/engine/smallest-fix.js';

// The seeded cases shared by the fuzz tests. The same seed always gives the same policies and requests.
export const FUZZ_SEED = 20261222;
export const FUZZ_TOTAL_CASES = 23_000;

export const VALID_VERDICTS = new Set(['AUTO_APPROVED', 'NEEDS_FINANCE', 'NEEDS_VP', 'REFUSED', 'UNDECIDED']);
export const TEAMS = ['Marketing', 'Engineering', 'Support', 'Finance', 'HR', 'Sales', 'Operations', 'Customer Success', 'IT', 'People'];
const CATEGORIES = ['software', 'hardware', 'travel', 'events', 'contractors', 'training', 'office', 'gift_cards', 'discounts', 'offsites', 'leave', 'access'];
const VENDORS = ['approved', 'new', 'unverified', null];
const BOUNDARY_AMOUNTS = [0, 0.01, 1, 250, 500, 750, 1000, 1000.5, 1500, 2000, 3000, 5000, 10000, 10000.01, 25000, 9999999];

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
export const randInt = (rng, min, max) => min + Math.floor(rng() * (max - min + 1));

export function randomPolicy(rng, { adversarial = false } = {}) {
  if (adversarial && rng() < 0.25) {
    const weird = [
      '',
      '   \n\t  ',
      '# Heading only',
      'Reasonable purchases should consider approval as needed.',
      'Purchases over $0 are auto-approved.\nPurchases over $9,999,999 are refused.',
      'Gift cards are never approved. Everything else goes to Finance.',
      '??? $$$ 100% — 🔥 not a real rule!\nRequests up to $1 are auto-approved.',
      'Purchases between $100 and $500 from approved vendors are auto-approved, except Marketing requests over $400.',
      'Purchases over $1,000 not linked to a goal need VP approval.\nEverything else goes to Finance.',
    ];
    return pick(rng, weird);
  }
  const sentences = [];
  if (rng() < 0.6) sentences.push('Gift cards are always refused.');
  const n = randInt(rng, 2, 5);
  for (let i = 0; i < n; i++) {
    const amt = pick(rng, [1, 250, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000]);
    const dir = pick(rng, ['over', 'under', 'up to']);
    const team = rng() < 0.55 ? `${pick(rng, TEAMS)} ` : '';
    const cat = rng() < 0.45 ? pick(rng, ['travel', 'software', 'discounts', 'offsites', 'leave', 'access', 'requests']) : 'requests';
    const goal = rng() < 0.4 ? (rng() < 0.5 ? ' linked to a goal' : ' not linked to a goal') : '';
    const vendor = rng() < 0.45 ? ` from ${pick(rng, ['approved', 'new', 'unverified'])} vendors` : '';
    const verdict = pick(rng, ['are auto-approved.', 'need VP approval.', 'are refused.', 'go to Finance.']);
    const subject = team ? `${team}${cat}` : (cat === 'requests' ? 'Purchases' : cat[0].toUpperCase() + cat.slice(1));
    sentences.push(`${subject} ${dir} $${amt.toLocaleString('en-US')}${goal}${vendor} ${verdict}`);
  }
  sentences.push('Everything else goes to Finance.');
  return sentences.join('\n');
}

export function randomRequest(rng, idx) {
  const hasTeam = rng() < 0.8;
  const team = hasTeam ? [pick(rng, TEAMS)] : null;
  const goalKnown = rng() < 0.85;
  const goalLinked = goalKnown ? rng() < 0.6 : null;
  const amt = rng() < 0.35 ? pick(rng, BOUNDARY_AMOUNTS) : Math.round(rng() * 15000);
  return {
    id: `FZ-${idx}`,
    key: `FZ-${idx}`,
    summary: `Fuzz request ${idx}`,
    amount: amt,
    currency: 'USD',
    requester: { accountId: `fz-u-${idx % 12}`, displayName: `User ${idx % 12}` },
    approver: { accountId: 'fz-appr', displayName: 'Approver' },
    teams: team,
    teamProvenance: team ? 'DEMO_LEDGER' : 'UNKNOWN',
    goalLinked,
    goals: goalLinked ? [{ id: 'g-1', key: 'GOAL-1', name: 'Goal 1', state: pick(rng, ['ON_TRACK', 'AT_RISK', 'OFF_TRACK']) }] : [],
    goalProvenance: goalKnown ? 'DEMO_GRAPH' : 'UNKNOWN',
    vendorStatus: pick(rng, VENDORS),
    category: pick(rng, CATEGORIES),
    recurring: rng() < 0.2,
    emergency: rng() < 0.05,
    createdAt: '2026-11-15T09:00:00.000Z',
    decidedAt: '2026-11-15T18:00:00.000Z',
    decisionHours: 9,
    previousOutcome: pick(rng, ['AUTO_APPROVED', 'NEEDS_FINANCE', 'NEEDS_VP', 'REFUSED']),
    source: 'DEMO_LEDGER',
  };
}

/* The slowest part, split so that the files run side by side: together the shards check the same 500 cases. */
export const SHARDS = 4;
export const fixShard = (shard) => test(`fuzz 3, part ${shard + 1} of ${SHARDS} (125 of 500 cases): soundness of Smallest Fix suggestions`, () => {
  const rng = mulberry32(FUZZ_SEED + 2);
  let checked = 0;
  const goalIds = Object.keys(FIX_GOALS);
  for (let i = 0; i < 500; i++) {
    const text = randomPolicy(rng);
    const ast = compilePolicy(text, { knownTeams: TEAMS });
    const reqs = Array.from({ length: 5 }, (_, k) => randomRequest(rng, i * 5 + k));
    const goal = pick(rng, goalIds);
    // Every shard draws the same 500 cases and checks its own quarter of them.
    if (i % SHARDS !== shard) continue;
    checked += 1;

    const out = suggestFixes({ ast, requests: reqs, goal, knownTeams: TEAMS, limit: 3 });
    assert.ok(Array.isArray(out.suggestions));
    for (const s of out.suggestions) {
      assert.ok(s.goalAfter <= s.goalBefore, `fix worsened goal: ${s.goalBefore} -> ${s.goalAfter}`);
      assert.ok(s.goalDelta >= 0, 'negative goalDelta');
      // Re-compiling nextText must succeed without throwing and keep whole-dollar thresholds
      const recompiled = compilePolicy(s.nextText, { knownTeams: TEAMS });
      assert.ok(recompiled.clauses.length > 0);
      if (s.kind === 'threshold') {
        const patchedClause = s.nextAst.clauses.find((c) => c.id === s.clauseId);
        for (const tok of (patchedClause?.tokens ?? []).filter((t) => t.type === 'amount' && t.scope !== 'exception')) {
          assert.ok(Number.isInteger(tok.value), `non-whole-dollar threshold suggested: ${tok.value}`);
        }
      }
    }
  }
  assert.equal(checked, 500 / SHARDS);
});
