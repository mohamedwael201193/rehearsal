// Deterministic "Smallest fix" suggester. Pure and browser-safe, with no model call.
// Tests concrete single-edit candidates (threshold shifts, clause toggles, team swaps)
// and ranks them by goal progress, fewest other answers moved, and smallest dollar change.
import { patchClauseThreshold, patchClauseTeam, toggleClause } from './policy-compiler.js';
import { replay } from './replay-engine.js';
import { buildPeriodSpend } from './period-spend.js';
import { hasDecisionRule, readStatus } from './policy-status.js';
import { THRESHOLD_UNITS, formatThreshold } from './units.js';

export const FIX_GOALS = {
  fewer_undecided: { id: 'fewer_undecided', label: 'Fewer undecided' },
  fewer_finance: { id: 'fewer_finance', label: 'Fewer Finance reviews' },
  no_new_refusals: { id: 'no_new_refusals', label: 'No new refusals' },
};

/* Human-readable clause reference: "Clause 3 (Purchases over $5,000 need VP approval)", never the internal id. */
export function clauseRef(clause) {
  const text = String(clause.rawText ?? '').replace(/\s+/g, ' ').trim();
  const short = text.length > 44 ? text.slice(0, 43).trimEnd() + '…' : text;
  const n = Number.isInteger(clause.index) ? clause.index + 1 : null;
  return `${n ? `Clause ${n}` : 'Clause'}${short ? ` (${short})` : ''}`;
}

/* The values past requests actually have for one kind of threshold, in the same currency and basis. */
function observedValues(requests, unit, { currency = 'USD', per = null } = {}) {
  const values = requests.map((r) => {
    if (unit !== 'amount') return r[unit];
    if ((r.currency ?? 'USD') !== currency) return null;
    if (per === 'month' || per === 'year') {
      if (r.cadence !== 'month' && r.cadence !== 'year') return null;
      if (r.cadence === per) return r.amount;
      return per === 'year' ? r.amount * 12 : r.amount / 12;
    }
    if (per !== 'person') return r.amount;
    return Number.isInteger(r.attendees) && r.attendees >= 1 ? r.amount / r.attendees : null;
  });
  return [...new Set(values.filter((v) => Number.isFinite(v) && v > 0))].sort((a, b) => a - b);
}

function metricFor(result, goal) {
  if (goal === 'fewer_undecided') return result.summary.undecided;
  if (goal === 'fewer_finance') return result.finance.after;
  if (goal === 'no_new_refusals') return result.summary.byDirection.NEWLY_BLOCKED.count;
  throw new TypeError(`Unknown fix goal: ${goal}`);
}

function countOtherMoved(baseTraces, nextTraces, goal) {
  let other = 0;
  for (let i = 0; i < baseTraces.length; i++) {
    const a = baseTraces[i].rehearsedOutcome;
    const b = nextTraces[i].rehearsedOutcome;
    if (a === b) continue;
    if (goal === 'fewer_undecided' && a === 'UNDECIDED' && b !== 'UNDECIDED') continue;
    if (goal === 'fewer_finance' && a === 'NEEDS_FINANCE' && b !== 'NEEDS_FINANCE') continue;
    if (goal === 'no_new_refusals' && a === 'REFUSED' && b !== 'REFUSED') continue;
    other++;
  }
  return other;
}

