import test from 'node:test';
import assert from 'node:assert/strict';
import { compilePolicy, patchClauseThreshold, renderPolicyText } from '../src/engine/policy-compiler.js';
import { replay, evaluateRequest, gateOutcome } from '../src/engine/replay-engine.js';
import { suggestFixes, FIX_GOALS } from '../src/engine/smallest-fix.js';
import { createReceipt, verifyReceipt } from '../src/engine/receipt.js';
import { createPolicyValidator, BLOCKING_VERDICTS, BYPASS_LABELS } from '../src/forge/validator.js';

export const FUZZ_SEED = 20261222;
export const FUZZ_TOTAL_CASES = 23_000;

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

/* ---- New units, checked against an oracle that never reads the compiled AST. ----
   One case = one random policy evaluated on one random request: 5,000 cases. */

const APPROVE = [
  { words: 'are auto-approved', verdict: 'AUTO_APPROVED' },
  { words: 'are refused', verdict: 'REFUSED' },
  { words: 'need VP approval', verdict: 'NEEDS_VP' },
  { words: 'need Finance approval', verdict: 'NEEDS_FINANCE' },
  { words: 'need CFO approval', verdict: 'NEEDS_VP', approver: 'CFO' },
  { words: 'need VP Sales approval', verdict: 'NEEDS_VP', approver: 'VP Sales' },
  { words: 'need Manager approval', verdict: 'NEEDS_FINANCE', approver: 'Manager' },
  { words: 'need Ops Lead approval', verdict: 'NEEDS_FINANCE', approver: 'Ops Lead' },
];
const OPS = { over: (v, t) => v > t, under: (v, t) => v < t, 'up to': (v, t) => v <= t, 'at least': (v, t) => v >= t };
const HEALTH = { 'on-track': 'ON_TRACK', 'at-risk': 'AT_RISK', 'off-track': 'OFF_TRACK' };
const LIMITS = { percent: [5, 10, 15, 20], days: [3, 5, 10, 15], amount: [100, 150, 500, 5000] };

function randomRule(rng) {
  const noun = pick(rng, ['Discounts', 'Leave', 'Offsites', 'Purchases']);
  const measures = [];
  const kind = pick(rng, noun === 'Discounts' ? ['percent', 'percent', 'amount', 'both']
    : noun === 'Purchases' ? ['amount', 'none'] : ['days', 'days', 'amount']);
  const add = (unit) => {
    const m = { unit, op: pick(rng, Object.keys(OPS)), limit: pick(rng, LIMITS[unit]) };
    if (unit === 'amount') {
      m.currency = rng() < 0.3 ? 'EUR' : 'USD';
      m.per = rng() < 0.3;
    }
    measures.push(m);
  };
  if (kind === 'both') { add('percent'); add('amount'); } else if (kind !== 'none') add(kind);
  const team = rng() < 0.25 ? pick(rng, ['Sales', 'Operations']) : null;
  const health = rng() < 0.3 ? pick(rng, Object.keys(HEALTH)) : null;
  return { noun, team, health, measures, ...pick(rng, APPROVE) };
}

function sentence(rule) {
  const bounds = rule.measures.map((m) => {
    if (m.unit === 'percent') return `${m.op} ${m.limit}%`;
    if (m.unit === 'days') return `${m.op} ${m.limit} days`;
    return `${m.op} ${m.currency === 'EUR' ? '€' : '$'}${m.limit.toLocaleString('en-US')}${m.per ? ' per person' : ''}`;
  }).join(' and ');
  const goal = rule.health ? ` linked to an ${rule.health} goal` : '';
  const subject = rule.team ? `${rule.team} ${rule.noun.toLowerCase()}` : rule.noun;
  return `${subject}${bounds ? ` ${bounds}` : ''}${goal} ${rule.words}.`;
}

const CENTS = { USD: 100, EUR: 108 };
const CATEGORY_OF = { Discounts: 'discounts', Leave: 'leave', Offsites: 'offsites', Purchases: null };

