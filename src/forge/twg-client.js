// Teamwork Graph lookups, always as the signed-in user. Dependencies are injected.
import { httpHint, needsConsent } from './http.js';

export const OPERATION = 'rehearsal_userTeams';
export const GOALS_OPERATION = 'rehearsal_requestGoals';
export const ROSTER_OPERATION = 'rehearsal_teamRoster';
export const SPACE_TEAMS_OPERATION = 'rehearsal_spaceTeams';
export const GOAL_UPDATES_OPERATION = 'rehearsal_goalUpdates';

const userTeamsQuery = (after) => `
  query rehearsal_userTeams($userId: ID!, $first: Int${after ? ', $after: String' : ''}) {
    atlassianUserInTeams(userId: $userId, first: $first${after ? ', after: $after' : ''}) {
      edges { node { ... on AtlassianTeam { id displayName } } }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

const requestGoalsQuery = (after) => `
  query rehearsal_requestGoals($id: ID!, $first: Int${after ? ', $after: String' : ''}) {
    jiraWorkItemGoals(id: $id, first: $first${after ? ', after: $after' : ''}) {
      edges { node { __typename ... on AtlassianGoal { id name key url archived } } }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

const teamRosterQuery = (after) => `
  query rehearsal_teamRoster($teamAri: ID!, $first: Int${after ? ', $after: String' : ''}) {
    atlassianTeamMembers(teamAri: $teamAri, first: $first${after ? ', after: $after' : ''}) {
      edges { node { __typename ... on AtlassianUser { accountId name } } }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

// The goal's latest status update, as its owner last reported it.
const GOAL_UPDATES_QUERY = `
  query rehearsal_goalUpdates($g: ID!, $first: Int) {
    atlassianGoalUpdates(goalId: $g, first: $first) {
      edges { node { __typename ... on AtlassianGoalUpdate { newState createdAt } } }
    }
  }
`;
const GOAL_ARI = /^ari:cloud:townsquare:[^\s/]+:goal\x2f[^\s]+$/i;
const GOAL_STATES = new Set(['PENDING', 'ON_TRACK', 'AT_RISK', 'OFF_TRACK', 'DONE', 'PAUSED', 'CANCELLED', 'ARCHIVED']);

const spaceTeamsQuery = (after) => `
  query rehearsal_spaceTeams($spaceAri: ID!, $first: Int${after ? ', $after: String' : ''}) {
    atlassianTeamsBySpace(spaceAri: $spaceAri, first: $first${after ? ', after: $after' : ''}) {
      edges { node { __typename ... on AtlassianTeam { id displayName } } }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

const TTL_MS = 3600000;
const MAX_PAGES = 4;
const SITE_ARI = /^ari:cloud:(?:jira|confluence)::site\/([0-9a-f-]{20,})$/i;

const safe = (s) => String(s).replace(/[^a-zA-Z0-9:._-]/g, '_');
export const cacheKey = (viewerId, accountId) => `twg:v1#${safe(viewerId)}#${safe(accountId)}`;
export function cloudIdFromContext(context) {
  if (typeof context?.cloudId === 'string' && context.cloudId) return context.cloudId;
  const install = context?.installContext;
  if (typeof install === 'string') return install.match(SITE_ARI)?.[1] ?? null;
  return null;
}

const unknown = (reason) => ({ teams: null, provenance: 'UNKNOWN', reason });
const overrideTeams = (o) => {
  const teams = Array.isArray(o) ? o : o?.teams;
  return Array.isArray(teams) && teams.length ? [...teams] : null;
};

export function createTwgClient({ requestTeamworkGraph, kvs = null, now = Date.now, budgetMs = 12000, concurrency = 4 }) {
  const memory = new Map();

  async function readCache(key) {
    let hit = memory.get(key);
    if (!hit && kvs) {
      try { hit = await kvs.get(key); } catch { hit = null; }
    }
    return hit && hit.expiresAt > now() && Array.isArray(hit.teams) && hit.teams.length ? hit : null;
  }

  async function writeCache(key, teams, extra = {}) {
    const value = { teams, ...extra, expiresAt: now() + TTL_MS };
    memory.set(key, value);
    if (kvs) {
      try { await kvs.set(key, value, { ttl: { value: 1, unit: 'HOURS' } }); } catch { /* a cache failure never fails the lookup */ }
    }
  }

  function withDeadline(promise, deadline) {
    let timer;
    return Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(Object.assign(new Error('time budget exceeded'), { budget: true })),
          Math.max(0, deadline - now()) + 1
        );
      })
    ]).finally(() => clearTimeout(timer));
  }

  async function executeGraph(queryText, variables, operationName, rootField) {
    const res = await requestTeamworkGraph(queryText, variables, operationName);
    const json = await res.json().catch(() => null);
    // GraphQL reports failures inside HTTP 200; data alongside errors is not trusted.
    if (res.ok === false || res.status >= 400) {
      throw Object.assign(new Error(`HTTP ${res.status}.${httpHint(res.status)}`), { status: res.status });
    }
    if (json?.errors?.length) throw new Error(String(json.errors[0]?.message || 'GraphQL error').slice(0, 160));
    const connection = json?.data?.[rootField];
    if (!Array.isArray(connection?.edges)) throw new Error('Unexpected response shape');
    return connection;
  }

  async function fetchPage(accountId, after) {
    const variables = { userId: `ari:cloud:identity::user/${accountId}`, first: 25 };
    if (after) variables.after = after;
    return executeGraph(userTeamsQuery(Boolean(after)), variables, OPERATION, 'atlassianUserInTeams');
  }

  async function fetchTeams(accountId, deadline) {
    const names = new Set();
    const teamAris = [];
    let after = null;
    for (let page = 0; page < MAX_PAGES; page++) {
      if (now() >= deadline) throw Object.assign(new Error('time budget exceeded'), { budget: true });
      const connection = await withDeadline(fetchPage(accountId, after), deadline);
      for (const edge of connection.edges) {
        // A team the viewer cannot read would otherwise drop out of the list.
        if (!edge?.node?.displayName) throw new Error('Team list could not be read completely');
        names.add(edge.node.displayName);
        if (edge.node.id) teamAris.push({ id: edge.node.id, displayName: edge.node.displayName });
      }
      if (!connection.pageInfo?.hasNextPage) return { names: [...names], teamAris };
      after = connection.pageInfo.endCursor;
      if (!after) break;
    }
    // A truncated team list could wrongly exclude a team, so it is not used.
    throw new Error('Team list could not be read completely');
  }

  async function lookup(accountId, viewerId, deadline, errors, discoveredTeams) {
    // Results depend on the viewer's permissions: no viewer, no cache.
    const key = viewerId ? cacheKey(viewerId, accountId) : null;
    const cached = key ? await readCache(key) : null;
    if (cached) {
      for (const t of cached.teamAris ?? []) discoveredTeams.set(t.id, t.displayName);
      return { teams: [...cached.teams], provenance: 'TEAMWORK_GRAPH_LIVE', reason: null };
    }
    let failure;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (now() >= deadline) {
        failure ??= { budget: true, message: 'time budget exceeded' };
        break;
      }
      try {
        const { names, teamAris } = await fetchTeams(accountId, deadline);
        for (const t of teamAris) discoveredTeams.set(t.id, t.displayName);
        if (!names.length) return unknown('NO_ROWS');
        if (key) await writeCache(key, names, { teamAris });
        return { teams: names, provenance: 'TEAMWORK_GRAPH_LIVE', reason: null };
      } catch (err) {
        if (needsConsent(err)) throw err;
        failure = err;
        if (err.budget || [401, 403, 429].includes(err.status)) break;
      }
    }
    const reason = failure.budget ? 'TIME_BUDGET' : 'QUERY_ERROR';
    errors.push({ accountId, reason, message: String(failure.message).slice(0, 160) });
    return unknown(reason);
  }

  async function resolveTeams(accountIds, { viewerId, overrides = {}, simulateEmpty = false, timeLimitMs = budgetMs } = {}) {
    const ids = [...new Set((accountIds || []).filter(Boolean))];
    const byAccount = {};
    const errors = [];
    const pending = [];
    const discoveredTeams = new Map();
    for (const id of ids) {
      const manual = Object.hasOwn(overrides, id) ? overrideTeams(overrides[id]) : null;
      if (manual) byAccount[id] = { teams: manual, provenance: 'MANUAL_OVERRIDE', reason: null };
      else if (simulateEmpty) byAccount[id] = unknown('NO_ROWS');
      else pending.push(id);
    }
    const deadline = now() + Math.min(budgetMs, timeLimitMs);
    let next = 0;
    const worker = async () => {
      while (next < pending.length) {
        const id = pending[next++];
        byAccount[id] = await lookup(id, viewerId, deadline, errors, discoveredTeams);
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, 4, pending.length) }, worker));

    const found = Object.values(byAccount).filter((r) => r.teams).length;
    let status = 'ok';
    if (simulateEmpty) status = 'empty';
    else if (errors.length) status = found ? 'partial' : 'unavailable';
    else if (!found) status = 'empty';
    const teamAris = [...discoveredTeams.entries()].map(([id, displayName]) => ({ id, displayName }));
    return { byAccount, status, errors, teamAris };
  }

  /* Curated query: jiraWorkItemGoals.
     Safety rule: an issue gets a row only when its read finished: no error, every page read and no goal
     hidden from the viewer. Without a row its goal link is unknown (see goalFacts in goal-health.js). */
  async function requestGoals(issueIds, { cloudId, simulateEmpty = false, timeLimitMs = budgetMs } = {}) {
    const ids = [...new Set((issueIds || []).map((id) => String(id)).filter(Boolean))];
    if (simulateEmpty || !ids.length) {
      return { status: 'empty', rows: {}, complete: false, errors: [], anyGoalFound: false };
    }
    const rows = {};
    const errors = [];
    let anyGoalFound = false;
    let allComplete = true;
    const deadline = now() + Math.min(budgetMs, timeLimitMs);
    let next = 0;

    const toAri = (id) => (id.startsWith('ari:') ? id : cloudId ? `ari:cloud:jira:${cloudId}:issue/${id}` : null);

    const fetchOne = async (id) => {
      const ari = toAri(id);
      if (!ari) { allComplete = false; return; }
      let failure;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (now() >= deadline) { failure ??= { budget: true, message: 'time budget exceeded' }; break; }
        try {
          const goals = [];
          let after = null;
          let pagedComplete = false;
          let hidden = false;
          for (let page = 0; page < MAX_PAGES; page++) {
            const variables = { id: ari, first: 10 };
            if (after) variables.after = after;
            const conn = await withDeadline(
              executeGraph(requestGoalsQuery(Boolean(after)), variables, GOALS_OPERATION, 'jiraWorkItemGoals'),
              deadline
            );
            for (const edge of conn.edges) {
              const node = edge?.node;
              if (!node?.id) hidden = true;
              else if (!node.archived) {
                goals.push({ id: node.id, key: node.key || null, name: node.name || node.key || node.id, url: node.url || null });
              }
            }
            if (!conn.pageInfo?.hasNextPage) { pagedComplete = true; break; }
            after = conn.pageInfo.endCursor;
            if (!after) break;
          }
          if (goals.length) anyGoalFound = true;
          if (pagedComplete && !hidden) rows[id] = goals;
          else allComplete = false;
          return;
        } catch (err) {
          if (needsConsent(err)) throw err;
          failure = err;
          if (err.budget || [401, 403, 429].includes(err.status)) break;
        }
      }
      allComplete = false;
      errors.push({ issueId: id, reason: failure?.budget ? 'TIME_BUDGET' : 'QUERY_ERROR', message: String(failure?.message || 'Error').slice(0, 160) });
    };

    const worker = async () => { while (next < ids.length) await fetchOne(ids[next++]); };
    await Promise.all(Array.from({ length: Math.min(concurrency, 4, ids.length) }, worker));

    let status = 'empty';
    if (errors.length) status = anyGoalFound ? 'partial' : 'unavailable';
    else if (anyGoalFound) status = allComplete ? 'live' : 'partial';
    else if (!allComplete) status = Object.keys(rows).length ? 'partial' : 'unavailable';
    return { status, rows, complete: allComplete && !errors.length && anyGoalFound, errors, anyGoalFound };
  }

  /* Curated query: atlassianTeamMembers.
     Safety rule: "not in team" is only known as false for a fully paged roster (complete: true).
     No limit on the number of teams. Budgets: the caller's time limit (4 s of the 18 s resolver budget in
     handlers.js, never above budgetMs = 12 s), 4 teams at a time, 4 pages of 25 members per team.
     Full rosters are cached per viewer for an hour, so a later call gets further. When time runs out
     the answer is complete: false with teamsTotal and teamsRead. */
  async function teamRoster(teamAris, { simulateEmpty = false, timeLimitMs = budgetMs, viewerId = null } = {}) {
    const list = (teamAris || [])
      .map((t) => (typeof t === 'string' ? { id: t, displayName: t } : t))
      .filter((t) => t?.id);
    if (simulateEmpty || !list.length) {
      return { status: 'empty', rows: {}, complete: false, errors: [], teamsTotal: list.length, teamsRead: 0 };
    }
    const rows = {};
    const errors = [];
    let anyMembers = false;
    let allComplete = true;
    const deadline = now() + Math.min(budgetMs, timeLimitMs);
    let next = 0;

    const fetchOne = async ({ id, displayName }) => {
      const key = viewerId ? `twg:v1#${safe(viewerId)}#roster#${safe(id)}` : null;
      const cached = key ? await readCache(key) : null;
      if (cached) {
        anyMembers = true;
        rows[id] = { displayName: displayName || id, members: [...cached.teams], complete: true };
        return;
      }
      let failure;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (now() >= deadline) { failure ??= { budget: true, message: 'time budget exceeded' }; break; }
        try {
          const members = new Set();
          let after = null;
          let complete = false;
          for (let page = 0; page < MAX_PAGES; page++) {
            const variables = { teamAri: id, first: 25 };
            if (after) variables.after = after;
            const conn = await withDeadline(
              executeGraph(teamRosterQuery(Boolean(after)), variables, ROSTER_OPERATION, 'atlassianTeamMembers'),
              deadline
            );
            for (const edge of conn.edges) {
              if (edge?.node?.accountId) members.add(edge.node.accountId);
            }
            if (!conn.pageInfo?.hasNextPage) { complete = true; break; }
            after = conn.pageInfo.endCursor;
            if (!after) break;
          }
          if (!complete) allComplete = false;
          if (members.size) anyMembers = true;
          rows[id] = { displayName: displayName || id, members: [...members], complete };
          if (key && complete && members.size) await writeCache(key, [...members]);
          return;
        } catch (err) {
          if (needsConsent(err)) throw err;
          failure = err;
          if (err.budget || [401, 403, 429].includes(err.status)) break;
        }
      }
      allComplete = false;
      errors.push({ teamAri: id, reason: failure?.budget ? 'TIME_BUDGET' : 'QUERY_ERROR', message: String(failure?.message || 'Error').slice(0, 160) });
    };

    const worker = async () => { while (next < list.length) await fetchOne(list[next++]); };
    await Promise.all(Array.from({ length: Math.min(concurrency, 4, list.length) }, worker));

    let status = 'empty';
    if (errors.length) status = anyMembers ? 'partial' : 'unavailable';
    else if (anyMembers) status = allComplete ? 'live' : 'partial';
    const teamsRead = Object.values(rows).filter((r) => r.complete).length;
    return { status, rows, complete: allComplete && !errors.length && anyMembers, errors, teamsTotal: list.length, teamsRead };
  }

  /* Curated query: atlassianTeamsBySpace.
     Sees which teams are linked to the Confluence announcement space. Only Confluence space ARIs are passed,
     so no Jira project scope is requested. */
  async function spaceTeams(spaceAris, { simulateEmpty = false, timeLimitMs = budgetMs } = {}) {
    const aris = [...new Set((spaceAris || []).filter((s) => typeof s === 'string' && s.startsWith('ari:')))];
    if (simulateEmpty || !aris.length) {
      return { status: 'empty', rows: {}, teams: [], complete: false, errors: [] };
    }
    const rows = {};
    const allTeamNames = new Set();
    const errors = [];
    let allComplete = true;
    const deadline = now() + Math.min(budgetMs, timeLimitMs);

    for (const ari of aris) {
      let failure;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (now() >= deadline) { failure ??= { budget: true, message: 'time budget exceeded' }; break; }
        try {
          const found = [];
          let after = null;
          let complete = false;
          let hidden = false;
          for (let page = 0; page < MAX_PAGES; page++) {
            const variables = { spaceAri: ari, first: 25 };
            if (after) variables.after = after;
            const conn = await withDeadline(
              executeGraph(spaceTeamsQuery(Boolean(after)), variables, SPACE_TEAMS_OPERATION, 'atlassianTeamsBySpace'),
              deadline
            );
            for (const edge of conn.edges) {
              if (!edge?.node?.displayName) hidden = true;
              else {
                found.push({ id: edge.node.id || null, displayName: edge.node.displayName });
                allTeamNames.add(edge.node.displayName);
              }
            }
            if (!conn.pageInfo?.hasNextPage) { complete = true; break; }
            after = conn.pageInfo.endCursor;
            if (!after) break;
          }
          if (!complete || hidden) allComplete = false;
          rows[ari] = found;
          failure = null;
          break;
        } catch (err) {
          if (needsConsent(err)) throw err;
          failure = err;
          if (err.budget || [401, 403, 429].includes(err.status)) break;
        }
      }
      if (failure) {
        allComplete = false;
        errors.push({ spaceAri: ari, reason: failure.budget ? 'TIME_BUDGET' : 'QUERY_ERROR', message: String(failure.message).slice(0, 160) });
      }
    }

    const teams = [...allTeamNames].sort();
    let status = 'empty';
    if (errors.length) status = teams.length ? 'partial' : 'unavailable';
    else if (teams.length) status = allComplete ? 'live' : 'partial';
    else if (!allComplete) status = 'unavailable';
    return { status, rows, teams, complete: allComplete && !errors.length && teams.length > 0, errors };
  }


  /* Curated query: atlassianGoalUpdates (operation rehearsal_goalUpdates).
     Reads the latest status update of each linked goal (on track, at risk, off track, ...).
     Wording about goal health ("linked to an on-track goal") is decided by it; a goal that cannot be read
     stays unknown. Needs read:graph:goal:atlassian and read:graph:goal-update:atlassian.
     Never throws: a tenant without the Goals app, a missing scope or a timeout answers an empty map. */
  async function fetchGoalUpdates(goalIds, { simulateEmpty = false, timeLimitMs = budgetMs } = {}) {
    const ids = [...new Set((goalIds || []).map((id) => String(id)).filter((id) => GOAL_ARI.test(id)))];
    if (simulateEmpty || !ids.length) return { status: 'empty', rows: {}, errors: [] };
    const rows = {};
    const errors = [];
    const deadline = now() + Math.min(budgetMs, timeLimitMs);
    let next = 0;
    const fetchOne = async (id) => {
      let failure;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (now() >= deadline) { failure ??= { budget: true, message: 'time budget exceeded' }; break; }
        try {
          const conn = await withDeadline(
            executeGraph(GOAL_UPDATES_QUERY, { g: id, first: 1 }, GOAL_UPDATES_OPERATION, 'atlassianGoalUpdates'),
            deadline
          );
          const node = conn.edges[0]?.node;
          const state = GOAL_STATES.has(node?.newState) ? node.newState : null;
          rows[id] = state ? { state, createdAt: typeof node.createdAt === 'string' ? node.createdAt : null } : null;
          return;
        } catch (err) {
          if (needsConsent(err)) throw err;
          failure = err;
          if (err.budget || [401, 403, 429].includes(err.status)) break;
        }
      }
      rows[id] = null;
      errors.push({ goalId: id, reason: failure?.budget ? 'TIME_BUDGET' : 'QUERY_ERROR', message: String(failure?.message || 'Error').slice(0, 160) });
    };
    const worker = async () => { while (next < ids.length) await fetchOne(ids[next++]); };
    await Promise.all(Array.from({ length: Math.min(concurrency, 4, ids.length) }, worker));
    const found = Object.values(rows).filter(Boolean).length;
    let status = found ? 'live' : 'empty';
    if (errors.length) status = found ? 'partial' : 'unavailable';
    return { status, rows, errors };
  }

  return { resolveTeams, requestGoals, teamRoster, spaceTeams, fetchGoalUpdates };
}