export function suggestFixes({
  ast,
  requests,
  goal = 'fewer_finance',
  announcementTeam = null,
  peopleTeams = null,
  spaceTeams = null,
  knownTeams = null,
  limit = 3,
} = {}) {
  if (!ast || !Array.isArray(ast.clauses)) throw new TypeError('ast must be a compiled policy');
  if (!Array.isArray(requests)) throw new TypeError('requests must be an array');
  if (!Object.hasOwn(FIX_GOALS, goal)) throw new TypeError(`Unsupported goal: ${goal}`);

  const read = readStatus(ast);
  if (read.status === 'NEEDS_WORDING') {
    return { goal, testedCount: 0, baseMetric: null, suggestions: [], honestNote: read.message, message: read.message };
  }

  const teamsPool = [...new Set([
    ...(knownTeams ?? []),
    ...requests.flatMap((r) => r.teams ?? []),
  ])].sort();

  const base = replay({ draft: ast, requests, announcementTeam, peopleTeams, spaceTeams });
  const baseMetric = metricFor(base, goal);

  if (baseMetric === 0) {
    return {
      goal,
      testedCount: 0,
      baseMetric: 0,
      suggestions: [],
      honestNote: 'Already at 0 for this goal.',
      message: read.status === 'PARTIAL'
        ? `The sentences that were understood already meet that goal. ${read.message}`
        : 'This draft already meets that goal.',
    };
  }

  const candidates = [];
  const seenKeys = new Set();

  for (const clause of ast.clauses) {
    if (clause.enabled === false || clause.kind === 'unparsed') continue;

    // 1. Threshold edits: try nearby real request values (+/- 1 and exact boundary values)
    const thresholdTokens = (clause.tokens ?? []).filter((t) => THRESHOLD_UNITS.includes(t.type) && t.scope !== 'exception');
    for (const tok of thresholdTokens) {
      const unit = tok.type;
      const money = { currency: tok.currency ?? 'USD', per: tok.per ?? null };
      const current = tok.value;
      const weeks = Boolean(tok.weeks);
      const nearby = new Set();
      // Whole-number thresholds only: a suggested "$1,000.50" reads like a mistake to a finance owner.
      for (const value of observedValues(requests, unit, money)) {
        for (const whole of new Set([Math.floor(value), Math.ceil(value)])) {
          if (whole > 0 && whole !== current) nearby.add(whole);
          if (whole > 1 && whole - 1 !== current) nearby.add(whole - 1);
          if (whole + 1 !== current) nearby.add(whole + 1);
        }
      }
      const sortedNearby = [...nearby]
        .sort((a, b) => Math.abs(a - current) - Math.abs(b - current))
        .filter((v) => Number.isInteger(v) && (unit !== 'percent' || v <= 100))
        .slice(0, 14);

      for (const nextVal of sortedNearby) {
        const key = unit === 'amount' ? `patch:${clause.id}:${tok.field}:${nextVal}` : `patch:${clause.id}:${unit}:${tok.field}:${nextVal}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        try {
          const nextAst = patchClauseThreshold(ast, clause.id, tok.field, nextVal, unit);
          candidates.push({
            id: key,
            kind: 'threshold',
            unit,
            clauseId: clause.id,
            label: `Change ${formatThreshold(current, unit, { ...money, weeks })} to ${formatThreshold(nextVal, unit, { ...money, weeks })} in ${clauseRef(clause)}`,
            thresholdMoved: Math.abs(nextVal - current),
            // Only a US dollar threshold moves dollars.
            dollarsMoved: unit === 'amount' && money.currency === 'USD' ? Math.abs(nextVal - current) : 0,
            nextAst,
            nextText: nextAst.source,
            disabledClauseIds: nextAst.clauses.filter((c) => !c.enabled).map((c) => c.id),
          });
        } catch { /* skip invalid patch */ }
      }
    }

    // 1b. Cap edits: try the period totals past requests actually reached.
    const capTokens = (clause.tokens ?? []).filter((t) => t.type === 'cap' && t.scope !== 'exception');
    for (const tok of capTokens) {
      const spend = buildPeriodSpend(ast, requests);
      const totals = requests.map((r) => spend.measure(clause, r)?.periodSpend?.total).filter((v) => v > 0);
      const money = { currency: tok.currency ?? 'USD' };
      const nearby = [...new Set(totals.flatMap((v) => [Math.floor(v) - 1, Math.floor(v), Math.ceil(v), Math.ceil(v) + 1]))]
        .filter((v) => v > 0 && v !== tok.value)
        .sort((a, b) => Math.abs(a - tok.value) - Math.abs(b - tok.value) || a - b)
        .slice(0, 14);
      for (const nextVal of nearby) {
        const key = `patch:${clause.id}:cap:${tok.field}:${nextVal}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        try {
          const nextAst = patchClauseThreshold(ast, clause.id, tok.field, nextVal, 'cap');
          candidates.push({
            id: key,
            kind: 'threshold',
            unit: 'cap',
            clauseId: clause.id,
            label: `Change ${formatThreshold(tok.value, 'amount', money)} per ${tok.period} to ${formatThreshold(nextVal, 'amount', money)} per ${tok.period} in ${clauseRef(clause)}`,
            thresholdMoved: Math.abs(nextVal - tok.value),
            dollarsMoved: money.currency === 'USD' ? Math.abs(nextVal - tok.value) : 0,
            nextAst,
            nextText: nextAst.source,
            disabledClauseIds: nextAst.clauses.filter((c) => !c.enabled).map((c) => c.id),
          });
        } catch { /* skip invalid patch */ }
      }
    }

    // 2. Switch off one non-fallback sentence
    if (clause.kind === 'rule') {
      const key = `disable:${clause.id}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        const nextAst = toggleClause(ast, clause.id, false);
        candidates.push({
          id: key,
          kind: 'disable_clause',
          clauseId: clause.id,
          label: `Switch off ${clauseRef(clause)}`,
          dollarsMoved: 0,
          nextAst,
          nextText: nextAst.source,
          disabledClauseIds: nextAst.clauses.filter((c) => !c.enabled).map((c) => c.id),
        });
      }
    }

    // 3. Change one team when clause names a single team
    const teamTokens = (clause.tokens ?? []).filter((t) => t.type === 'team' && t.scope !== 'exception');
    if (teamTokens.length === 1) {
      const tok = teamTokens[0];
      for (const altTeam of teamsPool) {
        if (altTeam.toLowerCase() === tok.value.toLowerCase()) continue;
        const key = `team:${clause.id}:${altTeam}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        try {
          const nextAst = patchClauseTeam(ast, clause.id, tok.value, altTeam);
          candidates.push({
            id: key,
            kind: 'change_team',
            clauseId: clause.id,
            label: `Change ${tok.value} to ${altTeam} in ${clauseRef(clause)}`,
            dollarsMoved: 0,
            nextAst,
            nextText: nextAst.source,
            disabledClauseIds: nextAst.clauses.filter((c) => !c.enabled).map((c) => c.id),
          });
        } catch { /* skip invalid team patch */ }
      }
    }
  }

  const scored = [];
  for (const cand of candidates) {
    // Switching off the last approval rule is not a fix.
    if (!hasDecisionRule(cand.nextAst)) continue;
    const nextResult = replay({ draft: cand.nextAst, requests, announcementTeam, peopleTeams, spaceTeams });
    const nextMetric = metricFor(nextResult, goal);
    const goalDelta = baseMetric - nextMetric;
    if (goalDelta <= 0) continue;
    // Narrowing a sentence until a request is no longer covered settles nothing about it.
    if (goal === 'fewer_undecided' && nextResult.traces.some((t, i) => t.notCovered && t.rehearsedOutcome !== 'UNDECIDED'
      && base.traces[i].rehearsedOutcome === 'UNDECIDED')) continue;
    const otherAnswersMoved = countOtherMoved(base.traces, nextResult.traces, goal);
    scored.push({
      id: cand.id,
      kind: cand.kind,
      clauseId: cand.clauseId,
      label: cand.label,
      goalBefore: baseMetric,
      goalAfter: nextMetric,
      goalDelta,
      otherAnswersMoved,
      dollarsMoved: Math.round(cand.dollarsMoved * 100) / 100,
      ...(cand.unit && { unit: cand.unit, thresholdMoved: Math.round(cand.thresholdMoved * 100) / 100 }),
      summary: nextResult.summary,
      finance: nextResult.finance,
      nextText: cand.nextText,
      disabledClauseIds: cand.disabledClauseIds,
      nextAst: cand.nextAst,
    });
  }

  scored.sort((a, b) =>
    b.goalDelta - a.goalDelta
    || a.otherAnswersMoved - b.otherAnswersMoved
    || a.dollarsMoved - b.dollarsMoved
    || (a.thresholdMoved ?? 0) - (b.thresholdMoved ?? 0)
    || (a.id < b.id ? -1 : 1)
  );

  const suggestions = scored.slice(0, Math.max(1, limit));
  const honestNote = `Best of ${candidates.length} edits tested`;

  let message = null;
  if (!suggestions.length) {
    const missingTeams = base.traces.some((t) => t.rehearsedOutcome === 'UNDECIDED' && t.missingFacts?.includes('team_membership'));
    if (goal === 'fewer_undecided' && missingTeams) {
      message = "Wording can't fix this. Assign a team.";
    } else {
      message = `No single edit improved this goal (${candidates.length} tested).`;
    }
  }

  return {
    goal,
    testedCount: candidates.length,
    baseMetric,
    suggestions,
    honestNote,
    message,
  };
}
