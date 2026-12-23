// Pure helpers for the workspace. No React, no DOM.
import { approverOf } from './cw33.js';
import { replay } from '../../../src/engine/replay-engine.js';
import { formatMoney, formatThreshold, THRESHOLD_UNITS } from '../../../src/engine/units.js';
export const money = (n) => (Number.isFinite(n)
  ? `$${n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}` : 'No amount');

export const VERDICT_WORDS = {
  AUTO_APPROVED: 'Approved', NEEDS_FINANCE: 'Finance', NEEDS_VP: 'VP', REFUSED: 'Refused', UNDECIDED: 'Undecided',
};

export const PROVENANCE_WORDS = {
  TEAMWORK_GRAPH_LIVE: 'Teamwork Graph', MANUAL_OVERRIDE: 'Set by hand', DEMO_LEDGER: 'Sample ledger', UNKNOWN: 'Unknown',
};

export const FACT_WORDS = {
  amount: 'the amount', currency: 'an amount in US dollars', team_membership: "the requester's team",
  percent: 'the discount percentage', days: 'the number of days', attendees: 'the number of attendees',
  goal_link: 'whether it is linked to a goal', goal_health: "the linked goal's health",
  vendor_status: 'the vendor status', category: 'the category', policy_coverage: 'a rule that covers it',
  created_at: 'the request date', vendor: 'the vendor name', period_spend: 'the running total for the period',
  hours: 'the number of hours', cadence: 'how often it is paid', scope: 'whether the sentence’s own words cover it',
};

const FACT_HELP = {
  amount: 'Add an amount such as $1,250 to the summary',
  currency: 'Add the amount in the currency the rule names, such as $1,250 or £900, to the summary',
  team_membership: "Set the requester's team by hand or add them to an Atlassian team",
  percent: 'Add a line such as "Discount: 15%" to the description',
  days: 'Add a line such as "Days: 3" to the description',
  hours: 'Add a line such as "Hours: 12" to the description',
  cadence: 'Add a line such as "Cadence: monthly" or "Cadence: one-time" to the description',
  attendees: 'Add a line such as "Attendees: 20" to the description',
  goal_link: 'Link the issue to a goal in Jira',
  goal_health: 'Post a status update on the linked goal',
  vendor_status: 'Add a line "Vendor status: approved", "new" or "unverified" to the description',
  category: 'Add a line such as "Category: software" to the description',
  policy_coverage: 'Add a sentence to the rule such as "Everything else goes to Finance."',
  scope: 'Name what the request covers in its category or scope, in the words of the sentence',
};

/* How to supply what is missing, one sentence per fact. */
export const howToAdd = (facts = []) => facts.map((f) => FACT_HELP[f]).filter(Boolean).map((s) => (s.endsWith('."') ? s : `${s}.`)).join(' ');

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const isUsd = (q) => q.currency === 'USD' && Number.isFinite(q.amount);
/* Dollar figures count US dollars only; some request sets have none. */
export const hasDollars = (requests) => requests.some(isUsd);

/* Everything measured on one request. A request without an amount never reads as $0. */
export function valueWords(q) {
  const parts = [];
  const cash = (n) => (q.currency === 'USD' ? money(n) : q.currency ? formatMoney(n, q.currency) : String(n));
  if (Number.isFinite(q.amount)) parts.push(cash(q.amount));
  if (Number.isFinite(q.percent)) parts.push(formatThreshold(q.percent, 'percent'));
  if (Number.isFinite(q.days)) parts.push(formatThreshold(q.days, 'days'));
  if (Number.isFinite(q.hours)) parts.push(formatThreshold(q.hours, 'hours'));
  if (Number.isInteger(q.attendees)) {
    parts.push(plural(q.attendees, 'attendee'));
    if (q.attendees > 0 && Number.isFinite(q.amount)) parts.push(`${cash(Math.round((q.amount / q.attendees) * 100) / 100)} per person`);
  }
  return parts.join(' · ') || 'No amount';
}

/* Said wherever dollar totals are shown and some requests are in another currency. */
export function currencyNote(summary) {
  const others = Object.entries(summary?.otherCurrencies ?? {});
  if (!others.length) return null;
  return `Dollar figures count US dollars only. Not added: ${others.map(([code, o]) => `${plural(o.requests, `${code} request`)}`).join(', ')}.`;
}

