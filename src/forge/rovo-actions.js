// The four read-only Rovo agent actions. Forge calls each as (payload, context): payload holds the action
// inputs plus, on an issue or page, payload.context; context.principal.accountId is the person asking.
// Every read runs as that person and every number comes from the deterministic engine.
import { createHandlers } from './handlers.js';
import { suggestFixes as defaultSuggestFixes, FIX_GOALS } from '../engine/smallest-fix.js';
import { SAMPLE_POLICIES } from '../data/q4-finance-ledger.js';
import { ISSUE_KEY, PROJECT_KEY } from './jira-adapter.js';
import { cloudIdFromContext } from './twg-client.js';
import { needsConsent } from './http.js';
import { readableIssueKeys, purchaseRequestKeys } from './drift.js';
import { visibleDigest } from './digest.js';

export const MAX_POLICY_CHARS = 10000;
// Forge stops a function after 25 seconds.
export const ACTION_DEADLINE_MS = 23000;
const FIX_CUTOFF_MS = 15000;
const MAX_ROWS = 10;
const CLOUD_ID = /^[0-9a-f-]{20,64}$/i;

const SAMPLE_NOTE = 'No purchase requests were found in Jira, so these numbers come from 48 invented sample requests, not from your data.';
const NO_RULE = 'No spending rule has been published yet, so there is nothing to check this issue against. Publish one from the Rehearsal page first.';

class ActionError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
const bad = (message) => new ActionError('BAD_INPUT', message);

