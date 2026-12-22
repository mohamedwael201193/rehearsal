// Optional Jira workflow gate (jira:workflowValidator "rehearsal-policy-gate").
// Checks the issue being moved against the active published spending rule with the same deterministic
// engine as the rehearsal: no model call, no external host.
// Privacy boundary: the gate runs as the app and NEVER queries Teamwork Graph, so it never reads or
// leaks any person's graph data. Facts that only the graph can settle (team, goal) stay unknown.
// Safe default: it blocks only clear violations and lets everything else through (fail-open).
import { compilePolicy } from '../engine/policy-compiler.js';
import { gateOutcome } from '../engine/replay-engine.js';
import { sha256, canonicalJson } from '../engine/receipt.js';
import { mapIssue, ISSUE_KEY } from './jira-adapter.js';
import { historyFor } from './history.js';

export const BYPASS_LABELS = ['rehearsal-approved', 'finance-approved'];
export const BLOCKING_VERDICTS = new Set(['REFUSED', 'NEEDS_VP', 'NEEDS_FINANCE']);
export const VERDICT_LABELS = {
  REFUSED: 'Refused by policy',
  NEEDS_VP: 'Needs VP approval',
  NEEDS_FINANCE: 'Needs Finance review',
  AUTO_APPROVED: 'Auto-approved',
  UNDECIDED: 'Undecided',
};
const ALLOW = Object.freeze({ result: true });

const labelsOf = (issue) => (Array.isArray(issue?.fields?.labels) ? issue.fields.labels : []);
const hasBypass = (labels) => labels.some((l) => BYPASS_LABELS.includes(String(l).trim().toLowerCase()));

export function ruleTitle(rule) {
  if (rule?.title) return String(rule.title).slice(0, 80);
  const first = String(rule?.policyText ?? '').split('\n').map((l) => l.trim()).find(Boolean);
  if (!first) return 'published rule';
  return 'published rule starting "' + (first.length > 60 ? first.slice(0, 59) + '…' : first) + '"';
}

export function gateReceipt(rule, issueKey, verdict, clauseText) {
  return sha256(canonicalJson({ rule: rule?.digest ?? null, issueKey, verdict, clause: clauseText ?? null })).slice(0, 10);
}

export function createPolicyValidator({ storage, appJira, log = console }) {
  return async function validatePolicyTransition(payload = {}) {
    try {
      const rule = await storage.getActiveRule();
      if (!rule?.policyText) return ALLOW;

      const issueKey = payload?.issue?.key;
      if (typeof issueKey !== 'string' || !ISSUE_KEY.test(issueKey)) return ALLOW;

      const projectKey = payload?.issue?.fields?.project?.key || issueKey.split('-')[0];
      if (rule.projectKey && projectKey && rule.projectKey.toUpperCase() !== projectKey.toUpperCase()) return ALLOW;

      // Read the issue as the app so labels and custom amount fields are current and complete.
      let request = null;
      let labels = labelsOf(payload.issue);
      let fetched = null;
      if (typeof appJira?.fetchGateIssue === 'function') {
        fetched = await appJira.fetchGateIssue(issueKey).catch(() => null);
      }
      if (fetched) {
        request = fetched.request;
        labels = fetched.labels;
      } else if (payload?.issue?.fields) {
        request = mapIssue({ id: payload.issue.id ?? issueKey, key: issueKey, fields: payload.issue.fields }, {});
      }
      if (!request) return ALLOW;
      if (hasBypass(labels)) return ALLOW;

      // No graph facts: team and goal stay unknown on purpose (see privacy boundary above).
      const ast = compilePolicy(rule.policyText, { knownTeams: rule.knownTeams ?? [] });
      // A sentence that cannot be read could be the one that allows this, so nothing is blocked.
      if (ast.clauses.some((c) => c.enabled !== false && c.kind === 'unparsed')) return ALLOW;
      const options = await historyFor(ast, request, { jira: appJira, projectKey: rule.projectKey });
      const outcome = gateOutcome(ast, { ...request, teams: null, goalLinked: null, goals: [] }, BLOCKING_VERDICTS, options);
      if (!outcome.certain || !BLOCKING_VERDICTS.has(outcome.verdict)) return ALLOW;

      const clause = ast.clauses.find((c) => c.id === outcome.matchedClauseId) ?? null;
      const clauseText = String(clause?.rawText ?? 'no single sentence recorded').replace(/\s+/g, ' ').trim();
      const receipt = gateReceipt(rule, issueKey, outcome.verdict, clauseText);
      return {
        result: false,
        errorMessage: 'Blocked by Rehearsal policy (' + ruleTitle(rule) + '): ' + (outcome.approver ? 'Needs ' + outcome.approver + ' approval' : VERDICT_LABELS[outcome.verdict])
          + ' — ' + clauseText + '. Receipt: ' + receipt
          + '. Add the label rehearsal-approved after approval to continue.',
      };
    } catch (err) {
      // An optional gate must never break a workflow it cannot evaluate.
      log?.error?.('Rehearsal policy gate could not evaluate the transition; allowing it: ' + (err?.message ?? err));
      return ALLOW;
    }
  };
}