/* The named approver where the rule names one, else the plain answer. */
export const verdictWords = (verdict, first = VERDICT_WORDS.NEEDS_FINANCE) => (verdict === 'NEEDS_FINANCE' ? first : VERDICT_WORDS[verdict]);
export const answerWords = (verdict, approver, first) => approver ?? verdictWords(verdict, first) ?? 'No record';

export function changeWords(trace, first) {
  const before = verdictWords(trace.previousOutcome, first) ?? 'No record';
  const after = answerWords(trace.rehearsedOutcome, approverOf(trace), first);
  return trace.previousOutcome === trace.rehearsedOutcome ? `Still ${after}` : `${before} to ${after}`;
}

export function shapeOf(trace) {
  if (trace.rehearsedOutcome === 'UNDECIDED') return 'undecided';
  if (!trace.flipped) return 'same';
  return { LOOSENED: 'loosened', TIGHTENED: 'tightened', NEWLY_BLOCKED: 'refused' }[trace.flipDirection];
}

// Splits a clause into plain text and editable tokens, in source order. The text is never rewritten.
// Only tokens the compiler can patch become buttons: amounts outside exceptions, and the first
// mention of each team (patchClauseTeam replaces that one).
export function clauseParts(clause) {
  const parts = [];
  const seenTeams = new Set();
  const base = clause.span.start;
  let at = base;
  clause.tokens.forEach((token, index) => {
    let editable = false;
    if (THRESHOLD_UNITS.includes(token.type)) editable = !token.scope;
    if (token.type === 'cap') editable = true;
    if (token.type === 'team') {
      editable = !seenTeams.has(token.value);
      seenTeams.add(token.value);
    }
    // Read by the engine but not editable here: goal health and a named approver are highlighted.
    const fact = token.type === 'goalHealth' || (token.type === 'verdict' && Boolean(token.approver));
    if ((!editable && !fact) || token.start < at) return;
    if (token.start > at) parts.push({ at, text: clause.rawText.slice(at - base, token.start - base) });
    parts.push(editable ? { at: token.start, text: token.rawText, token, index } : { at: token.start, text: token.rawText, fact: token.type });
    at = token.end;
  });
  if (at < clause.span.end) parts.push({ at, text: clause.rawText.slice(at - base) });
  return parts;
}

// Step and range for the slider, fixed for as long as the popover is open.
export function sliderSpec(value, unit = 'amount') {
  if (unit === 'percent') return { min: 0, max: 100, step: 1 };
  if (unit === 'days' || unit === 'hours') return { min: 0, max: Math.max(30, Math.ceil((value * 3) / 10) * 10), step: 1 };
  const step = value < 200 ? 5 : value < 1000 ? 25 : value < 5000 ? 50 : value < 20000 ? 250 : 1000;
  const max = Math.ceil(Math.max(value * 3, 1000) / (step * 20)) * step * 20;
  return { min: 0, max, step };
}

export function parseAmount(raw, unit = 'amount') {
  const noise = { amount: /[$€£,\s]/g, percent: /[%\s]/g, days: /days?|[,\s]/g, hours: /hours?|[,\s]/g }[unit];
  const s = String(raw).replace(noise, '');
  if (unit === 'percent' && Number(s) > 100) return null;
  return /^\d+(\.\d{1,2})?$/.test(s) ? Number(s) : null;
}

export function publishBlockers(ast, result, ownerDecisions = {}) {
  const unparsed = ast.clauses.find((c) => c.enabled && c.kind === 'unparsed');
  if (unparsed) return { reason: 'Publishing waits until every sentence is understood.', clauseId: unparsed.id };
  const invalid = ast.diagnostics.find((d) => ['INVALID_RANGE', 'INVALID_RATE', 'DUPLICATE_RATE'].includes(d.code));
  if (invalid) return { reason: invalid.code !== 'INVALID_RANGE' ? 'Publishing waits until each exchange rate is valid and set once.' : 'Publishing waits until every amount range can match.', clauseId: invalid.clauseIds[0] };
  const open = result.traces.filter((t) => t.rehearsedOutcome === 'UNDECIDED' && !ownerDecisions[t.requestId]);
  if (!open.length) return null;
  return {
    reason: `Publishing waits for your decision on ${plural(open.length, 'undecided request')}.`,
    requestId: open[0].requestId,
  };
}

