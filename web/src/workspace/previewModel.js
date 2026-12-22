// Pure helpers for the first screen: the headline, what cannot be decided, what the graph decides, how a sentence was read.
import { replay } from '../../../src/engine/replay-engine.js';
import { policyStatus as engineStatus } from '../../../src/engine/policy-status.js';
import { approverOf } from './cw33.js';
import { answerWords, FACT_WORDS, hasDollars, howToAdd, inKeyOrder, money, plural } from './model.js';

/* On screen the marked sentences sit above the message or in another view, so it names no direction. */
export function policyStatus(ast) {
  const status = engineStatus(ast);
  return { ...status, message: status.message?.replace('Reword the sentences below.', 'Reword the marked sentences.') ?? null };
}

export function headline(summary, requests) {
  return `${summary.flipped} of ${summary.total} past ${summary.total === 1 ? 'request' : 'requests'} would change`
    + (hasDollars(requests) ? `, ${money(summary.flippedAmount)}` : '');
}

/* Undecided requests grouped by what is missing, so each missing fact is explained once. */
export function undecidedGroups(requests, traces) {
  const byId = new Map(requests.map((q) => [q.id, q]));
  const open = new Map(traces.filter((t) => t.rehearsedOutcome === 'UNDECIDED').map((t) => [t.requestId, t]));
  const groups = new Map();
  for (const request of inKeyOrder(requests)) {
    const trace = open.get(request.id);
    if (!trace) continue;
    const facts = trace.missingFacts;
    const id = facts.join('+');
    if (!groups.has(id)) {
      groups.set(id, {
        id, facts,
        words: facts.map((f) => FACT_WORDS[f] ?? f).join(' and '),
        how: howToAdd(facts),
        items: [],
      });
    }
    groups.get(id).items.push(byId.get(trace.requestId));
  }
  return [...groups.values()].sort((a, b) => b.items.length - a.items.length);
}

export function notCoveredLine(summary) {
  const n = summary?.notCovered;
  if (!n?.count) return null;
  const kept = n.kept ?? n.count;
  const rest = n.count - kept;
  const parts = [];
  if (kept) parts.push(`${plural(kept, 'request')} this rule does not mention ${kept === 1 ? 'keeps' : 'keep'} today’s answer.`);
  if (rest) parts.push(`${plural(rest, 'request')} this rule does not mention ${rest === 1 ? 'has' : 'have'} no earlier answer to keep.`);
  return parts.join(' ');
}

/* Limiting words nobody mentions: the engine assumes the sentence does not apply, and says so. */
export function openScopeLines(summary) {
  const rows = new Map();
  for (const { text, notMentioned } of summary?.openScope ?? []) {
    const n = Array.isArray(notMentioned) ? notMentioned.length : notMentioned ?? 0;
    if (n) rows.set(text, Math.max(n, rows.get(text) ?? 0));
  }
  return [...rows].map(([text, n]) => `${plural(n, 'request')} ${n === 1 ? 'does' : 'do'} not mention '${text}', so this sentence was not applied to ${n === 1 ? 'it' : 'them'}.`);
}

export function requirementLines(summary, ast) {
  return (summary?.requirements ?? []).map((row) => {
    const clause = ast.clauses.find((c) => c.id === row.clauseId);
    const what = (clause?.requires ?? []).map((q) => q.text).join(', ') || 'a further requirement';
    const amount = Number.isFinite(row.amount) && row.amount ? ` (${money(row.amount)})` : '';
    const unknown = row.unknown ? ` Cannot tell for ${plural(row.unknown, 'more request')}.` : '';
    return `Sentence ${clause ? clause.index + 1 : ''} also requires ${what}: applies to ${plural(row.applies ?? 0, 'request')}${amount}.${unknown}`;
  });
}

const stop = (s) => (/[.!?]$/.test(s) ? s : `${s}.`);
const UNIT_WORDS = { hours: 'hour', days: 'day', business_days: 'business day' };

/* One readable line on how a sentence was understood, or null when there is nothing more to say. */
export function readAs(clause) {
  if (clause.kind === 'unparsed') return null;
  const out = [];
  if (clause.reading) out.push(stop(clause.reading));
  const scope = clause.conditions?.scopeText ?? [];
  if (scope.length) out.push(`Covers only ${scope.join(', ')}.`);
  if (clause.approversMode === 'any' && clause.approvers?.length) out.push(`Either ${clause.approvers.join(' or ')} can approve.`);
  if (clause.requires?.length) out.push(`Also requires ${clause.requires.map((q) => q.text).join(', ')}.`);
  if (clause.deadline) {
    const { value, unit, text } = clause.deadline;
    out.push(`Deadline: ${text ?? plural(value, UNIT_WORDS[unit] ?? unit)} (shown, does not change an answer).`);
  }
  if (clause.notes?.length) out.push(`Noted, does not change an answer: ${clause.notes.join('; ')}.`);
  return out.length ? `Read as: ${out.join(' ')}` : null;
}

