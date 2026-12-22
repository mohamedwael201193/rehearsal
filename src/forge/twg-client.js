// Teamwork Graph team lookup, always as the signed-in user. Dependencies are injected.
import { httpHint, needsConsent } from './http.js';

export const OPERATION = 'rehearsal_userTeams';
const query = (after) => `
  query rehearsal_userTeams($userId: ID!, $first: Int${after ? ', $after: String' : ''}) {
    atlassianUserInTeams(userId: $userId, first: $first${after ? ', after: $after' : ''}) {
      edges { node { ... on AtlassianTeam { id displayName } } }
      pageInfo { hasNextPage endCursor }
    }
  }
`;
const TTL_MS = 3600000;
const MAX_PAGES = 4;

const safe = (s) => String(s).replace(/[^a-zA-Z0-9:._-]/g, '_');
export const cacheKey = (viewerId, accountId) => `twg:v1#${safe(viewerId)}#${safe(accountId)}`;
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
    return hit && hit.expiresAt > now() && Array.isArray(hit.teams) && hit.teams.length ? hit.teams : null;
  }

  async function writeCache(key, teams) {
    const value = { teams, expiresAt: now() + TTL_MS };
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

  async function fetchPage(accountId, after) {
    const variables = { userId: `ari:cloud:identity::user/${accountId}`, first: 25 };
    if (after) variables.after = after;
    const res = await requestTeamworkGraph(query(Boolean(after)), variables, OPERATION);
    const json = await res.json().catch(() => null);
    // GraphQL reports failures inside HTTP 200; data alongside errors is not trusted.
    if (res.ok === false || res.status >= 400) {
      throw Object.assign(new Error(`HTTP ${res.status}.${httpHint(res.status)}`), { status: res.status });
    }
    if (json?.errors?.length) throw new Error(String(json.errors[0]?.message || 'GraphQL error').slice(0, 160));
    const connection = json?.data?.atlassianUserInTeams;
    if (!Array.isArray(connection?.edges)) throw new Error('Unexpected response shape');
    return connection;
  }

  async function fetchTeams(accountId, deadline) {
    const names = new Set();
    let after = null;
    for (let page = 0; page < MAX_PAGES; page++) {
      if (now() >= deadline) throw Object.assign(new Error('time budget exceeded'), { budget: true });
      const connection = await withDeadline(fetchPage(accountId, after), deadline);
      for (const edge of connection.edges) {
        // A team the viewer cannot read would otherwise drop out of the list.
        if (!edge?.node?.displayName) throw new Error('Team list could not be read completely');
        names.add(edge.node.displayName);
      }
      if (!connection.pageInfo?.hasNextPage) return [...names];
      after = connection.pageInfo.endCursor;
      if (!after) break;
    }
    // A truncated team list could wrongly exclude a team, so it is not used.
    throw new Error('Team list could not be read completely');
  }

  async function lookup(accountId, viewerId, deadline, errors) {
    // Results depend on the viewer's permissions: no viewer, no cache.
    const key = viewerId ? cacheKey(viewerId, accountId) : null;
    const cached = key ? await readCache(key) : null;
    if (cached) return { teams: [...cached], provenance: 'TEAMWORK_GRAPH_LIVE', reason: null };
    let failure;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (now() >= deadline) {
        failure ??= { budget: true, message: 'time budget exceeded' };
        break;
      }
      try {
        const teams = await fetchTeams(accountId, deadline);
        if (!teams.length) return unknown('NO_ROWS');
        if (key) await writeCache(key, teams);
        return { teams, provenance: 'TEAMWORK_GRAPH_LIVE', reason: null };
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
        byAccount[id] = await lookup(id, viewerId, deadline, errors);
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, 4, pending.length) }, worker));

    const found = Object.values(byAccount).filter((r) => r.teams).length;
    let status = 'ok';
    if (simulateEmpty) status = 'empty';
    else if (errors.length) status = found ? 'partial' : 'unavailable';
    else if (!found) status = 'empty';
    return { byAccount, status, errors };
  }

  return { resolveTeams };
}
