import { clausePriority } from './policy-compiler.js';

const SEVERITY = { AUTO_APPROVED: 0, NEEDS_FINANCE: 1, NEEDS_VP: 2, REFUSED: 3 };
const OUTCOMES = [...Object.keys(SEVERITY), 'UNDECIDED'];
const DIRECTIONS = ['TIGHTENED', 'NEWLY_BLOCKED', 'LOOSENED', 'UNCHANGED', 'UNRESOLVED'];
const FLIPS = new Set(['TIGHTENED', 'NEWLY_BLOCKED', 'LOOSENED']);
const FACT_ORDER = ['amount', 'currency', 'team_membership', 'goal_link', 'vendor_status', 'category', 'policy_coverage'];
const FACT_WORDS = {
  amount: 'the amount', currency: 'a US dollar amount', team_membership: "the requester's team",
  goal_link: 'whether it is linked to a goal', vendor_status: 'the vendor status', category: 'the category', policy_coverage: 'a clause that covers it',
};

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const lower = (value) => String(value).toLowerCase();
const knownTeams = (teams) => (Array.isArray(teams) && teams.length ? teams : null);
const cents = (request) => (Number.isFinite(request.amount) && request.currency === 'USD'
  ? Math.round(request.amount * 100) : 0);

function assertAst(ast, name) {
  if (!ast || !Array.isArray(ast.clauses)) throw new TypeError(`${name} must be a compiled policy with a clauses array`);
}

function assertRequest(request) {
  if (!request || typeof request.id !== 'string' || !request.id) {
    throw new TypeError('Each request must be an object with a non-empty string id');
  }
}

/* Three-valued AND over one condition set: false wins, then unknown, then true. */
function testConditions(conditions = {}, request) {
  const facts = [];
  let failed = false;
  const { amount, teams, vendorStatus, categories, recurring, emergency, goalLinked } = conditions;
  if (amount && (amount.min != null || amount.max != null)) {
    if (!Number.isFinite(request.amount)) facts.push('amount');
    else if (request.currency !== 'USD') facts.push('currency');
    else {
      const value = Math.round(request.amount * 100);
      if (amount.min != null) {
        const min = Math.round(amount.min * 100);
        if (value < min || (value === min && !amount.minInclusive)) failed = true;
      }
      if (amount.max != null) {
        const max = Math.round(amount.max * 100);
        if (value > max || (value === max && !amount.maxInclusive)) failed = true;
      }
    }
  }
  const oneOf = (allowed, actual, fact) => {
    if (!allowed?.length) return;
    if (actual === null) facts.push(fact);
    else if (!allowed.some((item) => actual.some((have) => lower(have) === lower(item)))) failed = true;
  };
  oneOf(teams, knownTeams(request.teams), 'team_membership');
  oneOf(vendorStatus, request.vendorStatus == null ? null : [request.vendorStatus], 'vendor_status');
  oneOf(categories, request.category == null ? null : [request.category], 'category');
  if (goalLinked !== null && goalLinked !== undefined) {
    if (request.goalLinked === null || request.goalLinked === undefined) facts.push('goal_link');
    else if (Boolean(request.goalLinked) !== goalLinked) failed = true;
  }
  if (recurring === true && request.recurring !== true) failed = true;
  if (emergency === true && request.emergency !== true) failed = true;
  if (failed) return { state: false, facts: [] };
  return facts.length ? { state: 'unknown', facts } : { state: true, facts: [] };
}

export function testClause(clause, request) {
  const base = testConditions(clause.conditions, request);
  if (base.state === false) return base;
  const facts = [...base.facts];
  let unknown = base.state === 'unknown';
  for (const exception of clause.exceptions ?? []) {
    const result = testConditions(exception.conditions, request);
    if (result.state === true) return { state: false, facts: [] };
    if (result.state === 'unknown') {
      unknown = true;
      facts.push(...result.facts);
    }
  }
  return { state: unknown ? 'unknown' : true, facts };
}

function evaluationOrder(ast) {
  return [...clausePriority(ast), ...ast.clauses.filter((c) => c.kind === 'fallback' && c.enabled !== false)];
}