/*
  Replace one unread sentence with the wording a person accepted. Sentences that were switched off
  are returned by their text, so they can be switched off again after the text is compiled.
*/
export function applyWording(ast, clauseId, wording) {
  const clause = ast.clauses.find((c) => c.id === clauseId);
  if (!clause) return null;
  const { start, end } = clause.span;
  let tail = ast.source.slice(end);
  if (/[.!?;]$/.test(wording.trim()) && /^[.!?;]/.test(tail)) tail = tail.slice(1);
  return {
    text: ast.source.slice(0, start) + wording.trim() + tail,
    off: ast.clauses.filter((c) => c.id !== clauseId && !c.enabled).map((c) => c.rawText),
  };
}

const stripGoals = (q) => ({ ...q, goalLinked: null, goals: [], goalProvenance: 'UNKNOWN' });
// A team somebody set by hand is not read from the graph.
const stripTeams = (q) => (q.teamProvenance === 'MANUAL_OVERRIDE' ? q : { ...q, teams: null, teamProvenance: 'UNKNOWN' });

const doing = (verdict, approver, first) => {
  if (verdict === 'AUTO_APPROVED') return 'is approved';
  if (verdict === 'REFUSED') return 'is refused';
  return `goes to ${answerWords(verdict, approver, first)}`;
};

const uses = (clause, test) => Boolean(clause)
  && [clause.conditions, ...(clause.exceptions ?? []).map((x) => x.conditions)].some((c) => c && test(c));

/*
  One sentence naming a request whose answer depends on Teamwork Graph in this draft, found by
  replaying the draft with each edge removed. `requests` carry every edge.
*/
export function graphDependence({ ast, requests, first }) {
  const full = new Map(replay({ draft: ast, requests }).traces.map((t) => [t.requestId, t]));
  const edges = [
    { id: 'goals', strip: stripGoals, without: 'the goal link', uses: (c) => c.goalLinked != null || c.goalHealth?.length },
    { id: 'teams', strip: stripTeams, without: 'the requester’s team', uses: (c) => c.teams?.length },
  ];
  for (const edge of edges) {
    const bare = new Map(replay({ draft: ast, requests: requests.map(edge.strip) }).traces.map((t) => [t.requestId, t]));
    const hits = inKeyOrder(requests).filter((q) => {
      const a = full.get(q.id);
      return a.rehearsedOutcome !== 'UNDECIDED' && bare.get(q.id).rehearsedOutcome !== a.rehearsedOutcome;
    });
    if (!hits.length) continue;
    const clauseOf = (q) => ast.clauses.find((c) => c.id === full.get(q.id).matchedClauseId);
    // Best example: the sentence that decides it names the fact itself.
    const request = hits.find((q) => uses(clauseOf(q), edge.uses)) ?? hits[0];
    const now = full.get(request.id);
    const then = bare.get(request.id);
    const clause = clauseOf(request);
    const answer = doing(now.rehearsedOutcome, approverOf(now), first);
    let because = null;
    if (uses(clause, edge.uses)) {
      if (edge.id === 'teams') because = `the requester is in ${request.teams.join(' and ')}`;
      else if (uses(clause, (c) => c.goalHealth?.length)) because = 'of the health of its goal';
      else because = `it is ${request.goalLinked ? '' : 'not '}linked to a goal`;
    }
    const after = then.rehearsedOutcome === 'UNDECIDED' ? 'cannot be decided'
      : doing(then.rehearsedOutcome, approverOf(then), first);
    return {
      edge: edge.id, requestId: request.id, key: request.key, count: hits.length,
      text: `${request.key} ${answer}${because ? ` because ${because}` : ''}. Without ${edge.without} it ${after}.`,
    };
  }
  return { edge: null, requestId: null, count: 0, text: 'No answer in this draft depends on Teamwork Graph: removing team or goal links changes none of them.' };
}

/* The announcement space: not chosen, no teams linked, could not be read, and live are different things. */
export function spaceState({ disabled, isLedger, server, spaceTeams = [], useSampleGraph, spaceId }) {
  const live = server?.sample ? null : server?.status;
  const count = spaceTeams.length;
  let id;
  if (disabled) id = 'removed';
  else if (isLedger) id = count ? 'sample' : 'empty';
  else if (live === 'unavailable') id = 'unavailable';
  else if ((live === 'live' || live === 'ok' || live === 'partial') && count) id = live === 'partial' ? 'partial' : 'live';
  else if (useSampleGraph && count) id = 'sample';
  else if (!spaceId || live === 'not_chosen') id = 'not-chosen';
  else id = 'empty';
  const label = {
    removed: 'Removed', sample: 'Sample', live: 'Live', partial: 'Partial',
    empty: 'No teams linked', 'not-chosen': 'Not chosen', unavailable: 'Could not be read',
  }[id];
  const words = {
    removed: 'Space team check removed',
    sample: `Sample space, ${plural(count, 'team')} linked`,
    live: `Live, ${plural(count, 'team')} linked`,
    partial: `Live, only some linked teams read (${count})`,
    empty: 'No teams linked to this space',
    'not-chosen': 'No announcement space chosen',
    unavailable: 'Could not be read, so space teams are unknown',
  }[id];
  return { id, label, words };
}
