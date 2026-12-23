// Pure part of useRehearsal: what is on screen, built the same way the server builds it.
import { compilePolicy, toggleClause } from '../../src/engine/policy-compiler.js';
import { replay, computeGraphImpact } from '../../src/engine/replay-engine.js';
import { applyPackGoalLinks, getPolicyPack, DEFAULT_PACK_ID } from '../../src/data/policy-packs.js';

export function teamNames(base, overrides = {}) {
  return [...new Set([...base, ...Object.values(overrides).flat()])].sort();
}

// Disabled sentences go through toggleClause, as on the server, so diagnostics and digest agree.
export function compileDraft(stored, knownTeams, siteTeams, readings = {}) {
  return stored.clauses.reduce((ast, clause, i) => (clause.enabled || !ast.clauses[i]
    ? ast : toggleClause(ast, ast.clauses[i].id, false)), compilePolicy(stored.source, { knownTeams, readings, ...(siteTeams ? { siteTeams } : {}) }));
}

export function applyTeams(requests, overrides, simulateEmpty) {
  return requests.map((request) => {
    const manual = overrides[request.requester?.accountId];
    if (manual?.length) return { ...request, teams: manual, teamProvenance: 'MANUAL_OVERRIDE' };
    if (simulateEmpty && request.teamProvenance !== 'MANUAL_OVERRIDE') {
      return { ...request, teams: null, teamProvenance: 'UNKNOWN' };
    }
    return request;
  });
}

export function applyGraphEdges(requests, { overrides = {}, disabledEdges = {}, useSampleGraph = false, isLedger = false, packId = DEFAULT_PACK_ID } = {}) {
  const withTeams = applyTeams(requests, overrides, Boolean(disabledEdges.teams));
  if (disabledEdges.goals) {
    return withTeams.map((r) => ({ ...r, goalLinked: null, goals: [], goalProvenance: 'UNKNOWN' }));
  }
  const hasLiveGoals = withTeams.some((r) => r.goalLinked !== null && r.goalLinked !== undefined && r.goalProvenance === 'TEAMWORK_GRAPH_LIVE');
  if (isLedger || (useSampleGraph && !hasLiveGoals)) {
    return applyPackGoalLinks(withTeams, packId, { enabled: true });
  }
  // Sample links a server run added for the sample switch are dropped once the switch is off.
  return withTeams.map((r) => (r.goalProvenance === 'DEMO_GRAPH'
    ? { ...r, goalLinked: null, goals: [], goalProvenance: 'UNKNOWN' } : r));
}

/* The goal-health edge removed: links stay, their state is unknown. The same step the engine's own ablation takes. */
export function withoutGoalHealth(requests, off = true) {
  return off ? requests.map((r) => ({ ...r, goals: (r.goals ?? []).map((g) => ({ ...g, state: null })) })) : requests;
}

export function activeSpaceTeamsFor({ disabledEdges = {}, serverSpaceTeams = [], useSampleGraph = false, isLedger = false, packId = DEFAULT_PACK_ID } = {}) {
  if (disabledEdges.space) return [];
  if (serverSpaceTeams?.length) return serverSpaceTeams;
  if (isLedger || useSampleGraph) return getPolicyPack(packId).spaceTeams.teams;
  return [];
}

/* True when sample links are on top of live Jira issues. */
export function sampleOverlayActive(requests, isLedger) {
  return !isLedger && requests.some((r) => r.goalProvenance === 'DEMO_GRAPH');
}

/* The first-tier approver the draft names, when it names exactly one. */
export function namedFirstApprover(ast) {
  const names = new Set((ast?.clauses ?? [])
    .filter((c) => c.enabled !== false && c.verdict === 'NEEDS_FINANCE' && c.approver).map((c) => c.approver));
  return names.size === 1 ? [...names][0] : null;
}

export function localReplay({ ast, requests, announcementTeam, overrides = {}, simulateEmpty = false, serverGap = null, spaceTeams = null }) {
  const peopleTeams = {};
  // The server knows approver teams; keep what it said about the same announcement team.
  if (!simulateEmpty && serverGap?.announcementTeam && serverGap.announcementTeam === announcementTeam) {
    for (const person of serverGap.covered) peopleTeams[person.accountId] = [announcementTeam];
    for (const person of serverGap.missing) peopleTeams[person.accountId] = ['Another team'];
  }
  Object.assign(peopleTeams, overrides);
  const out = replay({ draft: ast, requests, announcementTeam, peopleTeams, spaceTeams });
  const audience = out.audienceGap;
  if (audience.status === 'COMPLETE' && out.traces.some((t) => t.missingFacts.includes('team_membership'))) {
    audience.status = audience.covered.length ? 'PARTIAL' : 'UNKNOWN';
  }
  return out;
}

export function localGraphImpact({ ast, baseRequests, announcementTeam, overrides = {}, spaceTeams = null }) {
  return computeGraphImpact({ draft: ast, requests: baseRequests, announcementTeam, peopleTeams: overrides, spaceTeams });
}

export function publishInput({ ast, result, source, mode, announcementTeam, simulateEmpty, disabledEdges = {}, knownTeams, ownerDecisions, onlyProject = null, graphAudience = null, allowSampleRehearsal = false, target = {} }) {
  const open = new Set(result.traces.filter((t) => t.rehearsedOutcome === 'UNDECIDED').map((t) => t.requestId));
  const { spaceId, pageId, parentId, title, projectKey } = target;
  const disabledList = Object.entries(disabledEdges).filter(([, on]) => on).map(([k]) => k);
  return {
    text: ast.source,
    acceptedReadings: Object.keys(ast.readings ?? {}),
    ...(mode === 'ledger' ? {} : source),
    ...(mode !== 'ledger' && onlyProject ? { onlyProject } : {}),
    mode,
    announcementTeam,
    simulateEmptyGraph: Boolean(simulateEmpty || disabledEdges.teams),
    disabledEdges: disabledList,
    // Sample links are a preview only; nothing published uses them.
    useSampleGraph: false,
    disabledClauseIds: ast.clauses.filter((c) => !c.enabled).map((c) => c.id),
    knownTeams,
    spaceId, pageId, parentId, title,
    // Where the gate enforces the rule. Left out, it is the whole site.
    ...(projectKey ? { projectKey } : {}),
    ...(graphAudience ? { graphAudience } : {}),
    ...(allowSampleRehearsal ? { allowSampleRehearsal: true } : {}),
    undecidedDecisions: Object.fromEntries(Object.entries(ownerDecisions).filter(([id]) => open.has(id))),
  };
}