function evaluateOrdered(order, request) {
  const unknown = [];
  const facts = new Set();
  let hit = null;
  for (const clause of order) {
    const result = testClause(clause, request);
    if (result.state === true) { hit = clause; break; }
    if (result.state === 'unknown') {
      unknown.push(clause);
      result.facts.forEach((fact) => facts.add(fact));
    }
  }
  if (hit && unknown.every((clause) => clause.verdict === hit.verdict)) {
    return {
      verdict: hit.verdict, matchedClauseId: hit.id, missingFacts: [],
      explanation: `Clause ${hit.id} gives ${hit.verdict}: "${hit.rawText}"`,
    };
  }
  if (!hit) facts.add('policy_coverage');
  const missingFacts = FACT_ORDER.filter((fact) => facts.has(fact));
  return {
    verdict: 'UNDECIDED',
    matchedClauseId: unknown[0]?.id ?? null,
    missingFacts,
    explanation: `Undecided. Missing: ${missingFacts.map((fact) => FACT_WORDS[fact]).join(', ')}.`,
  };
}

/* Workflow gate only. The gate never reads Teamwork Graph, and an issue often leaves vendor,
   category or team unstated, so the rehearsal verdict is often UNDECIDED. The gate may still block
   when the outcome is certainly a blocking one: the first clause that definitely matches is blocking,
   and every earlier clause that could still match (unknown) is blocking too. Then whichever clause
   finally decides, the transition needs an approval. Anything else stays allowed (fail-open). */
export function gateOutcome(ast, request, blocking) {
  const outcome = evaluateRequest(ast, request);
  if (blocking.has(outcome.verdict)) return { ...outcome, certain: true };
  if (outcome.verdict !== 'UNDECIDED') return { ...outcome, certain: false };
  const order = evaluationOrder(ast);
  const unknownBefore = [];
  for (const clause of order) {
    const result = testClause(clause, request);
    if (result.state === true) {
      if (blocking.has(clause.verdict) && unknownBefore.every((c) => blocking.has(c.verdict))) {
        return {
          verdict: clause.verdict, matchedClauseId: clause.id, missingFacts: outcome.missingFacts, certain: true,
          explanation: `Clause ${clause.id} gives ${clause.verdict}: "${clause.rawText}"`,
        };
      }
      return { ...outcome, certain: false };
    }
    if (result.state === 'unknown') unknownBefore.push(clause);
  }
  return { ...outcome, certain: false };
}

export function evaluateRequest(ast, request) {
  assertAst(ast, 'ast');
  assertRequest(request);
  return evaluateOrdered(evaluationOrder(ast), request);
}

function direction(before, after) {
  if (!Object.hasOwn(SEVERITY, before ?? '') || !Object.hasOwn(SEVERITY, after)) return 'UNRESOLVED';
  if (before === after) return 'UNCHANGED';
  if (after === 'REFUSED') return 'NEWLY_BLOCKED';
  return SEVERITY[after] > SEVERITY[before] ? 'TIGHTENED' : 'LOOSENED';
}

