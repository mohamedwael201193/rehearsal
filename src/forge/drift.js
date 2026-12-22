// Live rule-check on every Jira purchase request + weekly drift summary.
// Privacy boundary: event triggers run asApp() and NEVER query Teamwork Graph.
// Graph-dependent verdicts are resolved asUser() when a person opens the issue, using only their access.
import { compilePolicy } from '../engine/policy-compiler.js';
import { evaluateRequest, usesGoalHealth } from '../engine/replay-engine.js';
import { attachGoalStates, POLICY_GOAL_LIMIT } from './goal-health.js';
import { needsConsent } from './http.js';
import { historyFor, capNeeds } from './history.js';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const GRAPH_FACTS = new Set(['team_membership', 'goal_link', 'goal_health']);

export function compareOutcome(verdict, humanOutcome) {
  if (!verdict || verdict === 'UNDECIDED') return 'UNDECIDED';
  if (!humanOutcome) return 'PENDING_HUMAN';
  return verdict === humanOutcome ? 'MATCHES' : 'DIFFERS';
}

// Stored records were written by the app, so only issues the person asking can open are reported.
export const readableIssueKeys = (jira) => async (keys) => {
  try {
    const found = await jira.fetchRequests({ issueKeys: keys });
    return new Set(found.requests.map((r) => r.key));
  } catch (err) {
    if (needsConsent(err) || !/None of the requested issues/.test(err?.message)) throw err;
    return new Set();
  }
};

export const purchaseRequestKeys = (jira) => async (projectKey) =>
  new Set((await jira.fetchRequests(projectKey ? { projectKey } : {})).requests.map((r) => r.key));

