/* What the live Jira load is missing, for the notices in the app shell. */
export function jiraEmpty(r) {
  return r.run?.mode === 'jira' && !r.requests.length && r.status !== 'loading';
}

export function amountDiagnostic(r) {
  if (r.run?.mode !== 'jira' || !r.requests.length) return null;
  const loaded = r.requests.length;
  const unmeasured = (q) => (!Number.isFinite(q.amount) || q.amount === 0) && !Number.isFinite(q.percent) && !Number.isFinite(q.days);
  const missing = r.requests.filter((q) => unmeasured(q) || !q.previousOutcome).length;
  if (!missing) return null;
  const issues = loaded === 1 ? '1 Jira issue loaded' : loaded + ' Jira issues loaded';
  const them = missing === 1 ? '1 has' : missing + ' have';
  return issues + ', but ' + them + ' no dollar amount or decision field yet. Rehearsal reads amounts like $1,250 from issue summaries, descriptions or custom fields.';
}

/* How many live Jira issues carry no amount or decision yet, for the quiet header badge. */
export function missingAmountCount(r) {
  if (r.run?.mode !== 'jira' || !r.requests.length) return 0;
  const unmeasured = (q) => (!Number.isFinite(q.amount) || q.amount === 0) && !Number.isFinite(q.percent) && !Number.isFinite(q.days);
  return r.requests.filter((q) => unmeasured(q) || !q.previousOutcome).length;
}

export function unresolvedCount(r) {
  const traces = r.result?.traces ?? [];
  return traces.filter((t) => t.rehearsedOutcome === 'UNDECIDED' && !r.ownerDecisions?.[t.requestId]).length;
}

/* The top-bar action mirrors the readiness card, so the two never disagree. */
export function publishAction(r) {
  const total = r.result?.summary?.total ?? r.requests.length;
  if (!total) return { kind: 'empty', label: 'Publish with proof', disabled: true, title: 'Load requests before publishing' };
  if (r.policy && !r.policy.canReplay) return { kind: 'blocked', label: 'Fix the draft first', disabled: false, title: 'The rule cannot be replayed yet' };
  const open = unresolvedCount(r);
  if (open > 0) {
    const word = open === 1 ? 'undecided request' : 'undecided requests';
    return { kind: 'resolve', label: 'Resolve ' + open + ' undecided', disabled: false, title: 'Resolve ' + open + ' ' + word + ' before publishing' };
  }
  const blocked = (r.ast?.clauses ?? []).some((c) => c.enabled && c.kind === 'unparsed')
    || (r.ast?.diagnostics ?? []).some((d) => ['INVALID_RANGE', 'INVALID_RATE', 'DUPLICATE_RATE'].includes(d.code));
  if (blocked) return { kind: 'blocked', label: 'Fix the draft first', disabled: false, title: 'A sentence blocks publishing' };
  return { kind: 'publish', label: 'Publish with proof', disabled: false, title: 'Publish the receipt to Confluence' };
}
