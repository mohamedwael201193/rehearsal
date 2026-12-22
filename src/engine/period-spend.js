// Rolling period totals for cap clauses. Pure: one time-ordered sweep per cap clause.
import { testFilters } from './replay-engine.js';
import { fxPair, fxScale, fxUsed } from './fx.js';
import { formatMoney } from './units.js';

export const PERIOD_DAYS = { week: 7, month: 30, quarter: 90, year: 365 };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const lower = (value) => String(value).toLowerCase();
const timeOf = (request) => (typeof request.createdAt === 'string' ? Date.parse(request.createdAt) : NaN);

/* The buckets a request belongs to under one cap, and the fact that is missing when that is not known. */
function keysOf(clause, request) {
  const { scope } = clause.conditions.cap;
  const one = (value, fact) => (value ? { keys: [[lower(value), String(value)]] } : { keys: [], missing: fact });
  if (scope === 'all') return { keys: [['all', 'all']] };
  if (scope === 'vendor') return one(request.vendor, 'vendor');
  if (scope === 'requester') {
    const id = request.requester?.accountId;
    return id ? { keys: [[id, request.requester.displayName ?? id]] } : { keys: [], missing: 'requester' };
  }
  if (scope === 'team') {
    if (!request.teams?.length) return { keys: [], missing: 'team_membership' };
    const named = (clause.conditions.teams ?? []).map(lower);
    return { keys: request.teams.filter((t) => !named.length || named.includes(lower(t))).map((t) => [lower(t), t]) };
  }
  if (scope === 'goal') {
    if (request.goalLinked === null || request.goalLinked === undefined) return { keys: [], missing: 'goal_link' };
    if (!request.goalLinked) return { keys: [], outside: true };
    if (!request.goals?.length) return { keys: [], missing: 'goal_link' };
    const health = clause.conditions.goalHealth;
    const goals = request.goals.filter((g) => !health?.length || g?.state == null || health.includes(g.state));
    return { keys: goals.map((g) => [g.id || g.key || g.name, g.name || g.key || g.id]) };
  }
  return { keys: [], missing: 'period_spend' };
}

/* Money is summed as cents x the currency's scale, so conversion never rounds before the comparison. */
function unitsOf(request, currency, rates) {
  if (!Number.isFinite(request.amount) || request.amount < 0) return { missing: 'amount' };
  const pair = fxPair(request.currency, currency, rates);
  if (!pair) return { missing: 'currency' };
  // The cap currency's own scale, also for US dollars, so it matches the converted rows.
  const scale = fxScale(currency, rates) ?? 1;
  return {
    units: Math.round(request.amount * 100) * (request.currency === currency ? scale : pair.from),
    ...(request.currency !== currency && { fx: fxUsed(request.currency, currency, rates) }),
  };
}

function sweep(clause, ordered, undated, historyStart, rates) {
  const { cap } = clause.conditions;
  const currency = cap.currency ?? 'USD';
  const span = PERIOD_DAYS[cap.period] * 86400000;
  const buckets = new Map();
  const bucket = (key) => {
    if (!buckets.has(key)) buckets.set(key, { entries: [], head: 0, sum: 0, converted: 0, fx: null, unknownAt: -Infinity });
    return buckets.get(key);
  };
  // Latest earlier request that may count but cannot be placed in any one bucket.
  let looseAt = undated.some((r) => r.previousOutcome !== 'REFUSED' && testFilters(clause, r, rates).state !== false) ? Infinity : -Infinity;
  const results = new Map();
  for (const { request, at } of ordered) {
    const member = testFilters(clause, request, rates);
    if (member.state === false) { results.set(request.id, { keys: [] }); continue; }
    const { keys, missing, outside } = keysOf(clause, request);
    const money = unitsOf(request, currency, rates);
    const since = at - span;
    const rows = keys.map(([key, label]) => {
      const b = bucket(key);
      while (b.head < b.entries.length && b.entries[b.head].at < since) {
        const gone = b.entries[b.head++];
        b.sum -= gone.units;
        if (gone.fx) b.converted -= 1;
      }
      return {
        key, label, units: b.sum + (money.units ?? 0), count: b.entries.length - b.head + 1,
        lowerBound: since < historyStart || looseAt >= since || b.unknownAt >= since,
        fx: money.fx ?? (b.converted ? b.fx : null),
      };
    });
    results.set(request.id, { at, rows, outside, missing: [missing, money.missing].filter(Boolean) });
    if (request.previousOutcome === 'REFUSED' || outside) continue;
    if (missing) { looseAt = Math.max(looseAt, at); continue; }
    for (const [key] of keys) {
      const b = bucket(key);
      if (member.state !== true || money.units === undefined) { b.unknownAt = at; continue; }
      b.entries.push({ at, units: money.units, fx: money.fx });
      b.sum += money.units;
      if (money.fx) { b.converted += 1; b.fx = money.fx; }
    }
  }
  return results;
}

