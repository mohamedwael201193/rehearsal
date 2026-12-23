// Approving a request: who may sign, what they sign, and where the receipt is kept.
// Runs in the approver's own session, so Teamwork Graph answers with that person's access. The approver's role
// comes from the Atlassian team an administrator chose for it, never from a name typed on an issue.
import { randomBytes } from 'node:crypto';
import { compileRule } from './rule.js';
import { evaluateRequest } from '../engine/replay-engine.js';
import { testOpenScope } from '../engine/open-scope.js';
import { historyFor } from './history.js';
import { needsConsent } from './http.js';
import {
  APPROVAL_SCHEMA, APPROVAL_TTL_MS, FACTS_SCHEMA, FACTS_TTL_MS, isOwnRequest, receiptFailures, receiptId, requestFactsHash, roleKey, sign,
} from './approval-receipt.js';
import { compactFacts, historyFacts, readGraphFacts } from './gate-facts.js';

const TIER_ROLE = { NEEDS_VP: 'VP', NEEDS_FINANCE: 'Finance' };
export const fail = (code, message) => Object.assign(new Error(message), { code });

/* The approvers one answer asks for: { names, mode }. */
export const approversOf = (outcome) => ({
  names: outcome.approvers ?? [outcome.approver ?? TIER_ROLE[outcome.verdict]].filter(Boolean),
  mode: outcome.approversMode ?? 'all',
});

/* Every approver the rule can name, for the administrator's list. */
export function rolesInRule(ast) {
  const names = new Map();
  for (const c of ast.clauses) {
    if (c.enabled === false || !['rule', 'fallback'].includes(c.kind) || !TIER_ROLE[c.verdict]) continue;
    for (const name of approversOf(c).names) if (!names.has(roleKey(name))) names.set(roleKey(name), name);
  }
  return [...names].map(([key, name]) => ({ key, name }));
}

/* Every limiting phrase of the rule: whether it stands in an exception, and whether its sentence lifts approval. */
const scopeEntries = (ast) => ast.clauses.filter((c) => c.enabled !== false && ['rule', 'fallback'].includes(c.kind)).flatMap((c) => {
  const auto = c.verdict === 'AUTO_APPROVED';
  const of = (conditions, exception) => (conditions?.scopeText ?? []).map((text) => ({ text, auto, exception, hasAmount: Boolean(conditions.amount || conditions.cap) }));
  return [...of(c.conditions, false), ...(c.exceptions ?? []).flatMap((x) => of(x.conditions, true))];
});
const strictScopes = (ast, request) => scopeEntries(ast)
  .filter(({ auto, exception, text, hasAmount }) => auto === exception && testOpenScope(request, text, { hasAmount }).state !== false).map((e) => e.text);

/* The one evaluation behind the panel, the signature and the gate. An unread sentence or a missing fact is never an answer. */
export async function judge({ rule, request, facts, jira, graph = null }) {
  const ast = compileRule(rule);
  const unread = ast.clauses.filter((c) => c.enabled !== false && c.kind === 'unparsed').map((c) => c.rawText);
  if (unread.length) return { ast, outcome: { verdict: 'UNDECIDED', matchedClauseId: null, missingFacts: ['policy_coverage'] }, unread, assumed: [], clauseText: null };
  const full = { ...request, ...facts };
  const history = await historyFor(ast, full, { jira, projectKey: rule.projectKey });
  if (history.history && graph?.twg) history.history = await historyFacts(ast, history.history, graph).catch(() => history.history);
  let outcome = evaluateRequest(ast, full, history);
  if (outcome.verdict === 'UNDECIDED' && outcome.missingFacts?.every((f) => f === 'scope')) {
    // Only "is this about X?" is open, and the request mentions X. Read it the strict way: what asks for an approval
    // applies, what lifts one does not. The approver then looks. A refusal is not made on a mention alone.
    const strict = evaluateRequest(ast, { ...full, scopes: strictScopes(ast, full) }, history);
    if (['NEEDS_FINANCE', 'NEEDS_VP'].includes(strict.verdict)) outcome = strict;
  }
  const clause = ast.clauses.find((c) => c.id === outcome.matchedClauseId) ?? null;
  // Limiting words the request does not mention are taken as "does not apply" in a rehearsal. A live approval
  // may not rest on that alone: someone who may approve has to look.
  const assumed = outcome.verdict !== 'AUTO_APPROVED' ? [] : scopeEntries(ast)
    .filter(({ auto, exception }) => auto === exception)
    .filter(({ text, hasAmount }) => testOpenScope(full, text, { hasAmount }).assumed === 'notMentioned').map((e) => e.text);
  return { ast, outcome, unread, assumed: [...new Set(assumed)], clauseText: clause?.rawText?.replace(/\s+/g, ' ').trim() ?? null };
}

