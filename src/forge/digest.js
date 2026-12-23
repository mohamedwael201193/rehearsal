// The weekly digest. Built as the app from Jira and app storage only: it never queries Teamwork Graph and
// posts only through the optional delivery an administrator turns on. Stored once, and narrowed to the issues the viewer can open when it is read.
import { compileRule } from './rule.js';
import { replay, testClause } from '../engine/replay-engine.js';
import { HISTORY_LIMIT } from './history.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const PERIOD_DAYS = { week: 7, month: 30, quarter: 90, year: 365 };
const ROWS = 50;
const NEAR = 0.8;
export const NO_RULE_MESSAGE = 'No spending rule has been published yet, so there is no weekly digest.';

const row = (r) => ({ key: r.key, amount: r.amount ?? null, currency: r.currency ?? 'USD' });

const scopeKeys = (scope, r) => ({
  team: r.teams ?? [], vendor: r.vendor ? [r.vendor.toLowerCase()] : [], goal: (r.goals ?? []).map((g) => g.key || g.id),
  requester: r.requester?.accountId ? [r.requester.accountId] : [], all: ['all']
})[scope] ?? [];

/* Current rolling totals at 80% of a cap or more. A total the app cannot fully add up is a lower bound. */
function capTotals(ast, requests, at) {
  const out = [];
  const hidden = new Set(requests.filter((r) => r.restricted).map((r) => r.key));
  for (const clause of ast.clauses.filter((c) => c.enabled !== false && c.conditions?.cap)) {
    const { cap, ...conditions } = clause.conditions;
    const limit = cap.min ?? cap.max;
    const inclusive = cap.min != null ? cap.minInclusive : cap.maxInclusive;
    const currency = cap.currency ?? 'USD';
    if (!(limit > 0) || !PERIOD_DAYS[cap.period]) continue;
    const groups = new Map();
    let lowerBound = false;
    for (const r of requests) {
      const t = Date.parse(r.createdAt ?? '');
      if (t <= at - PERIOD_DAYS[cap.period] * DAY_MS || r.previousOutcome === 'REFUSED') continue;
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
      if (total < limit * NEAR) continue;
      out.push({
        clauseId: clause.id, sentence: clause.rawText, scope: cap.scope, key, period: cap.period, total, limit, currency,
        over: inclusive ? total >= limit : total > limit, lowerBound, issueKeys: g.issueKeys,
        ...(g.issueKeys.some((k) => hidden.has(k)) ? { restricted: true } : {})
      });
    }
  }
  return out.sort((a, b) => b.total / b.limit - a.total / a.limit);
}

export function createDigestBuilder({ storage, appJira, now = Date.now }) {
  return async function buildDigest() {
    const rule = await storage.getActiveRule();
    if (!rule?.policyText) return null;
    const found = await appJira.fetchRequests({
      ...(rule.projectKey ? { projectKey: rule.projectKey } : {}), maxResults: HISTORY_LIMIT
    });
    const ast = compileRule(rule);
    // No graph facts: team and goal stay unknown.
    const requests = found.requests.map((r) => ({ ...r, teams: null, goalLinked: null, goals: [] }));
    const at = now();
    const since = at - 7 * DAY_MS;
    const traces = new Map(replay({ draft: ast, requests }).traces.map((t) => [t.requestId, t]));
    const items = requests.filter((r) => Date.parse(r.createdAt ?? '') > since).map((r) => {
      const t = traces.get(r.id);
      const undecided = t.rehearsedOutcome === 'UNDECIDED';
      const differs = !undecided && Boolean(r.previousOutcome) && r.previousOutcome !== t.rehearsedOutcome;
      // New to the app: no earlier request that was read names the same vendor.
      const newVendor = ['new', 'unverified'].includes(r.vendorStatus) && !(r.vendor && requests.some((o) => o.id !== r.id
        && o.vendor?.toLowerCase() === r.vendor.toLowerCase() && Date.parse(o.createdAt ?? '') <= since));
      return {
        ...row(r),
        ...(r.restricted ? { restricted: true } : {}),
        ...(differs ? { exception: { ruleVerdict: t.rehearsedOutcome, humanDecision: r.previousOutcome } } : {}),
        ...(undecided ? { missingFacts: t.missingFacts } : {}),
        ...(newVendor ? { newVendor: { vendor: r.vendor ?? null, vendorStatus: r.vendorStatus } } : {})
      };
    });
    const creep = capTotals(ast, requests, at);
    const digest = {
      generatedAt: new Date(at).toISOString(), windowDays: 7, projectKey: rule.projectKey ?? null,
      ruleDigest: rule.digest, truncated: Boolean(found.truncated), items, creep: creep.slice(0, ROWS), creepMore: Math.max(0, creep.length - ROWS)
    };
    await storage.saveDigest(digest);
    return { digest, rule };
  };
}

export function createDigestJob({ storage, appJira, now = Date.now, delivery = null }) {
  const build = createDigestBuilder({ storage, appJira, now });
  return async function weeklyDigest() {
    const built = await build();
    if (!built) return { skipped: 'no_active_rule' };
    if (delivery) await delivery.deliver(built.digest, built.rule);
    return { saved: true, requests: built.digest.items.length };
  };
}

export function summarize(items, creep) {
  return {
    requests: items.length,
    exceptions: items.filter((i) => i.exception).length,
    capsNear: creep.filter((c) => !c.over).length,
    capsOver: creep.filter((c) => c.over).length,
    newUnverifiedVendors: items.filter((i) => i.newVendor).length,
    undecided: items.filter((i) => i.missingFacts).length
  };
}

/* Counts are recomputed from what the viewer can open. A cap total with any hidden issue is left out. */
export async function visibleDigest({ storage, readable }) {
  const rule = await storage.getActiveRule();
  if (!rule?.policyText) return { published: false, message: NO_RULE_MESSAGE, digest: null };
  const stored = await storage.getDigest();
  if (!stored || stored.ruleDigest !== rule.digest) {
    return { published: true, message: 'The first weekly digest for this rule has not been built yet.', digest: null };
  }
  const keys = [...new Set([...stored.items.map((i) => i.key), ...stored.creep.flatMap((c) => c.issueKeys)])];
  const allowed = new Set();
  for (let i = 0; i < keys.length; i += 50) {
    for (const key of await readable(keys.slice(i, i + 50))) allowed.add(key);
  }
  const items = stored.items.filter((i) => allowed.has(i.key));
  const creep = stored.creep.filter((c) => c.issueKeys.every((k) => allowed.has(k)));
  return {
    published: true,
    digest: {
      generatedAt: stored.generatedAt, windowDays: stored.windowDays, projectKey: stored.projectKey,
      truncated: stored.truncated, summary: summarize(items, creep),
      exceptions: items.filter((i) => i.exception).map((i) => ({ key: i.key, amount: i.amount, currency: i.currency, ...i.exception })),
      creep,
      newVendors: items.filter((i) => i.newVendor).map((i) => ({ key: i.key, amount: i.amount, currency: i.currency, ...i.newVendor })),
      undecided: items.filter((i) => i.missingFacts).map((i) => ({ key: i.key, amount: i.amount, currency: i.currency, missingFacts: i.missingFacts }))
    }
  };
}