export function affectedCounts(requests, traces) {
  const flipped = new Set(traces.filter((t) => t.flipped).map((t) => t.requestId));
  const counts = {};
  for (const request of requests) {
    if (!flipped.has(request.id)) continue;
    for (const id of new Set([request.requester?.accountId, request.approver?.accountId])) {
      if (id) counts[id] = (counts[id] ?? 0) + 1;
    }
  }
  return counts;
}

const byKey = (a, b) => String(a.key).localeCompare(String(b.key), 'en', { numeric: true });
export const inKeyOrder = (requests) => [...requests].sort(byKey);

/*
  The console at a playhead of `answered` requests. Totals come from the engine replaying only the
  answered ones, with the draft on screen; the rest still hold their old answer.
*/
export function partialView({ ast, requests, result, answered }) {
  const ordered = inKeyOrder(requests);
  const done = answered >= ordered.length;
  const part = done ? result : replay({ draft: ast, requests: ordered.slice(0, Math.max(0, answered)) });
  return {
    done,
    answered: Math.max(0, Math.min(answered, ordered.length)),
    traces: part.traces,
    summary: part.summary,
    pending: new Set(ordered.slice(Math.max(0, answered)).map((q) => q.id)),
    finance: {
      before: result.finance.before,
      after: done ? result.finance.after : result.finance.before - part.finance.before + part.finance.after,
      undecided: part.finance.undecided,
    },
  };
}

export function financeWords({ before, after }) {
  const head = `${before} to ${after} ${after === 1 ? 'review' : 'reviews'}`;
  if (before === after) return { head, change: 'No change' };
  const way = after < before ? 'fewer' : 'more';
  const percent = before ? `${(Math.round((Math.abs(after - before) / before) * 1000) / 10).toLocaleString('en-US')}% ` : `${after - before} `;
  return { head, change: `${percent}${way}` };
}

/* The four parts of the dollar bar. `whole` is the finished total, so a replay grows into the bar. */
export function dollarSegments(summary, finished = summary) {
  const parts = (s) => [
    ['loosened', 'Loosened', s.byDirection.LOOSENED.amount],
    ['tightened', 'Tightened', s.byDirection.TIGHTENED.amount],
    ['refused', 'Refused', s.byDirection.NEWLY_BLOCKED.amount],
    ['undecided', 'Undecided', s.undecidedAmount],
  ];
  const sum = (list) => list.reduce((total, part) => total + Math.round(part[2] * 100), 0);
  const whole = Math.max(sum(parts(finished)), sum(parts(summary)));
  let at = 0;
  return parts(summary).map(([kind, label, amount]) => {
    const share = whole ? Math.round(amount * 100) / whole : 0;
    const segment = { kind, label, amount, start: at, share };
    at += share;
    return segment;
  });
}

/*
  What stands between this draft and publishing. The ring counts owner decisions over the requests
  that are still undecided; anything decided by a new fact simply leaves the count.
*/
export function readiness(ast, traces, ownerDecisions = {}) {
  const open = traces.filter((t) => t.rehearsedOutcome === 'UNDECIDED');
  const resolved = open.filter((t) => ownerDecisions[t.requestId]).length;
  const unparsed = ast.clauses.filter((c) => c.enabled && c.kind === 'unparsed');
  const invalid = ast.diagnostics.filter((d) => ['INVALID_RANGE', 'INVALID_RATE', 'DUPLICATE_RATE'].includes(d.code));
  const blocked = unparsed.length + invalid.length > 0;
  const ready = !blocked && resolved === open.length;
  let fraction = open.length ? resolved / open.length : 1;
  if (blocked) fraction *= 0.75;
  return { open, resolved, total: open.length, unparsed, invalid, blocked, ready, fraction };
}

export const TEAM_SOURCE_WORDS = {
  TEAMWORK_GRAPH_LIVE: 'read from Teamwork Graph', MANUAL_OVERRIDE: 'set by hand', DEMO_LEDGER: 'from the sample data', UNKNOWN: 'source unknown',
};

/* Whether one person on a request would hear the announcement, in words. Unknown stays unknown. */
export function announcementWords(person, gap, trace) {
  if (!person) return 'none recorded';
  if (!gap || !gap.announcementTeam) return 'unknown, no announcement team chosen';
  const has = (list) => list.some((p) => p.accountId === person.accountId);
  if (has(gap.missing)) return `will not hear it, not in ${gap.announcementTeam}`;
  if (has(gap.unknown)) return 'unknown whether they hear it';
  if (has(gap.covered)) return `hears it, in ${gap.announcementTeam}`;
  if (trace?.rehearsedOutcome === 'UNDECIDED') return 'unknown until this has an answer';
  return 'not checked, this answer does not change';
}