function sentence(clause, row, at, currency, total) {
  const { cap, categories } = clause.conditions;
  const date = new Date(at);
  const words = categories?.join(' and ').replaceAll('_', ' ');
  const subject = cap.scope === 'all' ? (words ? `${words[0].toUpperCase()}${words.slice(1)} spend` : 'Total spend')
    : cap.scope === 'goal' ? `Goal "${row.label}"` : row.label;
  const money = (value) => formatMoney(value, currency);
  let tail;
  if (cap.min != null) {
    const met = total > cap.min || (cap.minInclusive && total === cap.min);
    tail = met ? `${cap.minInclusive ? 'at or over' : 'over'} ${money(cap.min)}` : `not ${cap.minInclusive ? 'yet at' : 'over'} ${money(cap.min)}`;
  }
  if (cap.max != null && (cap.min == null || total >= cap.max)) {
    const met = total < cap.max || (cap.maxInclusive && total === cap.max);
    tail = `${met ? 'within' : 'past'} the ${money(cap.max)} limit`;
  }
  return `${subject} reached ${row.lowerBound ? 'at least ' : ''}${money(total)} in the ${PERIOD_DAYS[cap.period]} days to ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}, ${tail}.`;
}

/* Judges one cap for one request: { state: true|false|'unknown', facts, periodSpend?, sentence?, fx? }. */
function judge(clause, found, rates) {
  const { cap } = clause.conditions;
  const currency = cap.currency ?? 'USD';
  if (found.outside) return { state: false, facts: [] };
  if (found.missing.length) return { state: 'unknown', facts: found.missing };
  if (!found.rows.length) return { state: false, facts: [] };
  const row = [...found.rows].sort((a, b) => b.units - a.units || compare(a.key, b.key))[0];
  const lowerBound = found.rows.some((r) => r.lowerBound);
  const scale = fxScale(currency, rates) ?? 1;
  const limitUnits = (value) => Math.round(value * 100) * scale;
  const under = cap.min != null && (row.units < limitUnits(cap.min) || (row.units === limitUnits(cap.min) && !cap.minInclusive));
  const over = cap.max != null && (row.units > limitUnits(cap.max) || (row.units === limitUnits(cap.max) && !cap.maxInclusive));
  let state = !under && !over;
  if (lowerBound && !over) state = !under && cap.max == null ? true : 'unknown';
  const total = Math.round(row.units / scale) / 100;
  return {
    state,
    facts: state === 'unknown' ? ['period_spend'] : [],
    periodSpend: {
      clauseId: clause.id, scope: cap.scope, key: row.label, period: cap.period, days: PERIOD_DAYS[cap.period],
      total, limit: cap.min ?? cap.max, currency, requests: row.count, lowerBound,
    },
    sentence: () => sentence(clause, { ...row, lowerBound }, found.at, currency, total),
    ...(row.fx && { fx: row.fx }),
  };
}

/* measure(clause, request) reads the request's place among `requests` by id. */
export function buildPeriodSpend(ast, requests) {
  const ordered = [];
  const undated = [];
  for (const request of requests) {
    const at = timeOf(request);
    if (Number.isFinite(at)) ordered.push({ request, at });
    else undated.push(request);
  }
  ordered.sort((a, b) => a.at - b.at || compare(a.request.id, b.request.id));
  // Set by the reader on the oldest request it loaded when older ones were cut off: a window reaching further back is incomplete.
  const historyStart = Math.max(-Infinity, ...ordered.filter((o) => o.request.historyStart === true).map((o) => o.at));
  const cache = new Map();
  const rates = ast?.fxRates ?? null;
  return {
    rates,
    measure(clause, request) {
      if (!clause.conditions?.cap) return null;
      if (!cache.has(clause)) cache.set(clause, sweep(clause, ordered, undated, historyStart, rates));
      const found = cache.get(clause).get(request.id);
      if (!found) return { state: 'unknown', facts: ['created_at'] };
      if (!found.rows) return { state: false, facts: [] };
      return judge(clause, found, rates);
    },
  };
}
