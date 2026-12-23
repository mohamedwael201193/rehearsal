import { clausePriority } from './policy-compiler.js';
import { buildPeriodSpend } from './period-spend.js';
import { fxPair, fxScale, fxUsed } from './fx.js';
import { testOpenScope, openScopeRows } from './open-scope.js';

const SEVERITY = { AUTO_APPROVED: 0, NEEDS_FINANCE: 1, NEEDS_VP: 2, REFUSED: 3 };
const OUTCOMES = [...Object.keys(SEVERITY), 'UNDECIDED'];
const DIRECTIONS = ['TIGHTENED', 'NEWLY_BLOCKED', 'LOOSENED', 'UNCHANGED', 'UNRESOLVED'];
const FLIPS = new Set(['TIGHTENED', 'NEWLY_BLOCKED', 'LOOSENED']);
const FACT_ORDER = ['amount', 'currency', 'cadence', 'percent', 'days', 'hours', 'attendees', 'team_membership', 'goal_link', 'goal_health', 'vendor_status', 'category', 'scope', 'vendor', 'requester', 'created_at', 'period_spend', 'policy_coverage'];
const FACT_WORDS = {
  amount: 'the amount', currency: 'a US dollar amount', team_membership: "the requester's team",
  percent: 'the discount percentage', days: 'the number of days', hours: 'the number of hours', cadence: 'whether it is billed monthly, yearly or once', attendees: 'the number of attendees',
  goal_link: 'whether it is linked to a goal', goal_health: "the linked goal's health", vendor_status: 'the vendor status', category: 'the category', scope: 'what the purchase is for', vendor: 'the vendor name', requester: 'who asked', created_at: 'when it was requested', period_spend: 'the total spent in the period', policy_coverage: 'a clause that covers it',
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

/* Is `value` outside the bounds? Both are compared at `scale` to avoid floating point noise. */
function outside(range, value, scale, factor = 1, times = 1) {
  const at = Math.round(value * scale) * times;
  if (range.min != null) {
    const min = Math.round(range.min * scale) * factor;
    if (at < min || (at === min && !range.minInclusive)) return true;
  }
  if (range.max != null) {
    const max = Math.round(range.max * scale) * factor;
    if (at > max || (at === max && !range.maxInclusive)) return true;
  }
  return false;
}

const bounded = (range) => Boolean(range) && (range.min != null || range.max != null);

/* Three-valued AND over one condition set: false wins, then unknown, then true. */
function testConditions(conditions = {}, request, rates = null) {
  const facts = [];
  let failed = false;
  let fx = null;
  const { amount, percent, days, hours, teams, vendorStatus, categories, scopeText, recurring, emergency, goalLinked, goalHealth } = conditions;
  const periodic = bounded(amount) && (amount.per === 'month' || amount.per === 'year');
  // A one-time purchase is never measured against a monthly or yearly limit.
  if (periodic && request.cadence === 'one-time') failed = true;
  else if (bounded(amount)) {
    if (!Number.isFinite(request.amount)) facts.push('amount');
    // Listed currencies compare at the rule's rates, else the built-in ones; any other one stays unknown.
    else if (!fxPair(request.currency, amount.currency ?? 'USD', rates)) facts.push('currency');
    else {
      const pair = fxPair(request.currency, amount.currency ?? 'USD', rates);
      if (request.currency !== (amount.currency ?? 'USD')) fx = fxUsed(request.currency, amount.currency ?? 'USD', rates);
      if (periodic) {
      // A month against a year is compared exactly, by multiplying the monthly side by 12.
      if (request.cadence !== 'month' && request.cadence !== 'year') facts.push('cadence');
      else if (outside(amount, request.amount, 100,
        (amount.per === 'month' && request.cadence === 'year' ? 12 : 1) * pair.to,
        (amount.per === 'year' && request.cadence === 'month' ? 12 : 1) * pair.from)) failed = true;
    } else if (amount.per === 'person') {
      // amount / attendees against the limit, compared as amount against limit x attendees.
      if (!Number.isInteger(request.attendees) || request.attendees < 1) facts.push('attendees');
      else if (outside(amount, request.amount, 100, request.attendees * pair.to, pair.from)) failed = true;
    } else if (outside(amount, request.amount, 100, pair.to, pair.from)) failed = true;
    }
  }
  for (const [range, fact] of [[percent, 'percent'], [days, 'days'], [hours, 'hours']]) {
    if (!bounded(range)) continue;
    if (!Number.isFinite(request[fact])) facts.push(fact);
    else if (outside(range, request[fact], 1e6)) failed = true;
  }
  const oneOf = (allowed, actual, fact) => {
    if (!allowed?.length) return;
    if (actual === null) facts.push(fact);
    else if (!allowed.some((item) => actual.some((have) => lower(have) === lower(item)))) failed = true;
  };
  oneOf(teams, knownTeams(request.teams), 'team_membership');
  oneOf(vendorStatus, request.vendorStatus == null ? null : [request.vendorStatus], 'vendor_status');
  oneOf(categories, request.category == null ? null : [request.category], 'category');
  // Every limiting entry must hold.
  const hasAmount = bounded(amount) || Boolean(conditions.cap);
  for (const entry of scopeText ?? []) {
    const { state } = testOpenScope(request, entry, { hasAmount });
    if (state === false) failed = true;
    else if (state === 'unknown' && !facts.includes('scope')) facts.push('scope');
  }
  if (goalLinked !== null && goalLinked !== undefined) {
    if (request.goalLinked === null || request.goalLinked === undefined) facts.push('goal_link');
    else if (Boolean(request.goalLinked) !== goalLinked) failed = true;
  }
  if (goalHealth?.length) {
    if (request.goalLinked === null || request.goalLinked === undefined) {
      if (!facts.includes('goal_link')) facts.push('goal_link');
    } else if (!request.goalLinked) failed = true;
    else {
      const goals = Array.isArray(request.goals) ? request.goals : [];
      if (!goals.some((goal) => goalHealth.includes(goal?.state))) {
        if (!goals.length || goals.some((goal) => goal?.state == null)) facts.push('goal_health');
        else failed = true;
      }
    }
  }
  if (recurring === true && request.recurring !== true) failed = true;
  if (emergency === true && request.emergency !== true) failed = true;
  if (failed) return { state: false, facts: [], ...(fx && { fx }) };
  return { state: facts.length ? 'unknown' : true, facts, ...(fx && { fx }) };
}

/* Every condition except a cap: which requests a clause is about, and which count towards its total. */
export function testFilters(clause, request, rates = null) {
  const base = testConditions(clause.conditions, request, rates);
  if (base.state === false) return base;
  const facts = [...base.facts];
  let unknown = base.state === 'unknown';
  for (const exception of clause.exceptions ?? []) {
    const result = testConditions(exception.conditions, request, rates);
    if (result.state === true) return { state: false, facts: [] };
    if (result.state === 'unknown') {
      unknown = true;
      facts.push(...result.facts);
    }
  }
  return { state: unknown ? 'unknown' : true, facts, ...(base.fx && { fx: base.fx }) };
}

/* `spend` comes from buildPeriodSpend; without it a cap clause is unknown. */
export function testClause(clause, request, spend = null, rates = spend?.rates ?? null) {
  const base = testFilters(clause, request, rates);
  if (base.state === false || !clause.conditions?.cap) return base;
  const cap = spend?.measure(clause, request) ?? { state: 'unknown', facts: ['period_spend'] };
  if (cap.state === false) return { ...cap, facts: [] };
  return {
    ...cap,
    state: base.state === true ? cap.state : 'unknown',
    facts: [...base.facts, ...cap.facts],
    ...((cap.fx ?? base.fx) && { fx: cap.fx ?? base.fx }),
  };
}

function evaluationOrder(ast) {
  // A requirement is a duty, not an approval decision, so it never decides.
  return [...clausePriority(ast), ...ast.clauses.filter((c) => c.kind === 'fallback' && c.enabled !== false)]
    .filter((c) => c.kind !== 'requirement');
}

/* Named approvers, only when nothing still open could send the request to someone else. */
const whoOf = (clause) => JSON.stringify(clause.approvers ? [clause.approversMode ?? 'all', ...[...clause.approvers].sort()] : clause.approver ?? null);
const approverOf = (hit, unknown) => {
  const agreed = unknown.filter((clause) => clause.verdict === hit.verdict).every((clause) => whoOf(clause) === whoOf(hit));
  if (!agreed) return {};
  if (hit.approvers) return { approvers: [...hit.approvers], ...(hit.approversMode === 'any' && { approversMode: 'any' }) };
  return hit.approver ? { approver: hit.approver } : {};
};

/* Names the currency the open clauses are written in. */
function currencyWords(clauses, request) {
  const wanted = new Set(clauses
    .flatMap((clause) => [clause.conditions, ...(clause.exceptions ?? []).map((x) => x.conditions)])
    .filter((c) => c?.amount)
    .map((c) => c.amount.currency ?? 'USD')
    .filter((currency) => currency !== request.currency));
  return [...wanted].sort().map((c) => (c === 'USD' ? 'a US dollar amount' : c === 'EUR' ? 'a euro amount' : c === 'GBP' ? 'a pound amount' : `an amount in ${c}`)).join(' or ')
    || FACT_WORDS.currency;
}

function evaluateOrdered(order, request, spend, rates = null) {
  const unknown = [];
  const open = [];
  const facts = new Set();
  let hit = null;
  let decided = null;
  let fx = null;
  for (const clause of order) {
    const result = testClause(clause, request, spend, rates);
    fx ??= result.fx ?? null;
    if (result.state === true) { hit = clause; decided = result; break; }
    if (result.state === 'unknown') {
      unknown.push(clause);
      open.push(result);
      result.facts.forEach((fact) => facts.add(fact));
    }
  }
  const extras = (result) => ({
    ...(result?.periodSpend && { periodSpend: result.periodSpend }),
    ...((result?.fx ?? fx) && { fx: result?.fx ?? fx }),
  });
  if (hit && unknown.every((clause) => clause.verdict === hit.verdict)) {
    return {
      verdict: hit.verdict, matchedClauseId: hit.id, missingFacts: [], ...approverOf(hit, unknown), ...extras(decided),
      explanation: `Clause ${hit.id} gives ${hit.verdict}: "${hit.rawText}"${decided.sentence ? ` ${decided.sentence()}` : ''}`,
    };
  }
  // Not covered: no sentence applies and nothing is unknown. Otherwise the unknown facts are what is missing.
  const notCovered = !hit && !unknown.length;
  if (notCovered) facts.add('policy_coverage');
  const missingFacts = FACT_ORDER.filter((fact) => facts.has(fact));
  const blocked = open.find((result) => result.periodSpend);
  return {
    verdict: 'UNDECIDED',
    matchedClauseId: unknown[0]?.id ?? null,
    missingFacts,
    ...(notCovered && { notCovered }),
    ...extras(blocked),
    explanation: `Undecided. Missing: ${missingFacts.map((fact) => (fact === 'currency' ? currencyWords(unknown, request) : FACT_WORDS[fact])).join(', ')}.${blocked ? ` ${blocked.sentence()}` : ''}`,
  };
}

/* The request's totals are read against the earlier requests given, if any. */
const spendFor = (ast, request, history) => (history
  ? buildPeriodSpend(ast, [...history.filter((r) => r.id !== request.id), request]) : null);

/* Workflow gate only. The gate never reads Teamwork Graph, and an issue often leaves vendor,
   category or team unstated, so the rehearsal verdict is often UNDECIDED. The gate may still block
   when the outcome is certainly a blocking one: the first clause that definitely matches is blocking,
   and every earlier clause that could still match (unknown) is blocking too. Then whichever clause
   finally decides, the transition needs an approval. Anything else stays allowed (fail-open). */
export function gateOutcome(ast, request, blocking, { history = null } = {}) {
  const outcome = evaluateRequest(ast, request, { history });
  const spend = spendFor(ast, request, history);
  if (blocking.has(outcome.verdict)) return { ...outcome, certain: true };
  if (outcome.verdict !== 'UNDECIDED') return { ...outcome, certain: false };
  const order = evaluationOrder(ast);
  const unknownBefore = [];
  for (const clause of order) {
    const result = testClause(clause, request, spend, ast.fxRates ?? null);
    if (result.state === true) {
      if (blocking.has(clause.verdict) && unknownBefore.every((c) => blocking.has(c.verdict))) {
        return {
          verdict: clause.verdict, matchedClauseId: clause.id, missingFacts: outcome.missingFacts, certain: true,
          ...approverOf(clause, unknownBefore),
          ...(result.periodSpend && { periodSpend: result.periodSpend }),
          explanation: `Clause ${clause.id} gives ${clause.verdict}: "${clause.rawText}"${result.sentence ? ` ${result.sentence()}` : ''}`,
        };
      }
      return { ...outcome, certain: false };
    }
    if (result.state === 'unknown') unknownBefore.push(clause);
  }
  return { ...outcome, certain: false };
}

export function evaluateRequest(ast, request, { history = null } = {}) {
  assertAst(ast, 'ast');
  assertRequest(request);
  return evaluateOrdered(evaluationOrder(ast), request, spendFor(ast, request, history), ast.fxRates ?? null);
}

const TIER_LANE = { NEEDS_FINANCE: 'Finance', NEEDS_VP: 'VP' };
const lanesOf = (verdict, who = {}) => (!TIER_LANE[verdict] ? []
  : who.approversMode === 'any' ? [who.approvers.join(' or ')]
    : who.approvers ?? [who.approver ?? TIER_LANE[verdict]]);
const laneRank = (lane) => (lane === 'Finance' ? 0 : lane === 'VP' ? 1 : 2);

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

  const rates = draft.fxRates ?? null;
  const usd = fxScale('USD', rates);
  const order = evaluationOrder(draft);
  const baselineOrder = baseline ? evaluationOrder(baseline) : null;
  const clauseById = new Map(draft.clauses.map((clause) => [clause.id, clause]));
  const clauseRows = new Map(draft.clauses
    .filter((clause) => !['unparsed', 'setting', 'requirement'].includes(clause.kind))
    .map((clause) => [clause.id, { clauseId: clause.id, decided: 0, flipped: 0, flippedCents: 0, undecided: 0 }]));
  const byOutcome = Object.fromEntries(OUTCOMES.map((outcome) => [outcome, 0]));
  const byDirection = Object.fromEntries(DIRECTIONS.map((name) => [name, { count: 0, cents: 0 }]));
  const teams = new Map();
  const flippedRequests = [];
  const reviewHours = [];
  const finance = { before: 0, after: 0 };
  // Money in other currencies is counted apart and never added to the dollar totals.
  const others = new Map();
  let flippedCents = 0;
  let undecidedCents = 0;
  const spend = buildPeriodSpend(draft, sorted);
  const baselineSpend = baseline ? buildPeriodSpend(baseline, sorted) : null;
  const lanes = new Map();
  const laneRow = (lane) => {
    if (!lanes.has(lane)) lanes.set(lane, { lane, before: 0, after: 0, units: 0 });
    return lanes.get(lane);
  };
  let rerouted = 0;
  const notCovered = { count: 0, kept: 0 };
  // Dollar totals with listed currencies converted, kept in cents times the dollar's scale.
  const normal = { used: false, flipped: 0, undecided: 0 };

  const traces = sorted.map((request) => {
    let outcome = evaluateOrdered(order, request, spend, rates);
    const prior = baselineOrder ? evaluateOrdered(baselineOrder, request, baselineSpend, baseline.fxRates ?? null) : null;
    const previous = prior && !(prior.notCovered && request.previousOutcome) ? prior.verdict : request.previousOutcome ?? null;
    // A request no sentence covers keeps today's answer. No approver is named for it.
    const kept = Boolean(outcome.notCovered) && Object.hasOwn(SEVERITY, previous ?? '');
    if (outcome.notCovered) {
      notCovered.count += 1;
      if (kept) {
        notCovered.kept += 1;
        outcome = {
          verdict: previous, matchedClauseId: null, missingFacts: [], notCovered: true,
          ...(outcome.fx && { fx: outcome.fx }),
          explanation: "No sentence in the policy covers this request, so today's answer is kept.",
        };
      }
    }
    const flipDirection = direction(previous, outcome.verdict);
    const flipped = FLIPS.has(flipDirection);
    const value = cents(request);
    const undecided = outcome.verdict === 'UNDECIDED';

    const units = Number.isFinite(request.amount) && fxScale(request.currency, rates)
      ? Math.round(request.amount * 100) * fxScale(request.currency, rates) : 0;
    if (units && request.currency !== 'USD') normal.used = true;
    if (flipped) normal.flipped += units;
    if (undecided) normal.undecided += units;
    const beforeLanes = lanesOf(previous, prior ?? {});
    const afterLanes = kept ? beforeLanes : lanesOf(outcome.verdict, outcome);
    // Counted like the Finance queue: only requests whose answer is known on both sides.
    if (flipDirection !== 'UNRESOLVED') {
      for (const lane of beforeLanes) laneRow(lane).before += 1;
      for (const lane of afterLanes) { laneRow(lane).after += 1; laneRow(lane).units += units; }
    }
    if (previous === outcome.verdict && TIER_LANE[previous]
      && JSON.stringify([...beforeLanes].sort()) !== JSON.stringify([...afterLanes].sort())) rerouted += 1;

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

    if (Number.isFinite(request.amount) && request.currency && request.currency !== 'USD') {
      if (!others.has(request.currency)) others.set(request.currency, { requests: 0, flipped: 0, flippedCents: 0, undecided: 0, undecidedCents: 0 });
      const other = others.get(request.currency);
      const minor = Math.round(request.amount * 100);
      other.requests += 1;
      if (flipped) { other.flipped += 1; other.flippedCents += minor; }
      if (undecided) { other.undecided += 1; other.undecidedCents += minor; }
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
      ...(outcome.notCovered && { notCovered: true }),
      resolutionProvenance: knownTeams(request.teams) ? request.teamProvenance ?? 'UNKNOWN' : 'UNKNOWN',
      explanation: outcome.explanation,
      amount: request.amount ?? null,
      ...(outcome.approver && { approver: outcome.approver }),
      ...(outcome.approvers && { approvers: outcome.approvers }),
      ...(outcome.approversMode && { approversMode: outcome.approversMode }),
      ...(outcome.periodSpend && { periodSpend: outcome.periodSpend }),
      ...(outcome.fx && { fx: outcome.fx }),
    };
  });

  // Duties beside the approval answer: how many requests each one applies to. They decide nothing.
  const requirements = draft.clauses
    .filter((c) => c.enabled !== false && (c.kind === 'requirement' || c.requires?.length))
    .map((clause) => {
      let applies = 0;
      let unknown = 0;
      let amount = 0;
      for (const request of sorted) {
        let { state } = testClause(clause, request, spend, rates);
        // A sentence kept in its own words has conditions nobody tested, so it is never said to apply.
        if (clause.verbatim && state === true) state = 'unknown';
        if (state === true) { applies += 1; amount += cents(request); }
        else if (state === 'unknown') unknown += 1;
      }
      return { clauseId: clause.id, applies, unknown, amount: amount / 100 };
    });

  const openScope = openScopeRows(draft, sorted);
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
      ...(others.size && {
        otherCurrencies: Object.fromEntries([...others].sort(([a], [b]) => compare(a, b)).map(([code, o]) => [code, {
          requests: o.requests, flipped: o.flipped, flippedAmount: o.flippedCents / 100,
          undecided: o.undecided, undecidedAmount: o.undecidedCents / 100,
        }])),
      }),
      ...(normal.used && {
        normalizedUSD: {
          flippedAmount: Math.round(normal.flipped / usd) / 100,
          undecidedAmount: Math.round(normal.undecided / usd) / 100,
        },
      }),
      ...(notCovered.count && { notCovered }),
      ...(requirements.length && { requirements }),
      ...(openScope.length && { openScope }),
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
    routing: {
      lanes: [...lanes.values()]
        .sort((a, b) => laneRank(a.lane) - laneRank(b.lane) || compare(a.lane, b.lane))
        .map(({ units, ...row }) => ({ ...row, delta: row.after - row.before, amountAfterUSD: Math.round(units / usd) / 100 })),
      rerouted,
    },
  };
}

export const usesGoalHealth = (ast) => Boolean(ast?.clauses?.some((c) => c.enabled !== false
  && [c.conditions, ...(c.exceptions ?? []).map((x) => x.conditions)].some((set) => set?.goalHealth?.length)));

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
  // Only for drafts that read goal health: the same links, with every goal's state unread.
  let health = null;
  if (usesGoalHealth(draft)) {
    const without = replay({
      draft,
      requests: requests.map((r) => ({ ...r, goals: (r.goals ?? []).map((g) => ({ ...g, state: null })) })),
      baseline,
      announcementTeam,
      peopleTeams,
      spaceTeams,
    }).summary.undecided;
    health = { answersDecided: Math.max(0, without - full.summary.undecided), undecidedWithout: without };
  }
  return {
    // Ablation ladder from the same engine: full graph, teams edge removed, goals edge removed, both removed.
    undecided: {
      full: full.summary.undecided,
      withoutTeams: withoutTeams.summary.undecided,
      withoutGoals: withoutGoals.summary.undecided,
      withoutGraph: withoutBoth.summary.undecided,
      ...(health && { withoutHealth: health.undecidedWithout }),
    },
    ...(health && { health }),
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
