// Jira workflow gate (jira:workflowValidator "rehearsal-policy-gate").
// The issue being moved is checked against the published rule with the engine the rehearsal uses: no model call, no external host.
// It fails closed. A transition passes only when the rule was read, every fact it needs is known, and either no
// approval is needed or signed approvals cover everyone the rule names. Labels and other text on the issue prove nothing.
// Team and goal facts come from Teamwork Graph: read live as the person moving the issue where Forge allows it, else from
// facts the app signed when someone last opened the issue's Rule check. Which facts were read is never put in the message.
import { FACT_WORDS } from '../engine/replay-engine.js';
import { sha256, canonicalJson } from '../engine/receipt.js';
import { ISSUE_KEY } from './jira-adapter.js';
import { FACTS_TTL_MS, receiptFailures, receiptId } from './approval-receipt.js';
import { NO_GRAPH_FACTS, graphNeeds, mergeFacts, readGraphFacts, signedFacts } from './gate-facts.js';
import { judge, outstanding } from './approvals.js';

export const GATE_GRAPH_MS = 5000;
const ALLOW = Object.freeze({ result: true });

export function ruleTitle(rule) {
  const first = String(rule?.policyText ?? '').split('\n').map((l) => l.trim()).find(Boolean);
  if (!first) return 'published rule';
  return 'published rule starting "' + (first.length > 60 ? first.slice(0, 59) + '…' : first) + '"';
}

export function decisionId(rule, issueKey, result, reason) {
  return sha256(canonicalJson({ rule: rule?.digest ?? null, issueKey, result, reason })).slice(0, 10);
}

const list = (names, mode) => names.join(mode === 'any' ? ' or ' : ' and ');
const factList = (facts) => facts.map((f) => FACT_WORDS[f] ?? f).join(', ');

/* `graphAs(accountId)` gives a graph client bound to that person, or null. `witness(record)` compares a receipt with
   its copy in Teamwork Graph: 'MATCHES', 'DIFFERS', 'WITHDRAWN', 'NOT_WRITTEN' when the graph never took a copy, or
   'READ_FAILED' when it did and the copy could not be read now. Only the first and NOT_WRITTEN let a receipt count. */
