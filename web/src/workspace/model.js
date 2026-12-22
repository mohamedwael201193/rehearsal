// Pure helpers for the workspace. No React, no DOM.
export const money = (n) => (Number.isFinite(n)
  ? `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}` : 'No amount');

export const VERDICT_WORDS = {
  AUTO_APPROVED: 'Approved', NEEDS_FINANCE: 'Finance', NEEDS_VP: 'VP', REFUSED: 'Refused', UNDECIDED: 'Undecided',
};

export const PROVENANCE_WORDS = {
  TEAMWORK_GRAPH_LIVE: 'Teamwork Graph', MANUAL_OVERRIDE: 'Set by hand', DEMO_LEDGER: 'Sample ledger', UNKNOWN: 'Unknown',
};

export const FACT_WORDS = {
  amount: 'the amount', currency: 'an amount in US dollars', team_membership: "the requester's team",
  vendor_status: 'the vendor status', category: 'the category', policy_coverage: 'a rule that covers it',
};

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function changeWords(trace) {
  const before = VERDICT_WORDS[trace.previousOutcome] ?? 'No record';
  const after = VERDICT_WORDS[trace.rehearsedOutcome];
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
    if (token.type === 'amount') editable = !token.scope;
    if (token.type === 'team') {
      editable = !seenTeams.has(token.value);
      seenTeams.add(token.value);
    }
    if (!editable || token.start < at) return;
    if (token.start > at) parts.push({ at, text: clause.rawText.slice(at - base, token.start - base) });
    parts.push({ at: token.start, text: token.rawText, token, index });
    at = token.end;
  });
  if (at < clause.span.end) parts.push({ at, text: clause.rawText.slice(at - base) });
  return parts;
}

// Step and range for the slider, fixed for as long as the popover is open.
export function sliderSpec(value) {
  const step = value < 200 ? 5 : value < 1000 ? 25 : value < 5000 ? 50 : value < 20000 ? 250 : 1000;
  const max = Math.ceil(Math.max(value * 3, 1000) / (step * 20)) * step * 20;
  return { min: 0, max, step };
}

export function parseAmount(raw) {
  const s = String(raw).replace(/[$,\s]/g, '');
  return /^\d+(\.\d{1,2})?$/.test(s) ? Number(s) : null;
}

export function publishBlockers(ast, result, ownerDecisions = {}) {
  const unparsed = ast.clauses.find((c) => c.enabled && c.kind === 'unparsed');
  if (unparsed) return { reason: 'Publishing waits until every sentence is understood.', clauseId: unparsed.id };
  const invalid = ast.diagnostics.find((d) => d.code === 'INVALID_RANGE');
  if (invalid) return { reason: 'Publishing waits until every amount range can match.', clauseId: invalid.clauseIds[0] };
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
