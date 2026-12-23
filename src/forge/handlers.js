// Resolver logic. The viewer comes from the resolver context only; results are computed here, never taken from the browser.
import { compilePolicy as defaultCompile, secondReading, toggleClause, renderPolicyText } from '../engine/policy-compiler.js';
import { replay as defaultReplay, computeGraphImpact, usesGoalHealth } from '../engine/replay-engine.js';
import { createReceipt as defaultReceipt, canonicalJson, sha256 } from '../engine/receipt.js';
import { suggestFixes as defaultSuggestFixes } from '../engine/smallest-fix.js';
import { SAMPLE_POLICIES, LEDGER_LABEL, Q4_FINANCE_LEDGER } from '../data/q4-finance-ledger.js';
import { applySampleGoalLinks, SAMPLE_SPACE_TEAMS } from '../data/sample-graph.js';
import { projectOf } from '../engine/project-filter.js';
import { ledgerResult, ISSUE_KEY, PROJECT_KEY } from './jira-adapter.js';
import { renderReceiptStorage } from './confluence-adapter.js';
import { cloudIdFromContext } from './twg-client.js';
import { text } from './storage.js';
import { onlyInvented } from './sample-data.js';
import { SAMPLE_OVERLAY_WARNING, SAMPLE_OVERLAY_LABEL } from './notices.js';
import { needsConsent, RESERVED_KEYS } from './http.js';
import { readableIssueKeys, purchaseRequestKeys } from './drift.js';
import { visibleDigest } from './digest.js';
import { findUnlinkedGoals } from './unlinked.js';
import { attachGoalStates, goalFacts, DISPLAY_GOAL_LIMIT } from './goal-health.js';
import { readStatus } from '../engine/policy-status.js';
import { rolesInRule } from './approvals.js';
import { compileRule } from './rule.js';
import { UNSURE, sentenceKey } from '../engine/assisted-reading.js';

const OWNER_VERDICTS = new Set(['AUTO_APPROVED', 'NEEDS_FINANCE', 'NEEDS_VP', 'REFUSED']);
const SAFE_CODES = new Set([
  'BAD_INPUT', 'UNAUTHENTICATED', 'PUBLISH_REFUSED', 'JIRA_SEARCH_FAILED', 'CONFLICT', 'CONFLUENCE_FAILED',
  'MARKER_CONFLICT', 'STORAGE_UNAVAILABLE', 'TOO_LARGE', 'FORBIDDEN', 'CONFIRM_REQUIRED', 'SAMPLE_FAILED'
]);

const fail = (code, message) => Object.assign(new Error(message), { code });
// Forge stops a resolver after 25 seconds; this leaves room to replay and write the page.
const LOOKUP_DEADLINE_MS = 18000;
const strings = (list, max = 100) =>
  (Array.isArray(list) ? list.slice(0, max).filter((s) => typeof s === 'string' && s.length <= 100) : []);

