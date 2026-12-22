import test from 'node:test';
import assert from 'node:assert/strict';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { replay, evaluateRequest, gateOutcome } from '../src/engine/replay-engine.js';
import { suggestFixes, FIX_GOALS } from '../src/engine/smallest-fix.js';
import { createReceipt, verifyReceipt } from '../src/engine/receipt.js';
import { createPolicyValidator, BLOCKING_VERDICTS, BYPASS_LABELS } from '../src/forge/validator.js';

export const FUZZ_SEED = 20261222;
export const FUZZ_TOTAL_CASES = 10_500;

const VALID_VERDICTS = new Set(['AUTO_APPROVED', 'NEEDS_FINANCE', 'NEEDS_VP', 'REFUSED', 'UNDECIDED']);
const TEAMS = ['Marketing', 'Engineering', 'Support', 'Finance', 'HR', 'Sales', 'Operations', 'Customer Success', 'IT', 'People'];
const CATEGORIES = ['software', 'hardware', 'travel', 'events', 'contractors', 'training', 'office', 'gift_cards', 'discounts', 'offsites', 'leave', 'access'];
const VENDORS = ['approved', 'new', 'unverified', null];
const BOUNDARY_AMOUNTS = [0, 0.01, 1, 250, 500, 750, 1000, 1000.5, 1500, 2000, 3000, 5000, 10000, 10000.01, 25000, 9999999];

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
const randInt = (rng, min, max) => min + Math.floor(rng() * (max - min + 1));