/* true, false, or the list of facts that are missing. */
function oracleRule(rule, request) {
  const missing = [];
  let no = false;
  for (const m of rule.measures) {
    if (m.unit !== 'amount') {
      if (request[m.unit] === null) missing.push(m.unit);
      else if (!OPS[m.op](request[m.unit], m.limit)) no = true;
    } else if (request.amount === null) missing.push('amount');
    else if (m.per && !request.attendees) missing.push('attendees');
    // Listed currencies compare at the fixed planning rates, in whole hundredths of a dollar.
    else if (!OPS[m.op](request.amount * CENTS[request.currency], (m.per ? m.limit * request.attendees : m.limit) * CENTS[m.currency])) no = true;
  }
  if (CATEGORY_OF[rule.noun]) {
    if (request.category === null) missing.push('category');
    else if (request.category !== CATEGORY_OF[rule.noun]) no = true;
  }
  if (rule.team) {
    if (request.teams === null) missing.push('team_membership');
    else if (!request.teams.includes(rule.team)) no = true;
  }
  if (rule.health) {
    if (request.goalLinked === null) missing.push('goal_link');
    else if (!request.goalLinked) no = true;
    else if (!request.goals.some((g) => g.state === HEALTH[rule.health])) {
      if (request.goals.some((g) => g.state === null)) missing.push('goal_health');
      else no = true;
    }
  }
  if (no) return false;
  return missing.length ? missing : true;
}

function oracle(rules, request) {
  const weight = (r) => [r.team, CATEGORY_OF[r.noun], r.health, r.health].filter(Boolean).length;
  const order = rules.map((rule, index) => ({ rule, index })).sort((a, b) =>
    (b.rule.verdict === 'REFUSED') - (a.rule.verdict === 'REFUSED')
    || (a.rule.verdict === 'REFUSED' ? 0 : weight(b.rule) - weight(a.rule))
    || a.index - b.index);
  const open = [];
  const missing = new Set();
  let hit = null;
  for (const { rule } of order) {
    const state = oracleRule(rule, request);
    if (state === true) { hit = rule; break; }
    if (state !== false) { open.push(rule); state.forEach((fact) => missing.add(fact)); }
  }
  const answer = hit ?? { verdict: 'NEEDS_FINANCE' };
  if (open.some((rule) => rule.verdict !== answer.verdict)) return { verdict: 'UNDECIDED', missing: [...missing].sort() };
  const agreed = answer.approver && open.every((rule) => rule.approver === answer.approver);
  return { verdict: answer.verdict, approver: agreed ? answer.approver : undefined, missing: [] };
}

function unitRequest(rng, i) {
  const maybe = (value) => (rng() < 0.12 ? null : value);
  const around = (unit) => pick(rng, LIMITS[unit]) + pick(rng, [-1, 0, 0, 1, 0.5]);
  const attendees = rng() < 0.15 ? null : pick(rng, [1, 2, 5, 10]);
  const goalLinked = maybe(rng() < 0.7);
  return {
    id: `U-${i}`,
    amount: maybe(rng() < 0.5 ? around('amount') : around('amount') * (attendees ?? 1)),
    currency: rng() < 0.25 ? 'EUR' : 'USD',
    percent: maybe(around('percent')),
    days: maybe(around('days')),
    attendees,
    category: maybe(pick(rng, ['discounts', 'leave', 'offsites', 'travel'])),
    teams: maybe([pick(rng, ['Sales', 'Operations', 'HR'])]),
    goalLinked,
    goals: goalLinked ? [{ id: 'g', state: pick(rng, ['ON_TRACK', 'AT_RISK', 'OFF_TRACK', null]) }] : [],
  };
}

test('fuzz 5/6 (5,000 cases): percent, days, euros, per person and goal health match an independent oracle', () => {
  const rng = mulberry32(FUZZ_SEED + 4);
  const seen = new Set();
  for (let i = 0; i < 5000; i++) {
    const rules = Array.from({ length: randInt(rng, 1, 4) }, () => randomRule(rng));
    const text = [...rules.map(sentence), 'Everything else goes to Finance.'].join('\n');
    const ast = compilePolicy(text, { knownTeams: TEAMS });
    assert.equal(ast.clauses.filter((c) => c.kind === 'unparsed').length, 0, text);
    const request = unitRequest(rng, i);
    const actual = evaluateRequest(ast, request);
    const expected = oracle(rules, request);
    const context = `${text}\n${JSON.stringify(request)}`;
    assert.equal(actual.verdict, expected.verdict, context);
    assert.equal(actual.approver, expected.approver, context);
    assert.deepEqual([...actual.missingFacts].sort(), expected.missing, context);
    seen.add(expected.verdict);
    expected.missing.forEach((fact) => seen.add(fact));
  }
  for (const value of ['UNDECIDED', 'AUTO_APPROVED', 'NEEDS_VP', 'percent', 'days', 'attendees', 'goal_health', 'goal_link']) {
    assert.ok(seen.has(value), `the fuzz must reach ${value}`);
  }
});