export function createDriftService({ storage, appJira, userJira, twg, now = Date.now }) {
  async function onRequestEvent(event) {
    const activeRule = await storage.getActiveRule();
    if (!activeRule?.policyText) return { skipped: 'no_active_rule' };

    const issueKey = event?.issue?.key;
    const projectKey = event?.issue?.fields?.project?.key
      || (typeof issueKey === 'string' ? issueKey.split('-')[0] : null);
    if (!issueKey) return { skipped: 'missing_issue_key' };
    if (activeRule.projectKey && projectKey && activeRule.projectKey.toUpperCase() !== projectKey.toUpperCase()) {
      return { skipped: 'other_project', issueKey, projectKey };
    }

    const request = await appJira.fetchSingleRequest(issueKey);
    if (!request) return { skipped: 'unmapped_issue', issueKey };

    const ast = compilePolicy(activeRule.policyText, { knownTeams: activeRule.knownTeams ?? [] });
    const outcome = evaluateRequest(ast, request, await historyFor(ast, request, { jira: appJira, projectKey: activeRule.projectKey }));
    const needsGraph = outcome.verdict === 'UNDECIDED'
      && (outcome.missingFacts ?? []).some((f) => GRAPH_FACTS.has(f));
    const matched = ast.clauses.find((c) => c.id === outcome.matchedClauseId) ?? null;

    const record = {
      issueKey,
      projectKey: projectKey || activeRule.projectKey || null,
      summary: request.summary || '',
      amount: request.amount ?? null,
      currency: request.currency ?? 'USD',
      ruleDigest: activeRule.digest,
      status: needsGraph ? 'WAITING_FOR_GRAPH' : 'DECIDED',
      verdict: outcome.verdict,
      decidingSentence: matched?.rawText ?? null,
      missingFacts: outcome.missingFacts ?? [],
      humanOutcome: request.previousOutcome ?? null,
      comparison: needsGraph ? 'WAITING_FOR_GRAPH' : compareOutcome(outcome.verdict, request.previousOutcome),
      note: needsGraph ? 'Waiting for team or goal' : null,
      recordedAt: new Date(now()).toISOString(),
    };

    await storage.saveDriftRecord(issueKey, record);
    return { saved: true, record };
  }

  /* Runs inside the resolver asUser(). Resolves Teamwork Graph facts for this viewer only; never caches across users. */
  async function getIssueCheck({ issueKey, viewerId, cloudId }) {
    const activeRule = await storage.getActiveRule();
    if (!activeRule?.policyText) {
      return { hasActiveRule: false, issueKey: issueKey || null };
    }
    if (!issueKey) {
      return { hasActiveRule: true, issueKey: null, error: 'No issue key in context.' };
    }

    const baseRequest = await userJira.fetchSingleRequest(issueKey);
    if (!baseRequest) {
      return { hasActiveRule: true, issueKey, error: 'This issue could not be read as a purchase request.' };
    }

    const overrides = await storage.getOverrides([baseRequest.requester?.accountId].filter(Boolean)).catch(() => ({}));
    // Time limits keep the three lookups inside Forge's 25 second limit.
    const teamRes = await twg.resolveTeams(
      [baseRequest.requester?.accountId].filter(Boolean),
      { viewerId, overrides, timeLimitMs: 8000 }
    );
    const foundTeam = teamRes.byAccount[baseRequest.requester?.accountId];

    const goalRes = await twg.requestGoals([baseRequest.id], { cloudId, timeLimitMs: 5000 });
    const issueGoals = goalRes.rows?.[baseRequest.id] ?? [];
    const goalLinked = issueGoals.length > 0 ? true : (goalRes.anyGoalFound ? false : null);

    let request = {
      ...baseRequest,
      teams: foundTeam?.teams ?? null,
      teamProvenance: foundTeam?.teams ? foundTeam.provenance : 'UNKNOWN',
      goalLinked,
      goals: issueGoals,
      goalProvenance: goalLinked === null ? 'UNKNOWN' : 'TEAMWORK_GRAPH_LIVE',
    };

    const knownTeams = [...new Set([...(activeRule.knownTeams ?? []), ...(request.teams ?? [])])].sort();
    const ast = compilePolicy(activeRule.policyText, { knownTeams });
    if (usesGoalHealth(ast)) {
      [request] = (await attachGoalStates([request], { twg, needsConsent, limit: POLICY_GOAL_LIMIT, timeLimitMs: 4000 })).requests;
    }
    const options = await historyFor(ast, request, { jira: userJira, projectKey: activeRule.projectKey });
    if (options.history) options.history = await withGraphFacts(ast, options.history, { viewerId, cloudId });
    let outcome = evaluateRequest(ast, request, options);
    // A published sentence that cannot be read now could change the answer, so no answer is given.
    const notUnderstood = ast.clauses.filter((c) => c.enabled !== false && c.kind === 'unparsed').map((c) => c.rawText);
    if (notUnderstood.length) {
      outcome = { verdict: 'UNDECIDED', matchedClauseId: null, missingFacts: ['policy_coverage'] };
    }
    const matched = ast.clauses.find((c) => c.id === outcome.matchedClauseId) ?? null;

    return {
      hasActiveRule: true,
      issueKey,
      summary: request.summary,
      amount: request.amount,
      currency: request.currency ?? 'USD',
      percent: request.percent ?? null,
      days: request.days ?? null,
      attendees: request.attendees ?? null,
      verdict: outcome.verdict,
      approver: outcome.approver ?? null,
      ...(outcome.approvers ? { approvers: outcome.approvers } : {}),
      ...(outcome.periodSpend ? { periodSpend: outcome.periodSpend } : {}),
      ...(outcome.fx ? { fx: outcome.fx } : {}),
      notUnderstood,
      decidingSentence: matched?.rawText ?? null,
      missingFacts: outcome.missingFacts ?? [],
      humanOutcome: request.previousOutcome ?? null,
      comparison: compareOutcome(outcome.verdict, request.previousOutcome),
      ruleDigest: activeRule.digest,
      pageId: activeRule.pageId ?? null,
      publishedAt: activeRule.publishedAt ?? null,
      teams: request.teams,
      goals: request.goals,
    };
  }

  /* Team and goal facts for the history, as this viewer, only when a cap counts by them. */
  async function withGraphFacts(ast, history, { viewerId, cloudId }) {
    const needs = capNeeds(ast);
    let out = history;
    if (needs.teams) {
      const res = await twg.resolveTeams(out.map((r) => r.requester?.accountId), { viewerId, timeLimitMs: 3000 });
      out = out.map((r) => ({ ...r, teams: res.byAccount[r.requester?.accountId]?.teams ?? null }));
    }
    if (needs.goals) {
      const res = await twg.requestGoals(out.map((r) => r.id), { cloudId, timeLimitMs: 3000 });
      out = out.map((r) => {
        const goals = res.rows?.[r.id];
        const goalLinked = goals?.length ? true : (goals && res.anyGoalFound ? false : null);
        return { ...r, goals: goals ?? [], goalLinked };
      });
      if (usesGoalHealth(ast)) {
        out = (await attachGoalStates(out, { twg, needsConsent, limit: POLICY_GOAL_LIMIT, timeLimitMs: 2000 })).requests;
      }
    }
    return out;
  }

  // `selected` returns the keys the rehearsal's own purchase request search finds, to explain count differences.
  // `readable` narrows the stored records to issues the person asking can open.
  async function getWeeklyDrift({ projectKey = null, readable = null, selected = null } = {}) {
    const activeRule = await storage.getActiveRule();
    if (!activeRule?.policyText) {
      return { hasActiveRule: false, activeRule: null, windowDays: 7, total: 0, differs: 0, matches: 0, dollarsAtRisk: 0, waitingForGraph: 0, issueKeys: [], records: [] };
    }
    const cutoff = now() - WEEK_MS;
    const all = await storage.listDriftRecords(50);
    let records = all.filter((r) => {
      if (!r?.issueKey) return false;
      const t = Date.parse(r.recordedAt || '');
      if (Number.isFinite(t) && t < cutoff) return false;
      if (projectKey && r.projectKey && r.projectKey.toUpperCase() !== projectKey.toUpperCase()) return false;
      return true;
    });

    let hidden = 0;
    if (readable && records.length) {
      const allowed = await readable(records.map((r) => r.issueKey));
      hidden = records.length;
      records = records.filter((r) => allowed.has(r.issueKey));
      hidden -= records.length;
    }

    // Events record every issue in scope; the rehearsal reads only issues marked as purchase requests.
    let counted = null;
    if (selected) {
      try {
        const keys = await selected(projectKey);
        const inSearch = records.filter((r) => keys.has(r.issueKey)).length;
        counted = { purchaseRequests: inSearch, otherIssues: records.length - inSearch };
      } catch (err) {
        if (needsConsent(err)) throw err;
      }
    }

    const differs = records.filter((r) => r.comparison === 'DIFFERS').length;
    const dollarsAtRisk = Math.round(records.filter((r) => r.comparison === 'DIFFERS' && (r.currency ?? 'USD') === 'USD').reduce((sum, r) => sum + (Number(r.amount) || 0), 0) * 100) / 100;
    const matches = records.filter((r) => r.comparison === 'MATCHES').length;
    const waitingForGraph = records.filter((r) => r.status === 'WAITING_FOR_GRAPH').length;
    return {
      hasActiveRule: true,
      activeRule: {
        digest: activeRule.digest,
        pageId: activeRule.pageId,
        projectKey: activeRule.projectKey,
        publishedAt: activeRule.publishedAt,
      },
      windowDays: 7,
      total: records.length,
      ...(counted ? { counted } : {}),
      differs,
      matches,
      dollarsAtRisk,
      waitingForGraph,
      issueKeys: records.map((r) => r.issueKey),
      records,
      ...(hidden ? { hidden } : {}),
    };
  }

  return { onRequestEvent, getIssueCheck, getWeeklyDrift };
}
