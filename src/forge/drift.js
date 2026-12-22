// Live rule-check on every Jira purchase request + weekly drift summary.
// Privacy boundary: event triggers run asApp() and NEVER query Teamwork Graph.
// Graph-dependent verdicts are resolved asUser() when a person opens the issue, using only their access.
import { compilePolicy } from '../engine/policy-compiler.js';
import { evaluateRequest } from '../engine/replay-engine.js';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const GRAPH_FACTS = new Set(['team_membership', 'goal_link']);

export function compareOutcome(verdict, humanOutcome) {
  if (!verdict || verdict === 'UNDECIDED') return 'UNDECIDED';
  if (!humanOutcome) return 'PENDING_HUMAN';
  return verdict === humanOutcome ? 'MATCHES' : 'DIFFERS';
}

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

    const ast = compilePolicy(activeRule.policyText);
    const outcome = evaluateRequest(ast, request);
    const needsGraph = outcome.verdict === 'UNDECIDED'
      && (outcome.missingFacts ?? []).some((f) => GRAPH_FACTS.has(f));
    const matched = ast.clauses.find((c) => c.id === outcome.matchedClauseId) ?? null;

    const record = {
      issueKey,
      projectKey: projectKey || activeRule.projectKey || null,
      summary: request.summary || '',
      amount: request.amount ?? null,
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
    const teamRes = await twg.resolveTeams(
      [baseRequest.requester?.accountId].filter(Boolean),
      { viewerId, overrides }
    );
    const foundTeam = teamRes.byAccount[baseRequest.requester?.accountId];

    const goalRes = await twg.requestGoals([baseRequest.id], { cloudId });
    const issueGoals = goalRes.rows?.[baseRequest.id] ?? [];
    const goalLinked = issueGoals.length > 0 ? true : (goalRes.anyGoalFound ? false : null);

    const request = {
      ...baseRequest,
      teams: foundTeam?.teams ?? null,
      teamProvenance: foundTeam?.teams ? foundTeam.provenance : 'UNKNOWN',
      goalLinked,
      goals: issueGoals,
      goalProvenance: goalLinked === null ? 'UNKNOWN' : 'TEAMWORK_GRAPH_LIVE',
    };

    const knownTeams = [...new Set([...(request.teams ?? [])])].sort();
    const ast = compilePolicy(activeRule.policyText, { knownTeams });
    const outcome = evaluateRequest(ast, request);
    const matched = ast.clauses.find((c) => c.id === outcome.matchedClauseId) ?? null;

    return {
      hasActiveRule: true,
      issueKey,
      summary: request.summary,
      amount: request.amount,
      verdict: outcome.verdict,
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

  async function getWeeklyDrift({ projectKey = null } = {}) {
    const activeRule = await storage.getActiveRule();
    if (!activeRule?.policyText) {
      return { hasActiveRule: false, activeRule: null, windowDays: 7, total: 0, differs: 0, matches: 0, dollarsAtRisk: 0, waitingForGraph: 0, issueKeys: [], records: [] };
    }
    const cutoff = now() - WEEK_MS;
    const all = await storage.listDriftRecords(50);
    const records = all.filter((r) => {
      if (!r?.issueKey) return false;
      const t = Date.parse(r.recordedAt || '');
      if (Number.isFinite(t) && t < cutoff) return false;
      if (projectKey && r.projectKey && r.projectKey.toUpperCase() !== projectKey.toUpperCase()) return false;
      return true;
    });

    const differs = records.filter((r) => r.comparison === 'DIFFERS').length;
    const dollarsAtRisk = Math.round(records.filter((r) => r.comparison === 'DIFFERS').reduce((sum, r) => sum + (Number(r.amount) || 0), 0) * 100) / 100;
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
      differs,
      matches,
      dollarsAtRisk,
      waitingForGraph,
      issueKeys: records.map((r) => r.issueKey),
      records,
    };
  }

  return { onRequestEvent, getIssueCheck, getWeeklyDrift };
}