/* Which approvals are still missing. `receipts` are those that hold. */
export function outstanding({ outcome, assumed }, receipts, approvers) {
  const signed = new Set(receipts.map((r) => r.body.role));
  if (outcome.verdict === 'AUTO_APPROVED') {
    if (!assumed.length) return { names: [], mode: 'all', missing: [] };
    const names = Object.values(approvers).map((a) => a.name);
    return { names, mode: 'any', missing: signed.size ? [] : names.length ? names : ['an approver'] };
  }
  const { names, mode } = approversOf(outcome);
  const open = names.filter((n) => !signed.has(roleKey(n)));
  return { names, mode, missing: mode === 'any' && open.length < names.length ? [] : open };
}

export function createApprovalService({ storage, jira, twg, publish = null, now = Date.now }) {
  const load = async (issueKey, viewerId, cloudId) => {
    const rule = await storage.getActiveRule();
    if (!rule?.policyText) throw fail('BAD_INPUT', 'No spending rule is published yet.');
    const request = await jira.fetchGateIssue(issueKey);
    if (!request) throw fail('BAD_INPUT', 'This issue could not be read as a purchase request.');
    const ast = compileRule(rule);
    const overrides = await storage.getOverrides([request.requester?.accountId].filter(Boolean)).catch(() => ({}));
    const facts = await readGraphFacts({ twg, ast, request, cloudId, viewerId, overrides });
    const judged = await judge({ rule, request, facts, jira, graph: { twg, viewerId, cloudId } });
    const approvers = await storage.getApprovers();
    return { rule, request, facts, judged, approvers };
  };
  const inScope = (rule, issueKey) => !rule.projectKey || rule.projectKey.toUpperCase() === issueKey.split('-')[0].toUpperCase();

  /* The viewer's own teams, by id, read now: a cached answer could outlive a removal. */
  async function viewerTeams(viewerId) {
    try {
      const found = await twg.resolveTeams([viewerId], { viewerId: null, timeLimitMs: 5000 });
      return found.byAccount[viewerId]?.teams ? new Set(found.teamAris.map((t) => t.id)) : null;
    } catch (err) {
      if (needsConsent(err)) throw err;
      return null;
    }
  }

  async function heldReceipts({ rule, request, approvers, issueKey }) {
    const secret = await storage.getSigningKey();
    const records = await storage.getApprovals(issueKey);
    return records.map((record) => ({
      record, failures: receiptFailures(record, { secret, issueKey, rule, request, approvers, now: now() }),
    }));
  }

  const shown = ({ record, failures }, viewerId) => ({
    id: receiptId(record), role: record.body?.roleName ?? null, team: record.body?.teamName ?? null, approver: record.body?.approver ?? null,
    amount: record.body?.amount ?? null, currency: record.body?.currency ?? 'USD', issuedAt: record.body?.issuedAt ?? null,
    expiresAt: record.body?.expiresAt ?? null, valid: failures.length === 0, failures,
    mine: Boolean(viewerId) && record.body?.approver === viewerId,
  });

  async function describe(state, { issueKey, viewerId }) {
    const { rule, request, judged, approvers } = state;
    const held = await heldReceipts({ rule, request, approvers, issueKey });
    const need = outstanding(judged, held.filter((h) => !h.failures.length).map((h) => h.record), approvers);
    const { verdict, missingFacts = [] } = judged.outcome;
    let why = null;
    let roles = [];
    if (!inScope(rule, issueKey)) why = 'The published rule covers another project.';
    else if (verdict === 'REFUSED') why = 'The rule refuses this request. No approval can let it through.';
    else if (verdict === 'UNDECIDED') why = 'A missing fact has to be added before anyone can approve.';
    else if (!need.missing.length) why = verdict === 'AUTO_APPROVED' ? 'The rule needs no approval here.' : 'Every approval the rule asks for is signed.';
    else if (isOwnRequest(request, viewerId)) why = 'You made this request, so someone else has to approve it.';
    else {
      const mapped = need.missing.map((name) => ({ name, key: roleKey(name), held: approvers[roleKey(name)] }));
      const unmapped = mapped.filter((m) => !m.held);
      const mine = mapped.some((m) => m.held) ? await viewerTeams(viewerId) : new Set();
      roles = mine ? mapped.filter((m) => m.held && mine.has(m.held.teamId)) : [];
      if (!roles.length) {
        why = !mine ? 'Teamwork Graph did not say which teams you are in, so your role cannot be confirmed.'
          : unmapped.length ? `No team is set to approve for ${unmapped.map((m) => m.name).join(', ')}. An administrator sets it in Jira & Setup.`
            : `Only members of ${mapped.map((m) => m.held.teamName).join(', ')} can approve this.`;
      }
    }
    return {
      canSign: roles.length > 0, roles: roles.map((r) => r.name), why,
      needs: { names: need.names, mode: need.mode, missing: need.missing },
      verdict, missingFacts, assumed: judged.assumed, receipts: held.map((h) => shown(h, viewerId)),
      seen: { amount: request.amount ?? null, currency: request.currency ?? 'USD', policyDigest: rule.digest, factsHash: requestFactsHash(request) },
      private: { roles },
    };
  }
  const open = ({ private: _hidden, ...rest }) => rest;

  /* Signed graph facts let the gate use what this session was allowed to read. They hold no names and expire in a day. */
  async function saveFacts({ rule, request, facts }, issueKey) {
    const secret = await storage.ensureSigningKey();
    const at = now();
    await storage.saveGateFacts(issueKey, sign(secret, {
      schema: FACTS_SCHEMA, issueKey, policyDigest: rule.digest, requester: request.requester?.accountId ?? null,
      facts: compactFacts(facts), readAt: new Date(at).toISOString(), expiresAt: new Date(at + FACTS_TTL_MS).toISOString(),
    }));
  }

  return {
    async state({ issueKey, viewerId, cloudId, record = true }) {
      const loaded = await load(issueKey, viewerId, cloudId);
      if (record) try { await saveFacts(loaded, issueKey); } catch { /* the gate then reads the graph itself or blocks */ }
      return open(await describe(loaded, { issueKey, viewerId }));
    },

    /* `seen` is what the approver had on screen. If anything moved since, nothing is signed. */
    async approve({ issueKey, viewerId, cloudId, seen }) {
      const loaded = await load(issueKey, viewerId, cloudId);
      const before = await describe(loaded, { issueKey, viewerId });
      if (!before.canSign) throw fail('FORBIDDEN', before.why);
      if (['amount', 'currency', 'policyDigest', 'factsHash'].some((k) => seen?.[k] !== before.seen[k])) {
        throw fail('CONFLICT', 'The request or the rule changed while you were reading. Check it again before approving.');
      }
      const { rule, request, facts, judged, approvers } = loaded;
      const secret = await storage.ensureSigningKey();
      const at = now();
      const records = before.private.roles.map(({ key, name }) => sign(secret, {
        schema: APPROVAL_SCHEMA, issueKey, policyDigest: rule.digest, amount: request.amount ?? null, currency: request.currency ?? 'USD',
        factsHash: requestFactsHash(request), verdict: judged.outcome.verdict, approver: viewerId,
        role: key, roleName: name, teamId: approvers[key].teamId, teamName: approvers[key].teamName,
        nonce: randomBytes(12).toString('hex'), issuedAt: new Date(at).toISOString(), expiresAt: new Date(at + APPROVAL_TTL_MS).toISOString(),
      }));
      const kept = (await storage.getApprovals(issueKey)).filter((r) => !records.some((n) => n.body.role === r.body?.role));
      await storage.saveApprovals(issueKey, [...kept, ...records]);
      await saveFacts(loaded, issueKey).catch(() => {});
      if (publish) for (const record of records) await publish({ record, rule, request, clauseText: judged.clauseText }).catch(() => {});
      return open(await describe(loaded, { issueKey, viewerId }));
    },

    /* The person who signed can take it back. */
    async withdraw({ issueKey, viewerId, cloudId, id }) {
      const loaded = await load(issueKey, viewerId, cloudId);
      const records = await storage.getApprovals(issueKey);
      const mine = records.find((r) => receiptId(r) === id && r.body?.approver === viewerId);
      if (!mine) throw fail('FORBIDDEN', 'Only the person who signed can withdraw an approval.');
      await storage.saveApprovals(issueKey, records.filter((r) => r !== mine));
      if (publish) await publish({ record: mine, rule: loaded.rule, request: loaded.request, clauseText: loaded.judged.clauseText, withdrawn: true }).catch(() => {});
      return open(await describe(loaded, { issueKey, viewerId }));
    },
  };
}