/* ---- Pounds, weeks, hours, billing cadence and named approvers: 3,000 cases. ---- */

const SIGNERS = [
  ['Director', 'NEEDS_VP'], ['legal', 'NEEDS_FINANCE', 'Legal'], ['Security', 'NEEDS_FINANCE'], ['CEO', 'NEEDS_VP'],
  ['Head of Marketing', 'NEEDS_VP'], ['VP of Engineering', 'NEEDS_VP'], ['Procurement', 'NEEDS_FINANCE'], ['Sales Manager', 'NEEDS_FINANCE'],
];
const NONSENSE = ['Prior', 'Written', 'Full', 'Additional', 'Special', 'Software', 'Vendor Manager', '3', 'Director or Zorg', 'CFO and Zorg', 'Zorg or HR'];

test('fuzz 6/6 (3,000 cases): new units, cadence and approvers', () => {
  const rng = mulberry32(FUZZ_SEED + 5);
  for (let i = 0; i < 3000; i++) {
    const [spelled, verdict, canonical = spelled] = pick(rng, SIGNERS);
    const kind = pick(rng, ['cadence', 'weeks', 'hours', 'pounds']);
    const n = randInt(rng, 1, 40);
    const per = pick(rng, ['month', 'year']);
    const bound = {
      cadence: `Software over $${n} per ${per}`, weeks: `Leave over ${n} weeks`, hours: `Training over ${n} hours`, pounds: `Purchases over £${n}`,
    }[kind];
    const text = `${bound} need ${spelled} approval.\nEverything else goes to Finance.`;
    const ast = compilePolicy(text, { knownTeams: TEAMS });
    assert.deepEqual([ast.clauses[0].kind, ast.clauses[0].approver], ['rule', canonical], text);
    assert.equal(JSON.stringify(compilePolicy(text, { knownTeams: TEAMS })), JSON.stringify(ast), text);

    const fact = { cadence: 'cadence', weeks: 'days', hours: 'hours', pounds: 'amount' }[kind];
    const value = randInt(rng, 0, 600);
    const cadence = pick(rng, ['month', 'year', 'one-time']);
    const request = {
      id: `N-${i}`, currency: kind === 'pounds' ? 'GBP' : 'USD', amount: value, days: value, hours: value, cadence,
      category: { cadence: 'software', weeks: 'leave', hours: 'training', pounds: 'office' }[kind],
    };
    const yearly = (x, c) => (c === 'month' ? x * 12 : x);
    const over = kind === 'cadence' ? cadence !== 'one-time' && yearly(value, cadence) > yearly(n, per)
      : value > (kind === 'weeks' ? n * 7 : n);
    const known = evaluateRequest(ast, request);
    assert.equal(known.verdict, over ? verdict : 'NEEDS_FINANCE', `${text} ${JSON.stringify(request)}`);
    assert.equal(known.approver, over ? canonical : undefined);

    // Without the fact the rule turns on, only an answer both sentences share may be given.
    const without = evaluateRequest(ast, { ...request, [fact]: undefined });
    assert.equal(without.verdict, verdict === 'NEEDS_FINANCE' ? 'NEEDS_FINANCE' : 'UNDECIDED', text);
    if (verdict !== 'NEEDS_FINANCE') assert.deepEqual(without.missingFacts, [fact]);

    const bad = `${bound} need ${pick(rng, NONSENSE)} approval.`;
    const refused = compilePolicy(bad, { knownTeams: TEAMS });
    assert.ok(refused.clauses.every((c) => c.kind === 'unparsed' && !('approver' in c)), bad);
  }
});

/* ---- Spend totals and several approvers, compiler only: 1,500 cases. ---- */