export function createHandlers(deps) {
  const {
    twg, jira, confluence, storage, drift = null, now = Date.now,
    compilePolicy = defaultCompile, replay = defaultReplay, createReceipt = defaultReceipt,
    suggestFixes = defaultSuggestFixes, delivery = null, approvals = null, connector = null, readWithModel = null,
  } = deps;

  const handle = (fn) => async ({ payload, context } = {}) => {
    try {
      const viewerId = context?.accountId;
      if (!viewerId) throw fail('UNAUTHENTICATED', 'Sign in to use Rehearsal.');
      return { ok: true, data: await fn(payload || {}, viewerId, context) };
    } catch (err) {
      // Forge needs this error to reach it so it can ask the user for consent.
      if (needsConsent(err)) throw err;
      if (SAFE_CODES.has(err?.code)) return { ok: false, error: { code: err.code, message: err.message } };
      if (err instanceof TypeError) return { ok: false, error: { code: 'BAD_INPUT', message: 'The input could not be processed.' } };
      return { ok: false, error: { code: 'INTERNAL', message: 'Something went wrong. Try again.' } };
    }
  };

  async function readOverrides(ids, warnings) {
    try {
      return await storage.getOverrides(ids);
    } catch (err) {
      warnings.push({
        code: err?.code === 'STORAGE_UNAVAILABLE' ? 'STORAGE_UNAVAILABLE' : 'OVERRIDES_UNREADABLE',
        message: 'Saved team overrides could not be read, so none were applied.'
      });
      return {};
    }
  }

  async function rehearse(payload, viewerId, context = {}) {
    const started = now();
    const policyText = text(payload.text, 'text', 20000);
    const mode = payload.mode ?? 'jira';
    if (mode !== 'jira' && mode !== 'ledger') throw fail('BAD_INPUT', 'mode must be "jira" or "ledger".');
    const jql = text(payload.jql, 'jql', 2000, { optional: true });
    const announcementTeam = text(payload.announcementTeam, 'announcementTeam', 100, { optional: true }) || null;
    const spaceId = text(payload.spaceId, 'spaceId', 100, { optional: true }) || null;
    const disabledEdges = new Set(strings(payload.disabledEdges, 10));
    const simulateEmpty = payload.simulateEmptyGraph === true || disabledEdges.has('teams');
    const disableGoals = disabledEdges.has('goals');
    const disableSpace = disabledEdges.has('space');
    const useSampleGraph = payload.useSampleGraph === true;
    const scopeProjectKey = text(payload.scopeProjectKey, 'scopeProjectKey', 50, { optional: true }) || null;
    if (scopeProjectKey && !PROJECT_KEY.test(scopeProjectKey)) throw fail('BAD_INPUT', 'That is not a project key.');
    // One project out of the issues that were read. Unlike the scope above, it does not change the search.
    const onlyProject = text(payload.onlyProject, 'onlyProject', 50, { optional: true }) || null;
    if (onlyProject && !PROJECT_KEY.test(onlyProject)) throw fail('BAD_INPUT', 'That is not a project key.');
    const cloudId = cloudIdFromContext(context);

    let issueKeys;
    if (payload.issueKeys != null) {
      const list = payload.issueKeys;
      if (mode !== 'jira' || !Array.isArray(list) || !list.length || list.length > 50
        || !list.every((k) => typeof k === 'string' && ISSUE_KEY.test(k))) {
        throw fail('BAD_INPUT', 'issueKeys must be 1 to 50 issue keys, in "jira" mode.');
      }
      issueKeys = [...new Set(list)];
    }

    // A failed search throws here; it is never replaced with sample data.
    const fetched = mode === 'ledger' ? ledgerResult() : await jira.fetchRequests({
      jql: jql || undefined, issueKeys, ...(scopeProjectKey ? { projectKey: scopeProjectKey } : {})
    });
    const ledger = fetched.source === 'DEMO_LEDGER';
    const warnings = [];
    const ids = [...new Set(fetched.requests.flatMap((r) => [r.requester?.accountId, r.approver?.accountId]).filter(Boolean))];
    const overrides = await readOverrides(ids, warnings);

    let graph = { status: 'not_used', errors: [] };
    let byAccount = {};
    let discoveredTeamAris = [];
    let rosterEdge = { status: 'empty', complete: false, count: 0 };
    let goalsEdge = { status: 'empty', complete: false, anyGoalFound: false, rows: {}, sample: false };
    // Live data only: no space asked about is "not chosen", which is different from a space with no teams.
    let spaceEdge = { status: spaceId || disableSpace ? 'empty' : 'not_chosen', complete: false, teams: [], sample: false };

    if (ledger) {
      // Invented people: the graph is never asked about them.
      for (const r of fetched.requests) {
        byAccount[r.requester.accountId] = simulateEmpty || !r.teams?.length
          ? { teams: null, provenance: 'UNKNOWN' }
          : { teams: r.teams, provenance: 'DEMO_LEDGER' };
      }
      for (const id of ids) {
        if (overrides[id]?.teams?.length) byAccount[id] = { teams: overrides[id].teams, provenance: 'MANUAL_OVERRIDE' };
      }
      goalsEdge = { status: disableGoals ? 'empty' : 'sample', complete: !disableGoals, anyGoalFound: !disableGoals, rows: {}, sample: true };
      spaceEdge = { status: disableSpace ? 'empty' : 'sample', complete: !disableSpace, teams: disableSpace ? [] : SAMPLE_SPACE_TEAMS.teams, sample: true };
    } else if (fetched.requests.length > 0) {
      const remaining = () => Math.max(0, LOOKUP_DEADLINE_MS - (now() - started));
      const resolved = await twg.resolveTeams(ids, {
        viewerId, overrides, simulateEmpty, timeLimitMs: remaining()
      });
      byAccount = resolved.byAccount;
      discoveredTeamAris = resolved.teamAris || [];
      graph = { status: resolved.status, errors: resolved.errors };

      // Edge 2: atlassianTeamMembers. Reported only: which rosters can be found depends on who else is in
      // this run, so a roster never decides anyone's teams.
      const unresolvedIds = ids.filter((id) => !byAccount[id]?.teams);
      if (!simulateEmpty && unresolvedIds.length && discoveredTeamAris.length && typeof twg.teamRoster === 'function') {
        const roster = await twg.teamRoster(discoveredTeamAris, { viewerId, timeLimitMs: Math.min(4000, remaining()) });
        rosterEdge = {
          status: roster.status, complete: roster.complete, count: Object.keys(roster.rows || {}).length,
          teamsTotal: roster.teamsTotal ?? discoveredTeamAris.length, teamsRead: roster.teamsRead ?? null
        };
      }

      // Edge 3: jiraWorkItemGoals — check which issues are linked to company goals.
      if (!disableGoals && typeof twg.requestGoals === 'function') {
        const goalRes = await twg.requestGoals(fetched.requests.map((r) => r.id), {
          cloudId, simulateEmpty: false, timeLimitMs: Math.min(5000, remaining())
        });
        goalsEdge = { ...goalRes, sample: false };
      }
    }

    if (!ledger) {
      const remaining = () => Math.max(0, LOOKUP_DEADLINE_MS - (now() - started));
      // Edge 4: atlassianTeamsBySpace — check which teams are linked to the Confluence announcement space.
      if (!disableSpace && spaceId) {
        spaceEdge = { status: 'unavailable', complete: false, teams: [], sample: false };
        if (cloudId && typeof twg.spaceTeams === 'function') {
          const spaceAri = `ari:cloud:confluence:${cloudId}:space/${spaceId}`;
          try {
            const spaceRes = await twg.spaceTeams([spaceAri], { timeLimitMs: Math.min(3000, remaining()) });
            spaceEdge = { ...spaceRes, sample: false };
          } catch (err) {
            if (needsConsent(err)) throw err;
          }
        }
      }
    }

    let requests = fetched.requests.map((r) => {
      const found = byAccount[r.requester?.accountId];
      return {
        ...r,
        teams: found?.teams ?? null,
        teamProvenance: found?.teams ? found.provenance : 'UNKNOWN',
        ...goalFacts(!ledger && !disableGoals ? goalsEdge : null, r.id),
      };
    });
    const unlinkedRead = requests.filter((r) => r.goalLinked === false).length;
    if (!ledger && unlinkedRead && !goalsEdge.anyGoalFound) {
      warnings.push({
        code: 'NO_GOAL_LINKS_FOUND', count: unlinkedRead,
        message: `No goal link was found on ${unlinkedRead === 1 ? 'the 1 request' : `any of the ${unlinkedRead} requests`} whose links were read. If you expected links, check that you can see the goals.`
      });
    }

    let sampleOverlay = null;
    if (ledger) {
      requests = applySampleGoalLinks(requests, { enabled: !disableGoals });
    } else if (useSampleGraph && !disableGoals && !goalsEdge.anyGoalFound && requests.length > 0) {
      // Explicit opt-in preview only. Publishing turns this off.
      sampleOverlay = { label: SAMPLE_OVERLAY_LABEL, warning: SAMPLE_OVERLAY_WARNING };
      requests = applySampleGoalLinks(requests, { enabled: true });
      goalsEdge = { status: 'sample', complete: true, anyGoalFound: true, rows: {}, sample: true };
      // A chosen space that really has no teams stays 'empty'.
      if (!disableSpace && !spaceEdge.teams.length && spaceEdge.status !== 'empty') {
        spaceEdge = { status: 'sample', complete: true, teams: SAMPLE_SPACE_TEAMS.teams, sample: true };
      }
    }

    const peopleTeams = Object.fromEntries(Object.entries(byAccount).map(([id, v]) => [id, v.teams]));
    const activeSpaceTeams = disableSpace ? [] : (spaceEdge.teams || []);

    // Team names the compiler may recognise. The ledger's names stay known even when its memberships are blanked.
    const knownTeams = [...new Set([
      ...(ledger ? Q4_FINANCE_LEDGER.flatMap((r) => r.teams || []) : []),
      ...Object.values(byAccount).flatMap((v) => v.teams || []),
      ...strings(payload.knownTeams, 50)
    ])].sort();
    // Names actually on this site, only when the lookup ran on live data and finished.
    const lookedUp = !ledger && !simulateEmpty && ids.length > 0 && !warnings.length
      && (graph.status === 'ok' || (graph.status === 'empty' && !graph.errors.length))
      && (!rosterEdge.teamsTotal || rosterEdge.complete);
    const siteTeams = lookedUp ? [...new Set([
      ...discoveredTeamAris.map((t) => t.displayName),
      ...Object.values(byAccount).flatMap((v) => v.teams || []),
      ...Object.values(overrides).flatMap((o) => o.teams || [])
    ].filter(Boolean))].sort() : null;
    // The published wording is read with the published team names, as the single issue check reads it.
    let published = null;
    const readings = await acceptedReadings(payload);
    if (!ledger) {
      try {
        const rule = await storage.getActiveRule();
        if (rule?.policyText === policyText) { published = rule.knownTeams ?? []; Object.assign(readings, rule.readings); }
      } catch { /* storage is optional for a rehearsal */ }
    }
    let ast = compilePolicy(policyText, { knownTeams: published ?? knownTeams, readings, ...(siteTeams ? { siteTeams } : {}) });
    for (const id of strings(payload.disabledClauseIds)) {
      if (ast.clauses.some((c) => c.id === id)) ast = toggleClause(ast, id, false);
    }
    // Curated query 5: atlassianGoalUpdates, the latest health of each linked goal. A sentence about goal
    // health is decided by it, so it is read before the replay; otherwise it is only shown on screen.
    const read = readStatus(ast);
    const replayable = read.status !== 'NEEDS_WORDING';
    const healthUsed = replayable && usesGoalHealth(ast);
    let goalUpdates = { status: ledger && !disableGoals ? 'sample' : 'empty', rows: {} };
    if (!ledger && !disableGoals) {
      const attached = await attachGoalStates(requests, {
        twg, needsConsent,
        limit: healthUsed ? Infinity : DISPLAY_GOAL_LIMIT,
        timeLimitMs: Math.min(healthUsed ? 5000 : 3000, Math.max(0, LOOKUP_DEADLINE_MS - (now() - started))),
      });
      requests = attached.requests;
      if (attached.goalUpdates) goalUpdates = attached.goalUpdates;
      else if (requests.some((r) => r.goalProvenance === 'DEMO_GRAPH' && r.goals.length)) goalUpdates = { status: 'sample', rows: {} };
    }

    if (onlyProject && !ledger) requests = requests.filter((r) => projectOf(r) === onlyProject);

    // With no understood approval rule there is nothing to replay, so no outcome is counted.
    const result = replayable ? replay({ draft: ast, requests, announcementTeam, peopleTeams, spaceTeams: activeSpaceTeams }) : null;
    const graphImpact = replayable ? computeGraphImpact({ draft: ast, requests, announcementTeam, peopleTeams, spaceTeams: activeSpaceTeams }) : null;

    if (ledger && simulateEmpty) graph = { status: 'empty', errors: [] };
    // CW-9 polish: never warn about unknown team membership when there are 0 requests loaded.
    if (requests.length > 0 && ['empty', 'partial', 'unavailable'].includes(graph.status)) {
      const hint = graph.errors.find((e) => /HTTP (401|403|429)/.test(e.message))?.message;
      warnings.push({
        code: 'TEAMS_INCOMPLETE',
        message: `Team membership is unknown for some or all people. This is missing data, not a team decision.${hint ? ` ${hint}` : ''}`
      });
    }
    // With unknown teams no change can be seen for those requests, so an empty gap is not "nobody is missing".
    const gap = result?.audienceGap;
    if (gap?.status === 'COMPLETE' && result.traces.some((t) => t.missingFacts?.includes('team_membership'))) {
      gap.status = gap.covered.length ? 'PARTIAL' : 'UNKNOWN';
    }
    // A chosen space with no linked teams cannot show that anyone has been told.
    if (gap?.status === 'COMPLETE' && !ledger && spaceId && !disableSpace && spaceEdge.status === 'empty') {
      gap.status = gap.covered.length ? 'PARTIAL' : 'UNKNOWN';
    }
    // Who set each override that applies to the people in this view.
    const appliedOverrides = ids.filter((id) => Object.hasOwn(overrides, id))
      .map((id) => ({ accountId: id, by: overrides[id].by, at: overrides[id].at }));

    // Live Atlassian Teams from Teamwork Graph, shown with a "Live Teamwork Graph" badge in Teams & Graph.
    const liveTeamNames = new Set(discoveredTeamAris.map((t) => t.displayName).filter(Boolean));
    for (const v of Object.values(byAccount)) {
      if (v?.teams && v.provenance === 'TEAMWORK_GRAPH_LIVE') v.teams.forEach((n) => liveTeamNames.add(n));
    }
    const liveTeamsStatus = ledger ? 'not_used' : graph.status;
    if (!ledger && !fetched.requests.length && viewerId && !simulateEmpty && typeof twg.resolveTeams === 'function') {
      // No matching issues, so nobody to look up: ask the graph about the viewer instead.
      try {
        const mine = await twg.resolveTeams([viewerId], { viewerId, timeLimitMs: 4000 });
        for (const t of mine.teamAris || []) if (t.displayName) liveTeamNames.add(t.displayName);
        for (const v of Object.values(mine.byAccount || {})) (v?.teams || []).forEach((n) => liveTeamNames.add(n));
      } catch { /* the badge simply stays off */ }
    }
    const liveTeams = { status: liveTeamNames.size ? (liveTeamsStatus === 'not_used' ? 'ok' : liveTeamsStatus) : liveTeamsStatus, teams: [...liveTeamNames].sort() };

    const graphEdges = {
      goalUpdates: {
        status: goalUpdates.status,
        usedByPolicy: healthUsed,
        answersDecided: graphImpact ? graphImpact.health?.answersDecided ?? 0 : null,
      },
      teams: {
        status: ledger ? (simulateEmpty ? 'empty' : 'sample') : graph.status,
        rosterStatus: rosterEdge.status,
        ...(rosterEdge.teamsTotal ? { roster: { complete: rosterEdge.complete, teamsRead: rosterEdge.teamsRead, teamsTotal: rosterEdge.teamsTotal } } : {}),
        disabled: simulateEmpty,
        answersDecided: graphImpact?.teams.answersDecided ?? null,
      },
      goals: {
        status: goalsEdge.status,
        sample: Boolean(goalsEdge.sample),
        disabled: disableGoals,
        answersDecided: graphImpact?.goals.answersDecided ?? null,
      },
      space: {
        status: spaceEdge.status,
        sample: Boolean(spaceEdge.sample),
        disabled: disableSpace,
        linkedTeams: activeSpaceTeams,
        missedTeams: graphImpact?.space.missedTeams ?? [],
      },
    };

    return {
      ...read,
      mode: ledger ? 'ledger' : 'jira', source: fetched.source,
      label: `${fetched.label}${onlyProject && !ledger ? ` (project ${onlyProject} only)` : ''}${sampleOverlay ? ` (${SAMPLE_OVERLAY_LABEL})` : ''}`,
      ...(sampleOverlay ? { sampleOverlay } : {}),
      fetched: fetched.fetched, skipped: fetched.skipped, truncated: fetched.truncated,
      ...(fetched.jql ? { jql: fetched.jql } : {}),
      graph, graphEdges, liveTeams, graphImpact, warnings, overrides: appliedOverrides, knownTeams, ...(siteTeams ? { siteTeams } : {}), ast, requests, result
    };
  }

  function ownerDecisions(raw, result) {
    const given = raw && typeof raw === 'object' ? raw : {};
    if (Object.keys(given).some((k) => RESERVED_KEYS.has(k))) throw fail('BAD_INPUT', 'undecidedDecisions has a reserved key.');
    const decisions = {};
    let missing = 0;
    for (const trace of result.traces) {
      if (trace.rehearsedOutcome !== 'UNDECIDED') continue;
      const verdict = Object.hasOwn(given, trace.requestId) ? given[trace.requestId] : null;
      if (OWNER_VERDICTS.has(verdict)) decisions[trace.requestId] = verdict;
      else missing++;
    }
    if (missing) throw fail('PUBLISH_REFUSED', `${missing} undecided request(s) still need an owner decision.`);
    return decisions;
  }

  // Digest delivery is for administrators. The project comes from the published rule, never from the browser.
  const deliveryAdmin = async () => {
    const rule = await storage.getActiveRule();
    return { rule, admin: Boolean(await jira.canEditTeams(rule?.projectKey ?? undefined)) };
  };
  const requireDeliveryAdmin = async () => {
    const found = await deliveryAdmin();
    if (!delivery || !found.admin) throw fail('FORBIDDEN', 'Only a Jira administrator can change digest delivery.');
    return found;
  };
  /* Readings the person accepted. The browser sends keys only; an unknown key gives nothing. */
  async function acceptedReadings(payload) {
    const keys = strings(payload.acceptedReadings).filter((k) => /^[0-9a-f]{32}$/.test(k));
    if (!keys.length) return {};
    try {
      const found = await storage.getProposals([...new Set(keys)]);
      return Object.fromEntries(Object.entries(found).filter(([, v]) => v.proposal).map(([key, v]) => [key, v.proposal]));
    } catch { return {}; }
  }
  const issueOf = (payload, context) => {
    const key = text(payload.issueKey ?? context?.extension?.issue?.key, 'issueKey', 60);
    if (!ISSUE_KEY.test(key)) throw fail('BAD_INPUT', 'That is not an issue key.');
    return key.toUpperCase();
  };
  /* Teams this administrator can read: their own, and those of people on recent requests. */
  async function teamChoices(viewerId) {
    const people = [viewerId];
    try {
      const { requests } = await jira.fetchRequests({ maxResults: 50 });
      people.push(...requests.flatMap((r) => [r.requester?.accountId, r.approver?.accountId]).filter(Boolean));
    } catch (err) { if (needsConsent(err)) throw err; }
    const found = await twg.resolveTeams(people, { viewerId, timeLimitMs: 8000 });
    return (found.teamAris ?? []).filter((t) => t.id && t.displayName).sort((a, b) => (a.displayName < b.displayName ? -1 : 1));
  }
  async function recentDecisions() {
    try {
      const all = await storage.listGateDecisions(30);
      if (!all.length) return [];
      const allowed = await readableIssueKeys(jira)([...new Set(all.map((d) => d.issueKey))]);
      return all.filter((d) => allowed.has(d.issueKey)).slice(0, 10);
    } catch (err) {
      if (needsConsent(err)) throw err;
      return [];
    }
  }
  /* The active rule is what the gate enforces, so replacing it takes an administrator: of Jira, or of the one project
     when no wider rule is in force. Anyone who can write the page may still publish a page. */
  async function mayActivate(projectKey) {
    if (await jira.canEditTeams()) return true;
    if (!projectKey || !(await jira.canEditTeams(projectKey))) return false;
    const current = await storage.getActiveRule();
    return !current?.policyText || current.projectKey === projectKey;
  }
  const needRule = (rule) => {
    if (!rule?.policyText) throw fail('BAD_INPUT', 'Publish a spending rule first.');
  };

  return {
    getDigestDelivery: handle(async () => {
      const { admin } = await deliveryAdmin();
      return { ...(await delivery.get()), canManage: admin };
    }),
    enableDigestDelivery: handle(async (payload, viewerId) => {
      const { rule } = await requireDeliveryAdmin();
      if (payload.confirm !== true) throw fail('CONFIRM_REQUIRED', 'Turning on delivery needs confirm: true. Nothing was created.');
      const spaceId = String(payload.spaceId ?? '');
      if (!/^\d{1,20}$/.test(spaceId)) throw fail('BAD_INPUT', 'Choose a space.');
      needRule(rule);
      // The app writes as itself, so the space must be one this person can see.
      if (!(await confluence.listSpaces()).some((s) => s.id === spaceId)) throw fail('BAD_INPUT', 'Choose a space you can open.');
      return { ...(await delivery.enable({ spaceId, by: viewerId })), canManage: true };
    }),
    disableDigestDelivery: handle(async () => {
      await requireDeliveryAdmin();
      return { ...(await delivery.disable()), canManage: true };
    }),
    sendDigestNow: handle(async () => {
      const { rule } = await requireDeliveryAdmin();
      needRule(rule);
      return { ...(await delivery.sendNow()), canManage: true };
    }),

    getWorkspaceContext: handle(async (_payload, viewerId, context) => {
      let rehearsals = [];
      let storageAvailable = true;
      try {
        rehearsals = await storage.listRehearsals(viewerId);
      } catch {
        storageAvailable = false;
      }
      const type = String(context?.extension?.type ?? '');
      const issueKey = context?.extension?.issue?.key ?? null;
      return {
        accountId: viewerId,
        displayName: await jira.currentUserName(),
        product: ['jira', 'confluence'].find((p) => type.startsWith(`${p}:`)) ?? null,
        extensionType: type || null,
        issueKey,
        // The space a Confluence page or macro sits in, preselected as the announcement space.
        spaceId: type.startsWith('confluence:') && context?.extension?.space?.id ? String(context.extension.space.id) : null,
        canEditTeams: await jira.canEditTeams(),
        samplePolicies: SAMPLE_POLICIES, ledgerLabel: LEDGER_LABEL, storageAvailable, rehearsals
      };
    }),

    compilePolicy: handle(async (payload) => ({
      ast: compilePolicy(text(payload.text, 'text', 20000), { knownTeams: strings(payload.knownTeams, 50) })
    })),

    // Two models read the sentences the app's own reader left open or kept as a duty. Code checks both answers. A person
    // accepts what two of the three readers agree on, and it becomes a duty that is shown and decides nothing.
    readSentences: handle(async (payload) => {
      const sentences = [...new Set(Array.isArray(payload.sentences) ? payload.sentences : [])].filter((s) => typeof s === 'string' && s.trim() && s.length <= 700).slice(0, 12);
      if (!sentences.length || !readWithModel) throw fail('BAD_INPUT', 'Choose a sentence to read.');
      const known = await storage.getProposals(sentences.map(sentenceKey)).catch(() => ({}));
      const fresh = sentences.filter((s) => !known[sentenceKey(s)]);
      const read = fresh.length ? await readWithModel(fresh) : [];
      const found = [];
      for (const sentence of sentences) {
        const key = sentenceKey(sentence);
        const answer = read.find((r) => r.sentence === sentence);
        const answers = known[key]?.answers ?? answer?.proposals ?? null;
        if (!answers) { found.push({ key, sentence, state: 'NO_ANSWER', reason: answer?.reason ?? 'The model did not answer. Try again later.' }); continue; }
        const settled = secondReading(sentence, answers);
        // What the page may use later is the settled reading, stored here beside both answers.
        const proposal = settled.proposal ?? (settled.unsure ? UNSURE : null);
        if (!known[key]) await storage.saveProposal(key, { answers, proposal });
        found.push(settled.body ? { key, sentence, state: 'PROPOSED', reading: settled.body.reading, proposal }
          : settled.notARule ? { key, sentence, state: 'NOT_A_RULE' } : { key, sentence, state: 'UNSURE', reason: settled.unsure, proposal });
      }
      return { readings: found };
    }),

    runRehearsal: handle(async (payload, viewerId, context) => {
      const run = await rehearse(payload, viewerId, context);
      if (payload.saveAs) {
        try {
          await storage.saveRehearsal({ title: payload.saveAs, policyText: run.ast.source, by: viewerId });
        } catch (err) {
          if (err?.code === 'BAD_INPUT') throw err;
          run.warnings.push({ code: 'NOT_SAVED', message: 'The rehearsal ran but could not be saved.' });
        }
      }
      const { traces = null, summary = null, audienceGap = null } = run.result ?? {};
      return { ...run, traces, summary, audienceGap, teamLookup: run.graph.status };
    }),

    suggestFixes: handle(async (payload, viewerId, context) => {
      const run = await rehearse(payload, viewerId, context);
      const goal = typeof payload.goal === 'string' ? payload.goal : 'fewer_finance';
      const { status, message, notUnderstood } = run;
      if (status === 'NEEDS_WORDING') {
        return { status, message, notUnderstood, goal, suggestions: [], testedCount: 0, baseMetric: null, honestNote: message };
      }
      const found = suggestFixes({
        ast: run.ast,
        requests: run.requests,
        goal,
        announcementTeam: payload.announcementTeam || null,
        knownTeams: run.knownTeams,
        limit: Math.min(Math.max(1, Number(payload.limit) || 3), 5),
      });
      return { status, notUnderstood, ...found, message: [message, found.message].filter(Boolean).join(' ') || null };
    }),

    getIssueCheck: handle(async (payload, viewerId, context) => {
      if (!drift) return { hasActiveRule: false, issueKey: payload.issueKey ?? context?.extension?.issue?.key ?? null };
      const issueKey = text(payload.issueKey ?? context?.extension?.issue?.key, 'issueKey', 60, { optional: true }) || null;
      return drift.getIssueCheck({ issueKey, viewerId, cloudId: cloudIdFromContext(context) });
    }),

    // The workflow gate as an administrator needs to see it: what it enforces, who approves, and its last answers.
    getWorkflowGate: handle(async (_payload, viewerId) => {
      let rule = null;
      try { rule = await storage.getActiveRule(); } catch { rule = null; }
      const admin = Boolean(await jira.canEditTeams(rule?.projectKey ?? undefined));
      const approvers = await storage.getApprovers().catch(() => ({}));
      const roles = rule?.policyText ? rolesInRule(compileRule(rule)) : [];
      return {
        validatorName: 'Rehearsal spending policy gate', failClosed: true, canManage: admin,
        hasActiveRule: Boolean(rule?.policyText),
        activeRule: rule?.policyText ? {
          firstSentence: String(rule.policyText).split('\n').map((l) => l.trim()).find(Boolean) ?? null,
          digest: rule.digest ?? null,
          pageId: rule.pageId ?? null,
          projectKey: rule.projectKey ?? null,
          publishedAt: rule.publishedAt ?? null,
          sampleBacked: rule.sampleBacked === true,
        } : null,
        roles: roles.map((r) => ({ ...r, teamName: approvers[r.key]?.teamName ?? null, teamId: approvers[r.key]?.teamId ?? null })),
        ...(admin ? { teams: await teamChoices(viewerId), decisions: await recentDecisions() } : {}),
      };
    }),

    // Which Atlassian team approves for a role. Administrators only, and only a team they can read in the graph.
    saveApprovers: handle(async (payload, viewerId) => {
      const rule = await storage.getActiveRule();
      if (!(await jira.canEditTeams(rule?.projectKey ?? undefined))) throw fail('FORBIDDEN', 'Only a Jira administrator can choose who approves.');
      needRule(rule);
      const roles = rolesInRule(compileRule(rule));
      const given = payload.teams && typeof payload.teams === 'object' && !Array.isArray(payload.teams) ? payload.teams : {};
      const choices = await teamChoices(viewerId);
      const held = await storage.getApprovers();
      const saved = {};
      for (const { key, name } of roles) {
        const teamId = Object.hasOwn(given, key) ? given[key] : null;
        if (!teamId) continue;
        // A choice made earlier stays, even when this administrator cannot see that team.
        if (held[key]?.teamId === teamId) { saved[key] = { ...held[key], name }; continue; }
        const team = choices.find((t) => t.id === teamId);
        if (!team) throw fail('BAD_INPUT', `Choose a team you can see for ${name}.`);
        saved[key] = { name, teamId: team.id, teamName: team.displayName };
      }
      await storage.saveApprovers(saved, viewerId);
      return { roles: roles.map((r) => ({ ...r, teamName: saved[r.key]?.teamName ?? null, teamId: saved[r.key]?.teamId ?? null })) };
    }),

    getApprovalState: handle(async (payload, viewerId, context) => approvals.state({ issueKey: issueOf(payload, context), viewerId, cloudId: cloudIdFromContext(context) })),
    approveRequest: handle(async (payload, viewerId, context) => {
      if (payload.confirm !== true) throw fail('CONFIRM_REQUIRED', 'Approving needs confirm: true. Nothing was signed.');
      return approvals.approve({ issueKey: issueOf(payload, context), viewerId, cloudId: cloudIdFromContext(context), seen: payload.seen });
    }),
    withdrawApproval: handle(async (payload, viewerId, context) => approvals.withdraw({
      issueKey: issueOf(payload, context), viewerId, cloudId: cloudIdFromContext(context), id: text(payload.id, 'id', 40),
    })),

    // What was written to Teamwork Graph, what was refused, and the newest objects read back. Names of issues only for administrators.
    getGraphConnector: handle(async () => {
      const admin = Boolean(await jira.canEditTeams());
      const { problems, readBack, ...counts } = await connector.status({ newest: admin ? 4 : 0 });
      return { ...counts, canManage: admin, ...(admin ? { problems, readBack } : {}) };
    }),
    retryGraphObjects: handle(async () => {
      if (!(await jira.canEditTeams())) throw fail('FORBIDDEN', 'Only a Jira administrator can do this.');
      const requeued = await connector.requeue();
      return { requeued, ...(await connector.status()), canManage: true };
    }),

    getWeeklyDrift: handle(async (payload) => {
      if (!drift) return { hasActiveRule: false, activeRule: null, windowDays: 7, total: 0, differs: 0, matches: 0, waitingForGraph: 0, issueKeys: [], records: [] };
      const projectKey = text(payload.projectKey, 'projectKey', 60, { optional: true }) || null;
      return drift.getWeeklyDrift({ projectKey, readable: readableIssueKeys(jira), selected: purchaseRequestKeys(jira) });
    }),

    getWeeklyDigest: handle(async () => visibleDigest({ storage, readable: readableIssueKeys(jira) })),

    getNewlyUnlinkedGoals: handle(async (payload, viewerId, context) => {
      const projectKey = text(payload.projectKey, 'projectKey', 60, { optional: true }) || null;
      if (projectKey && !PROJECT_KEY.test(projectKey)) throw fail('BAD_INPUT', 'That is not a project key.');
      return findUnlinkedGoals({ jira, twg, storage, viewerId, projectKey, cloudId: cloudIdFromContext(context) });
    }),

    listProjects: handle(async () => ({ projects: await jira.listProjects() })),
    listSpaces: handle(async () => ({ spaces: await confluence.listSpaces() })),

    seedSampleJiraRequests: handle(async (payload, viewerId) => {
      const projectId = /^\d{1,20}$/.test(String(payload.projectId ?? '')) ? String(payload.projectId) : null;
      const projectKey = typeof payload.projectKey === 'string' && PROJECT_KEY.test(payload.projectKey) ? payload.projectKey : null;
      if (!projectId && !projectKey) throw fail('BAD_INPUT', 'Choose a project: give a valid projectId or projectKey.');
      if (payload.confirm !== true) throw fail('CONFIRM_REQUIRED', 'Creating sample issues needs confirm: true. Nothing was created.');
      const out = await jira.seedSamples({
        projectId, projectKey, viewerId,
        knownKeys: async (key) => {
          try { return await storage.getSampleKeys(key); } catch { return []; }
        }
      });
      if (out.status !== 'EXISTING') {
        try { await storage.saveSampleKeys(out.projectKey, out.keys); } catch { /* the issues exist either way */ }
      }
      return out;
    }),

    // Jira administrators only: an override counts in every project, so administering one project is not enough.
    // Each change is stored with who made it and when.
    saveTeamOverride: handle(async (payload, viewerId) => {
      if (!(await jira.canEditTeams())) throw fail('FORBIDDEN', 'Only a Jira administrator can change teams, because the change counts in every project.');
      return { override: await storage.saveOverride({ accountId: payload.accountId, teams: payload.teams, by: viewerId }) };
    }),

    publishToConfluence: handle(async (payload, viewerId, context) => {
      const title = text(payload.title, 'title', 200, { optional: true });
      if (!payload.pageId && !payload.spaceId) throw fail('BAD_INPUT', 'Choose a space or an existing page.');
      // No project means the whole site, so a key that is not one is refused before anything is published.
      const projectKey = text(payload.projectKey, 'projectKey', 60, { optional: true })?.toUpperCase() || null;
      if (projectKey && !PROJECT_KEY.test(projectKey)) throw fail('BAD_INPUT', 'That is not a project key.');
      // A published page and its receipt never use sample links on live issues, whatever the browser sends.
      const run = await rehearse({ ...payload, useSampleGraph: false }, viewerId, context);
      const { ast, requests, result } = run;
      if (run.warnings.some((w) => w.code === 'OVERRIDES_UNREADABLE')) {
        throw fail('PUBLISH_REFUSED', 'Saved team overrides could not be read. Try again.');
      }
      if (ast.clauses.some((c) => c.enabled !== false && c.kind === 'unparsed')) {
        throw fail('PUBLISH_REFUSED', 'A sentence in the policy was not understood. Reword or disable it first.');
      }
      if (run.status === 'NEEDS_WORDING') throw fail('PUBLISH_REFUSED', run.message);
      const badRate = ast.diagnostics.find((d) => ['INVALID_RATE', 'DUPLICATE_RATE'].includes(d.code));
      if (badRate) throw fail('PUBLISH_REFUSED', badRate.message);
      if (ast.diagnostics.some((d) => d.code === 'INVALID_RANGE')) {
        throw fail('PUBLISH_REFUSED', 'A clause has an impossible amount range.');
      }
      const decisions = ownerDecisions(payload.undecidedDecisions, result);
      const timestamp = new Date(now()).toISOString();
      const receipt = createReceipt({ ast, requests, result, timestamp, mode: run.mode });
      const ownerDecisionsHash = sha256(canonicalJson(decisions));
      const publication = {
        ownerDecisionsHash,
        publicationDigest: sha256(canonicalJson({ receiptHash: receipt.receiptHash, ownerDecisionsHash }))
      };
      const wording = renderPolicyText(ast);
      const section = renderReceiptStorage({
        publication, graph: run.graph.status === 'not_used' ? '' : run.graph.status,
        wording, result, requests, decisions, receipt,
        source: run.truncated ? `${run.source} (truncated to the first ${run.fetched} issues)` : run.source,
        label: run.label, overrideCount: run.overrides.length
      });
      const page = await confluence.publish({
        pageId: payload.pageId, spaceId: payload.spaceId, parentId: payload.parentId,
        title: title || `Rehearsal receipt ${timestamp}`, section
      });
      let receiptSaved = true;
      let activated = false;
      let notActivated = null;
      let graphAudience = null;
      // A rule rehearsed on no real request goes into force only when a Jira administrator says so, and that is kept on record.
      const invented = onlyInvented(run.mode, requests);
      const confirmed = payload.allowSampleRehearsal === true;
      try {
        await storage.saveReceipt({
          receiptHash: receipt.receiptHash, contentHash: receipt.contentHash, timestamp, mode: run.mode,
          source: run.source, by: viewerId, pageId: page.pageId, ...publication,
          flipped: result.summary.flipped, undecided: result.summary.undecided,
          ownerDecisions: Object.keys(decisions).length
        });
        if (!(await mayActivate(projectKey))) notActivated = 'NOT_ADMIN';
        else if (invented && !(confirmed && await jira.canEditTeams())) notActivated = 'SAMPLE_ONLY';
        else {
          if (invented) await storage.logActivation({ allowSampleRehearsal: true, digest: publication.publicationDigest, projectKey, by: viewerId });
          const rule = await storage.saveActiveRule({
            policyText: wording,
            // Team names the wording relies on, so a later check reads the same sentences the same way.
            knownTeams: run.knownTeams.filter((t) => wording.toLowerCase().includes(t.toLowerCase())),
            readings: ast.readings ?? {},
            digest: publication.publicationDigest,
            pageId: page.pageId,
            pageUrl: page.url,
            projectKey,
            publishedAt: timestamp,
            publishedBy: viewerId,
            audience: payload.graphAudience === 'SITE' ? 'SITE' : 'PUBLISHER',
            sampleBacked: invented,
          });
          activated = true;
          // The outbox keeps what the graph does not take now, so publishing never waits on it or fails with it.
          graphAudience = await connector?.publishPolicy(rule).catch(() => null) ?? null;
        }
      } catch {
        receiptSaved = false;
      }
      return { page, receipt, publication, ownerDecisions: decisions, receiptSaved, activated, notActivated, graphAudience, projectKey };
    }),

    getReceiptHistory: handle(async (payload) => ({ receipts: await storage.listReceipts(payload.limit) }))
  };
}