const clip = (value, max = 200) => {
  const s = String(value ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

function input(payload, name, max, { required = false } = {}) {
  const value = payload?.[name];
  if (value == null || (typeof value === 'string' && !value.trim())) {
    if (required) throw bad(`${name} is required.`);
    return null;
  }
  if (typeof value !== 'string') throw bad(`${name} must be text.`);
  if (value.length > max) throw bad(`${name} is longer than ${max} characters.`);
  return value.trim();
}

/* The issue named in the input, else the one the person is looking at. */
function issueKeyFrom(payload) {
  const given = typeof payload?.issueKey === 'string' ? payload.issueKey.trim() : '';
  if (ISSUE_KEY.test(given)) return given.toUpperCase();
  const jira = payload?.context?.jira;
  const fromUrl = /\/browse\/([A-Za-z0-9_]+-\d+)(?:[/?#]|$)/.exec(String(jira?.url ?? ''))?.[1];
  const found = [
    jira?.issueKey, fromUrl,
    jira?.projectKey && /^\d+$/.test(String(jira?.issueKey)) ? `${jira.projectKey}-${jira.issueKey}` : null,
  ].find((k) => typeof k === 'string' && ISSUE_KEY.test(k));
  if (found) return found.toUpperCase();
  if (given) throw bad('That is not an issue key. Give one such as ABC-123.');
  return null;
}

export function createRovoActions(deps) {
  const {
    jira, storage, drift, approvals = null, now = Date.now, deadlineMs = ACTION_DEADLINE_MS,
    suggestFixes = defaultSuggestFixes,
  } = deps;
  const handlers = createHandlers(deps);

  const action = (fn) => async (payload, context) => {
    const started = now();
    let timer;
    try {
      const viewerId = context?.principal?.accountId ?? context?.accountId;
      if (!viewerId) throw new ActionError('UNAUTHENTICATED', 'Sign in to use Rehearsal.');
      const given = payload && typeof payload === 'object' ? payload : {};
      const fromPayload = given.context?.cloudId;
      const cloudId = cloudIdFromContext(context) ?? (CLOUD_ID.test(String(fromPayload ?? '')) ? fromPayload : null);
      const who = { accountId: viewerId, ...(cloudId ? { cloudId } : {}) };
      const late = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new ActionError('TIMEOUT', 'This took too long. Try again, or name one project.')), deadlineMs);
      });
      return { ok: true, ...(await Promise.race([fn(given, who, started), late])) };
    } catch (err) {
      // The one error Forge must see: it is how the person is asked to allow access.
      if (needsConsent(err)) throw err;
      const known = err instanceof ActionError || ['JIRA_SEARCH_FAILED', 'STORAGE_UNAVAILABLE'].includes(err?.code);
      return {
        ok: false,
        error: known
          ? { code: err.code, message: clip(err.message, 300) }
          : { code: 'INTERNAL', message: 'Something went wrong. No result was produced. Try again.' },
      };
    } finally {
      clearTimeout(timer);
    }
  };

  async function run(payload, who) {
    const out = await handlers.runRehearsal({ payload, context: who });
    if (!out.ok) throw new ActionError(out.error.code, out.error.message);
    return out.data;
  }

  /* Live Jira first. The sample quarter is used only when Jira answered and held no purchase requests. */
  async function rehearse(payload, who) {
    const live = await run(payload, who);
    if (live.requests.length || live.status === 'NEEDS_WORDING') return { data: live, note: null };
    const { scopeProjectKey, ...rest } = payload;
    return { data: await run({ ...rest, mode: 'ledger' }, who), note: SAMPLE_NOTE };
  }

  const warningsOf = (data) => [
    ...data.warnings.map((w) => clip(w.message, 300)),
    ...(data.truncated ? [`Only the first ${data.fetched} issues were read.`] : []),
  ];

  // Said first whenever a sentence was not understood.
  const wordingOf = (data) => ({
    status: data.status,
    ...(data.message ? { message: data.message } : {}),
    notUnderstood: data.notUnderstood.slice(0, MAX_ROWS)
      .map((n) => ({ id: n.id, sentence: clip(n.sentence), reason: clip(n.reason, 300), suggestion: n.suggestion })),
  });

  const sentenceOf = (ast, id) => {
    const clause = ast.clauses.find((c) => c.id === id);
    return clause ? clip(clause.rawText) : null;
  };

  function smallestFix(data, announcementTeam, started) {
    const goals = data.result.summary.undecided ? ['fewer_undecided', 'fewer_finance'] : ['fewer_finance'];
    let message = 'No fix was searched for: there was not enough time.';
    for (const goal of goals) {
      if (now() - started > FIX_CUTOFF_MS) break;
      const found = suggestFixes({
        ast: data.ast, requests: data.requests, goal, announcementTeam, knownTeams: data.knownTeams, limit: 1,
      });
      const best = found.suggestions[0];
      if (best) {
        return {
          goal: FIX_GOALS[goal].label, change: clip(best.label, 300), before: best.goalBefore, after: best.goalAfter,
          otherAnswersMoved: best.otherAnswersMoved, basis: found.honestNote,
        };
      }
      message = found.message ?? found.honestNote;
    }
    return { change: null, message };
  }

  const rehearsePolicyDraft = action(async (payload, who, started) => {
    const policyText = input(payload, 'policyText', MAX_POLICY_CHARS, { required: true });
    const projectKey = input(payload, 'projectKey', 50)?.toUpperCase() ?? null;
    if (projectKey && !PROJECT_KEY.test(projectKey)) throw bad('projectKey is not a project key. Give one such as ABC.');
    const announcementTeam = input(payload, 'announcementTeam', 100);

    const { data, note } = await rehearse({
      text: policyText,
      ...(projectKey ? { scopeProjectKey: projectKey } : {}),
      ...(announcementTeam ? { announcementTeam } : {}),
    }, who);
    if (data.status === 'NEEDS_WORDING') {
      return { ...wordingOf(data), source: data.source, ...(note ? { note } : {}), teamLookup: data.graph.status, warnings: warningsOf(data) };
    }
    const { ast, result, requests } = data;
    const { summary, traces, audienceGap } = result;
    const byId = new Map(requests.map((r) => [r.id, r]));
    const row = (t) => {
      const r = byId.get(t.requestId);
      return { key: r?.key ?? t.requestId, summary: clip(r?.summary, 80), amount: t.amount, currency: r?.currency ?? 'USD' };
    };
    const largest = (list) => [...list].sort((a, b) => (b.amount ?? -1) - (a.amount ?? -1)).slice(0, MAX_ROWS);
    const undecided = traces.filter((t) => t.rehearsedOutcome === 'UNDECIDED');
    const missingFacts = {};
    for (const fact of undecided.flatMap((t) => t.missingFacts)) missingFacts[fact] = (missingFacts[fact] ?? 0) + 1;
    const otherCurrency = requests.filter((r) => r.currency !== 'USD').length;

    return {
      ...wordingOf(data),
      source: data.source,
      ...(note ? { note } : {}),
      ...(projectKey && !note ? { projectKey } : {}),
      requests: summary.total,
      outcomes: summary.byOutcome,
      changed: summary.flipped,
      changedDollarsUSD: summary.flippedAmount,
      changesByDirection: summary.byDirection,
      ...(otherCurrency ? { dollarNote: `${otherCurrency} requests are not in US dollars and are left out of the dollar totals.` } : {}),
      undecided: {
        count: summary.undecided,
        dollarsUSD: summary.undecidedAmount,
        missingFacts,
        examples: largest(undecided).map((t) => ({ ...row(t), missingFacts: t.missingFacts })),
      },
      largestChanges: largest(traces.filter((t) => t.flipped)).map((t) => ({
        ...row(t), before: t.previousOutcome, after: t.rehearsedOutcome,
        ...(t.approver ? { approver: t.approver } : {}),
        ...(t.approvers ? { approvers: t.approvers } : {}),
        ...(t.approversMode ? { approversMode: t.approversMode } : {}),
        ...(t.periodSpend ? { periodSpend: t.periodSpend } : {}),
        ...(t.fx ? { fx: t.fx } : {}),
        decidingSentence: sentenceOf(ast, t.matchedClauseId),
      })),
      ...(summary.notCovered ? { notCovered: summary.notCovered } : {}),
      ...(summary.openScope ? { openScope: summary.openScope.slice(0, MAX_ROWS) } : {}),
      ...(summary.requirements ? { requirements: summary.requirements.slice(0, MAX_ROWS).map((r) => ({ ...r, sentence: sentenceOf(ast, r.clauseId) })) } : {}),
      suggestedSmallestFix: smallestFix(data, announcementTeam, started),
      ...(announcementTeam ? {
        announcement: { team: announcementTeam, status: audienceGap?.status ?? null, teamsMissed: (audienceGap?.missedTeams ?? []).slice(0, MAX_ROWS) },
      } : {}),
      ...(result.routing ? { routing: { lanes: result.routing.lanes.slice(0, MAX_ROWS), rerouted: result.routing.rerouted } } : {}),
      teamLookup: data.graph.status,
      warnings: warningsOf(data),
    };
  });

  const checkIssuePolicy = action(async (payload, who) => {
    const issueKey = issueKeyFrom(payload);
    const rule = await storage.getActiveRule();
    if (!rule?.policyText) {
      return { source: 'JIRA_LIVE', published: false, issueKey, message: NO_RULE };
    }
    if (!issueKey) throw bad('Which issue? Give an issue key such as ABC-123, or ask from the issue itself.');
    let check;
    try {
      check = await drift.getIssueCheck({ issueKey, viewerId: who.accountId, cloudId: who.cloudId ?? null });
    } catch (err) {
      if (needsConsent(err) || err?.code !== 'JIRA_SEARCH_FAILED') throw err;
      throw new ActionError(err.code, err.message);
    }
    if (check.error) return { source: 'JIRA_LIVE', published: true, issueKey, verdict: null, message: clip(check.error, 300) };
    // Shown when it can be read; the answer above never waits on it.
    const signed = await approvals?.state({ issueKey, viewerId: who.accountId, cloudId: who.cloudId ?? null, record: false }).catch((err) => { if (needsConsent(err)) throw err; return null; });
    return {
      source: 'JIRA_LIVE',
      published: true,
      issueKey,
      summary: clip(check.summary, 120),
      amount: check.amount,
      currency: check.currency,
      verdict: check.verdict,
      approver: check.approver,
      ...(check.approvers ? { approvers: check.approvers } : {}),
      ...(check.approversMode ? { approversMode: check.approversMode } : {}),
      ...(check.notCovered ? { notCovered: true, message: check.message } : {}),
      ...(check.notMentioned ? { notMentioned: check.notMentioned } : {}),
      ...(check.periodSpend ? { periodSpend: check.periodSpend } : {}),
      ...(check.fx ? { fx: check.fx } : {}),
      ...(check.factSources ? { factSources: check.factSources } : {}),
      decidingSentence: check.decidingSentence === null ? null : clip(check.decidingSentence),
      missingFacts: check.missingFacts,
      ...(check.notUnderstood?.length ? { notUnderstood: check.notUnderstood.slice(0, MAX_ROWS).map((s) => clip(s)) } : {}),
      ...(signed ? { approval: { stillNeeded: signed.needs.missing, signed: signed.receipts.map((x) => ({ role: x.role, amount: x.amount, currency: x.currency, counts: x.valid, ...(x.valid ? {} : { reason: x.failures[0] }) })) } } : {}),
      requesterTeams: check.teams?.slice(0, MAX_ROWS) ?? null,
      goals: (check.goals ?? []).slice(0, MAX_ROWS).map((g) => ({ name: clip(g.name, 100), health: g.state ?? null })),
      rulePublishedAt: check.publishedAt,
    };
  });

  const ablateTeamworkGraph = action(async (payload, who) => {
    let policyText = input(payload, 'policyText', MAX_POLICY_CHARS);
    let policy = 'YOUR_TEXT';
    let knownTeams = [];
    if (!policyText) {
      const rule = await storage.getActiveRule();
      if (rule?.policyText) {
        policyText = rule.policyText;
        knownTeams = rule.knownTeams ?? [];
        policy = 'PUBLISHED_RULE';
      } else {
        policyText = SAMPLE_POLICIES.find((p) => p.id === 'goal-backed').text;
        policy = 'SAMPLE_DRAFT';
      }
    }
    const { data, note } = await rehearse({ text: policyText, ...(knownTeams.length ? { knownTeams } : {}) }, who);
    const about = {
      source: data.source,
      ...(note ? { note } : {}),
      policy,
      ...(policy === 'SAMPLE_DRAFT' ? { policyNote: 'No rule is published, so the sample Goal-backed draft was used.' } : {}),
    };
    const lookups = {
      teamLookup: data.graph.status,
      goalLookup: data.graphEdges.goals.status,
      goalHealthLookup: data.graphEdges.goalUpdates.status,
      warnings: warningsOf(data),
    };
    if (data.status === 'NEEDS_WORDING') return { ...wordingOf(data), ...about, ...lookups };
    const impact = data.graphImpact.undecided;
    return {
      ...wordingOf(data),
      ...about,
      requests: data.result.summary.total,
      undecided: {
        fullGraph: impact.full,
        withoutTeams: impact.withoutTeams,
        withoutGoals: impact.withoutGoals,
        withoutGoalHealth: impact.withoutHealth ?? null,
        withoutGraph: impact.withoutGraph,
      },
      ...(data.notUnderstood.length ? { sentencesNotUnderstood: data.notUnderstood.length } : {}),
      ...lookups,
    };
  });

  const weeklyDriftCheck = action(async (payload) => {
    const projectKey = input(payload, 'projectKey', 50)?.toUpperCase() ?? null;
    if (projectKey && !PROJECT_KEY.test(projectKey)) throw bad('projectKey is not a project key. Give one such as ABC.');
    const week = await drift.getWeeklyDrift({ projectKey, readable: readableIssueKeys(jira), selected: purchaseRequestKeys(jira) });
    if (!week.hasActiveRule) {
      return { source: 'JIRA_LIVE', published: false, message: 'No spending rule has been published yet, so there is nothing to compare this week with.' };
    }
    const { digest } = await visibleDigest({ storage, readable: readableIssueKeys(jira) });
    // The digest covers the published rule's project; it is left out when another one is asked about.
    const sameProject = digest && (!projectKey || digest.projectKey?.toUpperCase() === projectKey);
    return {
      source: 'JIRA_LIVE',
      published: true,
      ...(sameProject ? { digest: { generatedAt: digest.generatedAt, ...digest.summary } } : {}),
      ...(projectKey ? { projectKey } : {}),
      windowDays: week.windowDays,
      requests: week.total,
      decidedDifferently: week.differs,
      matching: week.matches,
      waitingForTeamOrGoal: week.waitingForGraph,
      differingDollarsUSD: week.dollarsAtRisk,
      differences: week.records.filter((r) => r.comparison === 'DIFFERS').slice(0, MAX_ROWS).map((r) => ({
        key: r.issueKey, summary: clip(r.summary, 80), amount: r.amount, currency: r.currency,
        ruleVerdict: r.verdict, humanDecision: r.humanOutcome,
        decidingSentence: r.decidingSentence ? clip(r.decidingSentence) : null,
      })),
      ...(week.total ? {} : { message: 'No purchase request events were recorded in the last 7 days that you can open.' }),
      ...(week.hidden ? { note: `${week.hidden} recorded issue(s) you cannot open are left out.` } : {}),
      rulePublishedAt: week.activeRule.publishedAt ?? null,
    };
  });

  return { rehearsePolicyDraft, checkIssuePolicy, ablateTeamworkGraph, weeklyDriftCheck };
}