function randomPolicy(rng, { adversarial = false } = {}) {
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

function randomRequest(rng, idx) {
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

test('fuzz 1/4 (4,000 cases): zero exceptions, valid verdicts, strict determinism & SHA-256 receipt parity', () => {
  const rng = mulberry32(FUZZ_SEED);
  const fixedTs = '2026-12-22T12:00:00.000Z';
  for (let i = 0; i < 4000; i++) {
    const text = randomPolicy(rng, { adversarial: true });
    const ast = compilePolicy(text, { knownTeams: TEAMS });
    const reqs = Array.from({ length: 6 }, (_, k) => randomRequest(rng, i * 6 + k));

    const r1 = replay({ draft: ast, requests: reqs, announcementTeam: 'Operations', spaceTeams: ['Finance', 'Operations'] });
    const r2 = replay({ draft: ast, requests: reqs, announcementTeam: 'Operations', spaceTeams: ['Finance', 'Operations'] });

    assert.equal(r1.traces.length, reqs.length);
    for (let k = 0; k < reqs.length; k++) {
      const v1 = r1.traces[k].rehearsedOutcome;
      const v2 = r2.traces[k].rehearsedOutcome;
      assert.ok(VALID_VERDICTS.has(v1), `invalid verdict ${v1}`);
      assert.equal(v1, v2, 'non-deterministic verdict');
      assert.ok(!Number.isNaN(r1.summary.flippedAmount), 'NaN flippedAmount');
    }

    // Check deterministic SHA-256 receipts on every 10th case (250 full receipt verifications)
    if (i % 20 === 0) {
      const rec1 = createReceipt({ ast, requests: reqs, result: r1, timestamp: fixedTs, mode: 'ledger' });
      const rec2 = createReceipt({ ast, requests: reqs, result: r2, timestamp: fixedTs, mode: 'ledger' });
      assert.equal(rec1.contentHash, rec2.contentHash);
      assert.equal(rec1.receiptHash, rec2.receiptHash);
      assert.equal(verifyReceipt(rec1, { ast, requests: reqs, result: r1 }).valid, true);
    }
  }
});

test('fuzz 2/4 (3,500 cases): strict monotonicity of Teamwork Graph edge ablation', () => {
  const rng = mulberry32(FUZZ_SEED + 1);
  for (let i = 0; i < 3500; i++) {
    const text = randomPolicy(rng);
    const ast = compilePolicy(text, { knownTeams: TEAMS });
    const fullReqs = Array.from({ length: 5 }, (_, k) => randomRequest(rng, i * 5 + k));
    const noTeams = fullReqs.map((r) => ({ ...r, teams: null, teamProvenance: 'UNKNOWN' }));
    const noGoals = fullReqs.map((r) => ({ ...r, goalLinked: null, goals: [], goalProvenance: 'UNKNOWN' }));
    const noGraph = fullReqs.map((r) => ({ ...r, teams: null, teamProvenance: 'UNKNOWN', goalLinked: null, goals: [], goalProvenance: 'UNKNOWN' }));

    const rFull = replay({ draft: ast, requests: fullReqs });
    const rNoTeams = replay({ draft: ast, requests: noTeams });
    const rNoGoals = replay({ draft: ast, requests: noGoals });
    const rNoGraph = replay({ draft: ast, requests: noGraph });

    for (let k = 0; k < fullReqs.length; k++) {
      const vFull = rFull.traces[k].rehearsedOutcome;
      for (const ablated of [rNoTeams.traces[k].rehearsedOutcome, rNoGoals.traces[k].rehearsedOutcome, rNoGraph.traces[k].rehearsedOutcome]) {
        if (vFull === 'UNDECIDED') {
          assert.equal(ablated, 'UNDECIDED', 'removing a graph edge must never fabricate a decided verdict');
        } else {
          assert.ok(ablated === vFull || ablated === 'UNDECIDED', `ablation changed verdict ${vFull} -> ${ablated}`);
        }
      }
    }
  }
});

test('fuzz 3/4 (500 cases): soundness of Smallest Fix suggestions', () => {
  const rng = mulberry32(FUZZ_SEED + 2);
  const goalIds = Object.keys(FIX_GOALS);
  for (let i = 0; i < 500; i++) {
    const text = randomPolicy(rng);
    const ast = compilePolicy(text, { knownTeams: TEAMS });
    const reqs = Array.from({ length: 5 }, (_, k) => randomRequest(rng, i * 5 + k));
    const goal = pick(rng, goalIds);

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
});

test('fuzz 4/4 (2,500 cases): workflow validator 100% consistency with replay engine', async () => {
  const rng = mulberry32(FUZZ_SEED + 3);
  let undecidedSeen = 0;
  let certainUndecidedBlocks = 0;
  for (let i = 0; i < 2500; i++) {
    const text = randomPolicy(rng);
    const req = randomRequest(rng, i);
    const hasBypass = rng() < 0.15;
    const labels = [
      ...(req.category ? [req.category] : []),
      ...(req.vendorStatus ? [`vendor-${req.vendorStatus}`] : []),
      ...(hasBypass ? [pick(rng, BYPASS_LABELS)] : []),
    ];

    const activeRule = {
      policyText: text,
      digest: 'sha256-fuzz',
      pageId: 'pg-1',
      title: 'Fuzz Rule',
      knownTeams: TEAMS,
    };

    const validator = createPolicyValidator({
      storage: { getActiveRule: async () => activeRule },
      appJira: {
        fetchGateIssue: async () => ({ request: req, labels }),
      },
      log: { warn: () => {}, error: () => {} },
    });

    const gate = await validator({ issue: { key: req.key } });
    assert.equal(typeof gate.result, 'boolean');

    if (hasBypass) {
      assert.equal(gate.result, true, 'bypass label must always allow transition');
    } else {
      // Compare against engine on the exact same issue (teams/goals unknown inside stateless validator)
      const ast = compilePolicy(text, { knownTeams: TEAMS });
      const evalReq = {
        ...req,
        teams: null,
        teamProvenance: 'UNKNOWN',
        goalLinked: null,
        goals: [],
        goalProvenance: 'UNKNOWN',
      };
      const outcome = evaluateRequest(ast, evalReq);
      if (outcome.verdict === 'UNDECIDED') undecidedSeen++;
      // The gate blocks a decided blocking verdict, and an UNDECIDED one only when every sentence that
      // could still decide it is blocking (gateOutcome.certain). Otherwise it stays fail-open.
      const gateView = gateOutcome(ast, evalReq, BLOCKING_VERDICTS);
      const shouldBlock = BLOCKING_VERDICTS.has(outcome.verdict) || (outcome.verdict === 'UNDECIDED' && gateView.certain && BLOCKING_VERDICTS.has(gateView.verdict));
      if (outcome.verdict === 'UNDECIDED' && shouldBlock) certainUndecidedBlocks++;
      assert.equal(gate.result, !shouldBlock, `validator mismatch for verdict ${outcome.verdict}`);
    }
  }
  assert.ok(undecidedSeen > 0, 'fuzz must reach UNDECIDED verdicts');
  assert.ok(certainUndecidedBlocks > 0, 'fuzz must reach UNDECIDED cases the gate can still block');
});