/* The team a request is counted under: one the matched clause used, else the first alphabetically. */
function countingTeam(request, clause) {
  const teams = knownTeams(request.teams);
  if (!teams) return 'Unknown';
  const sorted = [...teams].sort(compare);
  const used = (clause?.conditions?.teams ?? []).map(lower);
  return sorted.find((team) => used.includes(lower(team))) ?? sorted[0];
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function findAudienceGap(flippedRequests, requests, announcementTeam, peopleTeams, spaceTeams = null) {
  const linkedSpaces = Array.isArray(spaceTeams) && spaceTeams.length ? [...new Set(spaceTeams)] : null;
  const coveredTargets = new Set([
    ...(announcementTeam ? [lower(announcementTeam)] : []),
    ...(linkedSpaces ? linkedSpaces.map(lower) : []),
  ]);
  const gap = {
    status: 'NOT_REQUESTED',
    announcementTeam: announcementTeam || null,
    spaceTeams: linkedSpaces ?? [],
    missedTeams: [],
    missing: [],
    unknown: [],
    covered: [],
  };
  if (!coveredTargets.size) return gap;

  const ownTeams = new Map();
  for (const request of requests) {
    const id = request.requester?.accountId;
    if (!id || !knownTeams(request.teams)) continue;
    if (!ownTeams.has(id)) ownTeams.set(id, new Set());
    request.teams.forEach((team) => ownTeams.get(id).add(team));
  }

  const people = new Map();
  for (const request of flippedRequests) {
    for (const person of [request.requester, request.approver]) {
      if (person?.accountId) people.set(person.accountId, { accountId: person.accountId, displayName: person.displayName });
    }
  }

  for (const id of [...people.keys()].sort(compare)) {
    const supplied = peopleTeams && Object.hasOwn(peopleTeams, id) ? knownTeams(peopleTeams[id]) : null;
    const teams = supplied ?? (ownTeams.has(id) ? [...ownTeams.get(id)] : null);
    let bucket = gap.unknown;
    if (teams) {
      const hit = teams.some((team) => coveredTargets.has(lower(team)));
      bucket = hit ? gap.covered : gap.missing;
      if (!hit) {
        for (const team of teams) {
          if (!gap.missedTeams.includes(team)) gap.missedTeams.push(team);
        }
      }
    }
    bucket.push(people.get(id));
  }

  gap.missedTeams.sort(compare);
  if (people.size && gap.unknown.length === people.size) gap.status = 'UNKNOWN';
  else gap.status = gap.missing.length || gap.unknown.length ? 'PARTIAL' : 'COMPLETE';
  return gap;
}

export function replay({ draft, requests, baseline = null, announcementTeam = null, peopleTeams = null, spaceTeams = null } = {}) {
  assertAst(draft, 'draft');
  if (baseline !== null) assertAst(baseline, 'baseline');
  if (!Array.isArray(requests)) throw new TypeError('requests must be an array');
  requests.forEach(assertRequest);
  const sorted = [...requests].sort((a, b) => compare(a.id, b.id));
  if (sorted.some((request, i) => i && request.id === sorted[i - 1].id)) {
    throw new TypeError('Request ids must be unique');
  }

  const order = evaluationOrder(draft);
  const baselineOrder = baseline ? evaluationOrder(baseline) : null;
  const clauseById = new Map(draft.clauses.map((clause) => [clause.id, clause]));
  const clauseRows = new Map(draft.clauses
    .filter((clause) => clause.kind !== 'unparsed')
    .map((clause) => [clause.id, { clauseId: clause.id, decided: 0, flipped: 0, flippedCents: 0, undecided: 0 }]));
  const byOutcome = Object.fromEntries(OUTCOMES.map((outcome) => [outcome, 0]));
  const byDirection = Object.fromEntries(DIRECTIONS.map((name) => [name, { count: 0, cents: 0 }]));
  const teams = new Map();
  const flippedRequests = [];
  const reviewHours = [];
  const finance = { before: 0, after: 0 };
  let flippedCents = 0;
  let undecidedCents = 0;

  const traces = sorted.map((request) => {
    const outcome = evaluateOrdered(order, request);
    const previous = baselineOrder
      ? evaluateOrdered(baselineOrder, request).verdict
      : request.previousOutcome ?? null;
    const flipDirection = direction(previous, outcome.verdict);
    const flipped = FLIPS.has(flipDirection);
    const value = cents(request);
    const undecided = outcome.verdict === 'UNDECIDED';

    byOutcome[outcome.verdict] += 1;
    byDirection[flipDirection].count += 1;
    byDirection[flipDirection].cents += value;
    if (flipped) { flippedCents += value; flippedRequests.push(request); }
    if (undecided) undecidedCents += value;

    const row = clauseRows.get(outcome.matchedClauseId);
    if (row) {
      if (undecided) row.undecided += 1;
      else row.decided += 1;
      if (flipped) { row.flipped += 1; row.flippedCents += value; }
    }

    const name = countingTeam(request, clauseById.get(outcome.matchedClauseId));
    if (!teams.has(name)) {
      teams.set(name, { team: name, total: 0, flipped: 0, tightened: 0, loosened: 0, blocked: 0, undecided: 0 });
    }
    const team = teams.get(name);
    team.total += 1;
    if (flipped) team.flipped += 1;
    if (undecided) team.undecided += 1;
    if (flipDirection === 'TIGHTENED') team.tightened += value;
    if (flipDirection === 'LOOSENED') team.loosened += value;
    if (flipDirection === 'NEWLY_BLOCKED') team.blocked += value;

    if (flipDirection !== 'UNRESOLVED') {
      if (previous === 'NEEDS_FINANCE') finance.before += 1;
      if (outcome.verdict === 'NEEDS_FINANCE') finance.after += 1;
    }
    if ((request.previousOutcome === 'NEEDS_FINANCE' || request.previousOutcome === 'NEEDS_VP')
      && Number.isFinite(request.decisionHours) && request.decisionHours >= 0) {
      reviewHours.push(request.decisionHours);
    }

    return {
      requestId: request.id,
      matchedClauseId: outcome.matchedClauseId,
      previousOutcome: previous,
      rehearsedOutcome: outcome.verdict,
      flipped,
      flipDirection,
      missingFacts: outcome.missingFacts,
      resolutionProvenance: knownTeams(request.teams) ? request.teamProvenance ?? 'UNKNOWN' : 'UNKNOWN',
      explanation: outcome.explanation,
      amount: request.amount ?? null,
    };
  });

  const hoursPerReview = median(reviewHours);
  const delta = finance.after - finance.before;
  const unresolved = byDirection.UNRESOLVED.count;
  const sample = reviewHours.length
    ? `Median of ${reviewHours.length} past Finance or VP decisions with recorded hours.`
    : 'No past Finance or VP decisions with recorded hours (sample size 0).';

  return {
    traces,
    clauses: [...clauseRows.values()].map(({ flippedCents: value, ...row }) => ({ ...row, flippedAmount: value / 100 })),
    summary: {
      total: sorted.length,
      byOutcome,
      flipped: flippedRequests.length,
      flippedAmount: flippedCents / 100,
      undecided: byOutcome.UNDECIDED,
      undecidedAmount: undecidedCents / 100,
      byDirection: Object.fromEntries(DIRECTIONS.map((name) => [
        name, { count: byDirection[name].count, amount: byDirection[name].cents / 100 },
      ])),
    },
    teams: [...teams.values()]
      .sort((a, b) => (a.team === 'Unknown') - (b.team === 'Unknown') || compare(a.team, b.team))
      .map(({ tightened, loosened, blocked, ...row }) => ({
        ...row, tightenedAmount: tightened / 100, loosenedAmount: loosened / 100, blockedAmount: blocked / 100,
      })),
    finance: {
      ...finance,
      undecided: byOutcome.UNDECIDED,
      delta,
      hoursPerReview,
      estimatedHoursDelta: hoursPerReview === null ? null : Math.round(delta * hoursPerReview * 100) / 100,
      basis: `${sample} Before and after count Finance reviews only (VP reviews are not included) among ${sorted.length - unresolved} requests with both outcomes known; ${unresolved} left out.`,
    },
    audienceGap: findAudienceGap(flippedRequests, sorted, announcementTeam, peopleTeams, spaceTeams),
  };
}

/* Measures exactly how many decisions each Teamwork Graph edge settles by replaying without that edge. */
export function computeGraphImpact({ draft, requests, baseline = null, announcementTeam = null, peopleTeams = null, spaceTeams = null } = {}) {
  assertAst(draft, 'draft');
  if (!Array.isArray(requests)) throw new TypeError('requests must be an array');
  const full = replay({ draft, requests, baseline, announcementTeam, peopleTeams, spaceTeams });
  const withoutTeams = replay({
    draft,
    requests: requests.map((r) => ({ ...r, teams: null, teamProvenance: 'UNKNOWN' })),
    baseline,
    announcementTeam,
    peopleTeams: null,
    spaceTeams,
  });
  const withoutGoals = replay({
    draft,
    requests: requests.map((r) => ({ ...r, goalLinked: null, goals: [], goalProvenance: 'UNKNOWN' })),
    baseline,
    announcementTeam,
    peopleTeams,
    spaceTeams,
  });
  const teamsDecided = Math.max(0, withoutTeams.summary.undecided - full.summary.undecided);
  const goalsDecided = Math.max(0, withoutGoals.summary.undecided - full.summary.undecided);
  const withoutBoth = replay({
    draft,
    requests: requests.map((r) => ({ ...r, teams: null, teamProvenance: 'UNKNOWN', goalLinked: null, goals: [], goalProvenance: 'UNKNOWN' })),
    baseline,
    announcementTeam,
    peopleTeams: null,
    spaceTeams,
  });
  const missedTeams = full.audienceGap?.missedTeams ?? [];
  return {
    // Ablation ladder from the same engine: full graph, teams edge removed, goals edge removed, both removed.
    undecided: {
      full: full.summary.undecided,
      withoutTeams: withoutTeams.summary.undecided,
      withoutGoals: withoutGoals.summary.undecided,
      withoutGraph: withoutBoth.summary.undecided,
    },
    teams: {
      answersDecided: teamsDecided,
      undecidedWithout: withoutTeams.summary.undecided,
    },
    goals: {
      answersDecided: goalsDecided,
      undecidedWithout: withoutGoals.summary.undecided,
    },
    space: {
      linkedTeams: Array.isArray(spaceTeams) ? spaceTeams : [],
      missedTeams,
      missedCount: missedTeams.length,
    },
  };
}