test('fuzz caps (1,500 cases): totals and compound approvers compile, round-trip, and nonsense is never captured', () => {
  const rng = mulberry32(FUZZ_SEED + 6);
  const subjects = [['Team', 'team'], ['Marketing', 'team'], ['Travel', 'all'], ['Team travel', 'team'], ['Vendor', 'vendor'], ['At-risk goal', 'goal'], ['Total', 'all']];
  const periods = [['per week', 'week'], ['monthly', 'month'], ['each quarter', 'quarter'], ['per year', 'year']];
  const members = ['Finance', 'VP', 'CFO', 'Legal', 'Security', 'Procurement'];
  const junk = ['Zorg', 'Marketing', 'Prior', 'Written', 'Software'];
  for (let i = 0; i < 1500; i++) {
    const [subject, scope] = pick(rng, subjects);
    const [words, period] = pick(rng, periods);
    const names = [...members].sort(() => rng() - 0.5).slice(0, randInt(rng, 2, 3));
    const list = `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
    const limit = randInt(rng, 1, 90) * 100;
    const money = `$${limit.toLocaleString('en-US')}`;
    const text = `${subject} spend over ${money} ${words} needs ${list} approval.`;
    const ast = compilePolicy(text);
    assert.deepEqual(compilePolicy(text), ast);
    const [clause] = ast.clauses;
    assert.equal(clause.kind, 'rule', text);
    assert.deepEqual([clause.conditions.cap.min, clause.conditions.cap.period, clause.conditions.cap.scope], [limit, period, scope], text);
    assert.deepEqual(clause.approvers, names, text);
    assert.equal('approver' in clause, false);
    assert.deepEqual(compilePolicy(renderPolicyText(ast)), ast);
    const next = patchClauseThreshold(ast, 'c1', 'min', limit + 50, 'cap');
    assert.deepEqual(next.clauses[0].conditions.cap, { ...clause.conditions.cap, min: limit + 50 }, text);

    const bad = pick(rng, [
      text.replace(list, `${names[0]} and ${pick(rng, junk)}`),
      text.replace(list, `${names[0]} or ${names[1]}`),
      text.replace(words, `${words} per fortnight`),
      text.replace(money, `${(i % 90) + 1}%`),
    ]);
    assert.equal(compilePolicy(bad).clauses[0].kind, 'unparsed', bad);
  }
});

/* ---- Ordinary wording: the reading is known in advance, and one turning word must stop it. 3,000 cases. ---- */

test('fuzz reader (3,000 cases): ordinary sentences are read as written, and a turning word is never ignored', () => {
  const rng = mulberry32(FUZZ_SEED + 7);
  const roles = ['Finance Director', 'Dean', 'Department Head', 'City Manager', 'Legal', 'CFO', 'Procurement Manager'];
  const subjects = ['procurement requests', 'purchases', 'orders', 'transactions'];
  const bounds = [['over', 'min', false], ['of at least', 'min', true], ['exceeding', 'min', false], ['up to', 'max', true], ['under', 'max', false]];
  const counts = [['two', 2], ['three', 3], ['at least three', 3]];
  for (let i = 0; i < 3000; i++) {
    const amount = randInt(rng, 1, 900) * 100;
    const [word, side, inclusive] = pick(rng, bounds);
    const about = `${pick(rng, subjects)} ${word} $${amount.toLocaleString('en-US')}`;
    const [first, second] = [...roles].sort(() => rng() - 0.5);
    const join = pick(rng, ['and', 'or', null]);
    const who = join ? `${first} ${join} ${second}` : first;
    const [countWord, count] = pick(rng, counts);
    const quotes = rng() < 0.3;
    const say = (start, not, end) => (quotes
      ? `${start}${about} ${not ? 'do not require' : 'require'} ${countWord} written quotes${end}`
      : `${start}${about} must ${not ? 'not ' : ''}be approved by the ${who}${end}`);
    const text = say('All ', false, '.');
    const [clause, ...more] = compilePolicy(text).clauses;
    assert.equal(more.length, 0, text);
    assert.equal(clause.kind, quotes ? 'requirement' : 'rule', text);
    const other = side === 'min' ? 'max' : 'min';
    assert.deepEqual([clause.conditions.amount[side], clause.conditions.amount[`${side}Inclusive`], clause.conditions.amount[other]], [amount, inclusive, null], text);
    if (quotes) assert.deepEqual(clause.requires.map((r) => [r.type, r.count]), [['quotes', count]], text);
    else {
      assert.deepEqual(clause.approvers ?? [clause.approver], join ? [first, second] : [first], text);
      assert.equal(clause.approversMode, join === 'or' ? 'any' : undefined, text);
    }

    const bad = pick(rng, [
      say('Half of ', false, '.'), say('Budgets for ', false, '.'), say('All ', false, ' until June.'),
      say('All ', false, ', otherwise they are refused.'), say('The proposal that ', false, ' was rejected.'),
    ]);
    assert.ok(compilePolicy(bad).clauses.every((c) => c.kind === 'unparsed'), bad);
    // A negated sentence is unread, or kept as "not required". It never asks for or waives an approval.
    const negated = say('All ', true, '.');
    for (const c of compilePolicy(negated).clauses) {
      assert.ok(c.kind === 'unparsed' || (c.kind === 'requirement' && c.requires.every((r) => ['permission', 'conduct'].includes(r.type))), negated);
    }
  }
});