/* The changed request with the largest US dollar amount among these traces; the first in key order on a tie. */
export function largestChange(requests, traces) {
  const changed = new Set(traces.filter((t) => t.flipped).map((t) => t.requestId));
  // US dollars first, then days, then percent, so a set without dollars still has a largest one.
  const size = (q) => [isUsd(q) ? q.amount : 0, q.days || 0, q.percent || 0];
  const larger = (a, b) => {
    const [x, y] = [size(a), size(b)];
    const i = x.findIndex((n, at) => n !== y[at]);
    return i >= 0 && x[i] > y[i];
  };
  return inKeyOrder(requests).filter((q) => changed.has(q.id))
    .reduce((best, q) => (!best || larger(q, best) ? q : best), null);
}

/*
  Who leaves the Finance queue and who joins it, counted as the engine counts the queue: a request
  that cannot be decided is in neither total, and is reported apart as `held` if Finance had it.
*/
export function financeFlows(traces) {
  const left = { AUTO_APPROVED: 0, NEEDS_VP: 0, REFUSED: 0 };
  const joined = { AUTO_APPROVED: 0, NEEDS_VP: 0, REFUSED: 0, NONE: 0 };
  let held = 0;
  for (const { previousOutcome: was, rehearsedOutcome: now, flipDirection } of traces) {
    if (flipDirection === 'UNRESOLVED' || now === 'UNDECIDED') {
      if (was === 'NEEDS_FINANCE') held += 1;
    } else if (was === 'NEEDS_FINANCE' && now !== was) left[now] += 1;
    else if (now === 'NEEDS_FINANCE' && was !== now) joined[was in joined ? was : 'NONE'] += 1;
  }
  const total = (counts) => Object.values(counts).reduce((sum, n) => sum + n, 0);
  return { left, joined, leftTotal: total(left), joinedTotal: total(joined), held };
}

export function flowWords({ left, joined, joinedTotal }) {
  const from = [['Approved', joined.AUTO_APPROVED], ['VP', joined.NEEDS_VP], ['Refused', joined.REFUSED], ['no earlier answer', joined.NONE]]
    .filter(([, n]) => n).map(([name, n]) => `${name} (${n})`);
  return [
    `${left.AUTO_APPROVED} now approved without review`,
    `${left.NEEDS_VP} now ${left.NEEDS_VP === 1 ? 'goes' : 'go'} to the VP, ${left.REFUSED} now refused`,
    joinedTotal ? `${joinedTotal} ${joinedTotal === 1 ? 'joins' : 'join'} from ${from.join(', ')}` : 'None join the queue',
  ];
}

/*
  What to say under the empty-graph switch. `base` are the traces of the same draft with the switch off,
  so that only requests the switch itself leaves open are called "no longer" decidable.
*/
export function teamNote(traces, base, simulating) {
  const lost = (list) => list.filter((t) => t.missingFacts.includes('team_membership')).map((t) => t.requestId);
  const now = lost(traces);
  const before = new Set(simulating ? lost(base) : now);
  const newly = now.filter((id) => !before.has(id)).length;
  if (newly) {
    const already = now.length - newly;
    return `${plural(newly, 'request')} can no longer be decided because the team is unknown.`
      + (already ? ` ${already} more could not be decided before the switch.` : '');
  }
  if (now.length) return `${plural(now.length, 'request')} cannot be decided because the requester's team is unknown.`;
  return simulating ? 'Teams are unknown. No answer in this draft depends on them.' : null;
}

/* What a publisher has to know when the page went out but something they may expect did not happen. */
export function publishNote(data, shared) {
  if (data.notActivated === 'SAMPLE_ONLY') return 'The page was published. The rule is not in force: it was rehearsed on invented requests only, and a Jira administrator has to confirm that.';
  if (data.activated === false) return 'The page was published. The rule the gate enforces did not change, because only a Jira administrator can change it.';
  if (shared && data.graphAudience?.readers === 'PUBLISHER') {
    return data.graphAudience.why === 'RESTRICTED' ? 'Published. The page or its space limits who can view it, so only you can read the rule in Teamwork Graph.'
      : 'Published. It could not be confirmed that everyone can view the page, so only you can read the rule in Teamwork Graph.';
  }
  return '';
}
