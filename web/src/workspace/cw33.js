// Lanes, period totals, currency and the weekly digest. Every input may be absent.
import { testClause } from '../../../src/engine/replay-engine.js';
import { formatMoney } from '../../../src/engine/units.js';

export function approverOf(t) {
  const list = t?.approvers;
  if (!list?.length) return t?.approver ?? null;
  return list.length === 1 ? list[0] : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
}

export function periodLine(p) {
  if (!p) return null;
  const cash = (n) => formatMoney(n, p.currency ?? 'USD');
  const name = p.scope === 'all' || !p.key ? 'Total' : p.key;
  return `${name}: ${p.lowerBound ? 'at least ' : ''}${cash(p.total)} of ${cash(p.limit)} in ${p.days} days`;
}

/* The highest running total for each scope and key. */
export function periodTotals(traces = []) {
  const top = new Map();
  for (const { periodSpend: p } of traces) {
    if (!p) continue;
    const id = `${p.clauseId}:${p.scope}:${p.key}`;
    if (!top.has(id) || p.total > top.get(id).total) top.set(id, p);
  }
  return [...top.values()];
}

export const fxLine = (fx) => (fx ? `${fx.from} to ${fx.to} at ${fx.rate}${fx.source === 'rule' ? ' (set in the rule)' : ''}` : null);
export const fxLines = (traces = []) => [...new Set(traces.map((t) => fxLine(t.fx)).filter(Boolean))];

export function laneView(routing) {
  if (!routing?.lanes?.some((l) => l.lane !== 'Finance' && l.lane !== 'VP')) return null;
  return { lanes: routing.lanes, rerouted: routing.rerouted ?? 0 };
}

const DAYS = { week: 7, month: 30, quarter: 90, year: 365 };
const DAY_MS = 86400000;
const scopeKeys = (scope, r) => ({
  team: r.teams ?? [], vendor: r.vendor ? [r.vendor.toLowerCase()] : [], goal: (r.goals ?? []).map((g) => g.key || g.id),
  requester: r.requester?.accountId ? [r.requester.accountId] : [], all: ['all'],
})[scope] ?? [];

/* Current rolling totals at 80% of a cap or more, as src/forge/digest.js counts them. */
function capTotals(ast, requests, at) {
  const out = [];
  for (const clause of ast.clauses.filter((c) => c.enabled !== false && c.conditions?.cap)) {
    const { cap, ...conditions } = clause.conditions;
    const limit = cap.min ?? cap.max;
    const inclusive = cap.min != null ? cap.minInclusive : cap.maxInclusive;
    const currency = cap.currency ?? 'USD';
    if (!(limit > 0) || !DAYS[cap.period]) continue;
    const groups = new Map();
    let lowerBound = false;
    for (const r of requests) {
      const t = Date.parse(r.createdAt ?? '');
      if (t <= at - DAYS[cap.period] * DAY_MS || r.previousOutcome === 'REFUSED') continue;
      const match = testClause({ ...clause, conditions }, r).state;
      if (match === false) continue;
      const keys = scopeKeys(cap.scope, r);
      if (match !== true || !Number.isFinite(t) || r.amount == null || (r.currency ?? 'USD') !== currency || !keys.length) {
        lowerBound = true;
        continue;
      }
      for (const key of keys) {
        const g = groups.get(key) ?? { cents: 0, issueKeys: [] };
        g.cents += Math.round(r.amount * 100);
        g.issueKeys.push(r.key);
        groups.set(key, g);
      }
    }
    for (const [key, g] of groups) {
      const total = g.cents / 100;
      if (total < limit * 0.8) continue;
      out.push({
        clauseId: clause.id, sentence: clause.rawText, scope: cap.scope, key, period: cap.period, total, limit, currency,
        over: inclusive ? total >= limit : total > limit, lowerBound, issueKeys: g.issueKeys,
      });
    }
  }
  return out.sort((a, b) => b.total / b.limit - a.total / a.limit);
}

/* The sample data's week ends at its newest request. */
export function weeklyDigestFrom({ ast, requests, traces }) {
  const at = Math.max(0, ...requests.map((r) => Date.parse(r.createdAt ?? '') || 0));
  const byId = new Map(traces.map((t) => [t.requestId, t]));
  const recent = requests.filter((r) => Date.parse(r.createdAt ?? '') > at - 7 * DAY_MS);
  const row = (r) => ({ key: r.key, amount: r.amount ?? null, currency: r.currency ?? 'USD' });
  const exceptions = recent.flatMap((r) => {
    const t = byId.get(r.id);
    return t.rehearsedOutcome !== 'UNDECIDED' && r.previousOutcome && r.previousOutcome !== t.rehearsedOutcome
      ? [{ ...row(r), ruleVerdict: t.rehearsedOutcome, humanDecision: r.previousOutcome }] : [];
  });
  const newVendors = recent.filter((r) => ['new', 'unverified'].includes(r.vendorStatus)).map((r) => ({ ...row(r), vendor: r.vendor ?? null, vendorStatus: r.vendorStatus }));
  const undecided = recent.filter((r) => byId.get(r.id).rehearsedOutcome === 'UNDECIDED').map((r) => ({ ...row(r), missingFacts: byId.get(r.id).missingFacts }));
  const creep = capTotals(ast, requests, at);
  return {
    published: true,
    digest: {
      generatedAt: new Date(at).toISOString(), windowDays: 7, projectKey: null, truncated: false,
      summary: {
        requests: recent.length, exceptions: exceptions.length, capsNear: creep.filter((c) => !c.over).length,
        capsOver: creep.filter((c) => c.over).length, newUnverifiedVendors: newVendors.length, undecided: undecided.length,
      },
      exceptions, creep, newVendors, undecided,
    },
  };
}

/* One row per kind the digest carries; absent items are left out. */
export function digestRows(data) {
  const d = data?.digest;
  if (!d) return [];
  return [['exceptions', 'Exceptions', (x) => x.key], ['creep', 'Budget creep', (c) => periodLine({ ...c, days: DAYS[c.period] })],
    ['newVendors', 'New unverified vendors', (x) => x.vendor ?? x.key], ['undecided', 'Waiting for data', (x) => x.key]]
    .filter(([id]) => Array.isArray(d[id]))
    .map(([id, label, word]) => {
      const list = d[id].map(word);
      const more = list.length > 3 ? `, and ${list.length - 3} more` : '';
      return { id, label, count: list.length, detail: list.slice(0, 3).join(id === 'creep' ? '; ' : ', ') + more };
    });
}

export function countedLine(counted) {
  const n = counted?.otherIssues;
  return n ? `The weekly check also counts ${n} ${n === 1 ? 'issue' : 'issues'} without the purchase-request label.` : null;
}