export function createPolicyValidator({ storage, appJira, graphAs = () => null, witness = null, now = Date.now, log = console }) {
  async function decide(payload) {
    const rule = await storage.getActiveRule();
    if (!rule?.policyText) return { code: 'NO_RULE', block: 'No spending rule is published, so nothing can be checked. Publish a rule, or remove this gate from the workflow' };

    const issueKey = payload?.issue?.key;
    if (typeof issueKey !== 'string' || !ISSUE_KEY.test(issueKey)) {
      return { rule, code: 'NO_ISSUE', block: 'The issue could not be identified. Put this gate on a transition of an existing issue, such as Approve, not on Create' };
    }
    // An administrator limited the rule to one project, so other projects are outside it by decision, not by default.
    if (rule.projectKey && rule.projectKey.toUpperCase() !== issueKey.split('-')[0].toUpperCase()) return { rule, issueKey, code: 'OTHER_PROJECT', silent: true };

    // Read as the app, with the values typed on the transition screen laid over it: they are saved if the move is allowed.
    const request = await appJira.fetchGateIssue(issueKey, payload.modifiedFields ?? {});
    if (!request) return { rule, issueKey, code: 'UNREADABLE', block: 'The issue could not be read as a purchase request' };

    const secret = await storage.getSigningKey();
    const at = now();
    const signed = secret
      ? signedFacts(await storage.getGateFacts(issueKey), { secret, issueKey, rule, requesterId: request.requester?.accountId ?? null, now: at }) : null;
    let judged = await judge({ rule, request, facts: NO_GRAPH_FACTS, jira: appJira });
    const need = graphNeeds(judged.ast);
    let factsFrom = 'not needed';
    if (!judged.unread.length && (need.teams || need.goals)) {
      const client = graphAs(payload?.user?.accountId ?? null);
      const overrides = await storage.getOverrides([request.requester?.accountId].filter(Boolean)).catch(() => ({}));
      const live = client
        ? await readGraphFacts({ twg: client, ast: judged.ast, request, cloudId: payload?.context?.cloudId ?? null, overrides, timeLimitMs: GATE_GRAPH_MS })
        : NO_GRAPH_FACTS;
      const facts = mergeFacts(live, signed);
      const usedLive = live.teams !== null || live.goalLinked !== null;
      factsFrom = usedLive ? 'live' : facts.teams !== null || facts.goalLinked !== null ? 'signed' : 'none';
      judged = await judge({ rule, request, facts, jira: appJira, graph: client ? { twg: client, cloudId: payload?.context?.cloudId ?? null } : null });
    }
    const base = { rule, issueKey, request, factsFrom, verdict: judged.outcome.verdict, clauseText: judged.clauseText };

    if (judged.unread.length) return { ...base, code: 'RULE_UNREAD', block: 'A sentence of the published rule could not be read, so this request cannot be checked' };
    if (judged.outcome.verdict === 'UNDECIDED') {
      const missing = judged.outcome.missingFacts ?? [];
      const graph = missing.some((f) => ['team_membership', 'goal_link', 'goal_health'].includes(f));
      return {
        ...base, code: 'MISSING_FACT', missingFacts: missing,
        block: `This request cannot be checked yet. Missing: ${factList(missing)}. Add it to the issue${graph ? ', or open Rule check on the issue so team and goal links are read,' : ''} and try again`,
      };
    }
    if (judged.outcome.verdict === 'REFUSED') return { ...base, code: 'REFUSED', block: `Refused by policy: ${judged.clauseText}. No approval can let it through` };

    const approvers = await storage.getApprovers();
    if (outstanding(judged, [], approvers).missing.length === 0) return { ...base, code: 'NO_APPROVAL_NEEDED' };

    const problems = [];
    const holding = [];
    for (const record of await storage.getApprovals(issueKey)) {
      const failures = receiptFailures(record, { secret, issueKey, rule, request, approvers, now: at });
      if (!failures.length && witness) {
        const seen = await witness(record).catch(() => 'READ_FAILED');
        if (seen === 'DIFFERS') failures.push('its copy in Teamwork Graph says something else');
        if (seen === 'WITHDRAWN') failures.push('it was withdrawn');
        if (seen === 'READ_FAILED') failures.push('its copy in Teamwork Graph could not be read, so a withdrawal cannot be ruled out. Try again in a minute');
      }
      if (!failures.length) {
        const membership = await stillInTeam(record.body);
        if (membership === 'LEFT') failures.push(`the approver is no longer in ${record.body.teamName}`);
        // Membership was read when they signed. Without a new reading that counts for a day, like the other graph facts.
        if (membership === 'UNKNOWN' && !(at - Date.parse(record.body.issuedAt) < FACTS_TTL_MS)) failures.push(`it could not be confirmed that the approver is still in ${record.body.teamName}`);
      }
      if (failures.length) problems.push(failures[0]);
      else holding.push(record);
    }
    const open = outstanding(judged, holding, approvers);
    if (!open.missing.length) return { ...base, code: 'APPROVED', receipts: holding.map(receiptId) };
    const wanted = judged.assumed.length
      ? `Someone who approves has to confirm that "${judged.assumed[0]}" does not apply`
      : `Needs ${list(open.missing, open.mode)} approval: ${judged.clauseText ?? 'no single sentence recorded'}`;
    return {
      ...base, code: problems.length ? 'APPROVAL_INVALID' : 'APPROVAL_MISSING', problems,
      block: `${wanted}${problems.length ? `. The approval on this issue does not count: ${problems[0]}` : ''}. An approver signs it in Rule check on the issue`,
    };
  }

  /* 'IN', 'LEFT' or 'UNKNOWN'. A finished reading that lists no team at all means the approver left it too. */
  async function stillInTeam({ approver, teamId }) {
    const client = graphAs(approver);
    if (!client) return 'UNKNOWN';
    try {
      const found = await client.resolveTeams([approver], { viewerId: null, timeLimitMs: 3000 });
      const read = found.byAccount[approver];
      if (read?.teams) return found.teamAris.some((t) => t.id === teamId) ? 'IN' : 'LEFT';
      if (read?.reason === 'NO_ROWS') return 'LEFT';
    } catch { /* not known */ }
    return 'UNKNOWN';
  }

  return async function validatePolicyTransition(payload = {}) {
    let outcome;
    try {
      outcome = await decide(payload ?? {});
    } catch (err) {
      log?.error?.(`Rehearsal policy gate could not check the transition, so it was blocked: ${err?.message ?? err}`);
      outcome = { issueKey: payload?.issue?.key ?? null, code: 'CHECK_FAILED', block: 'The check could not be completed. Try again in a minute' };
    }
    const { rule, issueKey, code, block, silent } = outcome;
    const reference = decisionId(rule, issueKey ?? null, !block, code);
    if (!silent && issueKey) {
      try {
        await storage.saveGateDecision({
          issueKey, allowed: !block, code, reference, verdict: outcome.verdict ?? null, factsFrom: outcome.factsFrom ?? null,
          missingFacts: outcome.missingFacts ?? [], problems: outcome.problems ?? [], receipts: outcome.receipts ?? [], ruleDigest: rule?.digest ?? null,
        });
      } catch { /* the record never changes the answer */ }
    }
    return block ? { result: false, errorMessage: `Blocked by Rehearsal (${ruleTitle(rule)}). ${block.replace(/\.$/, '').replace(/\.\. /g, '. ')}. Reference: ${reference}.` } : { ...ALLOW };
  };
}
