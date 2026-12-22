// Live platform check. `api` and `route` are the @forge/api exports, injected.
import { OPERATION } from './twg-client.js';
import { needsConsent } from './http.js';

const redact = (s) => String(s).replace(/ari:[^\s"']+|\b\d+:[0-9a-f-]{16,}|\b[0-9a-f]{24}\b/gi, '[id]').slice(0, 160);

const Q_USER_TEAMS = `
  query rehearsal_userTeams($userId: ID!, $first: Int) {
    atlassianUserInTeams(userId: $userId, first: $first) {
      edges { node { ... on AtlassianTeam { id displayName } } }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

export function createProbe({ api, route }) {
  async function check(run) {
    const t0 = Date.now();
    try {
      const { res, ...rest } = await run();
      return { status: res.status, ms: Date.now() - t0, ...rest };
    } catch (err) {
      if (needsConsent(err)) throw err;
      return { error: String(err?.name || 'Error') };
    }
  }

  return async (context) => ({
    accountIdPresent: Boolean(context?.accountId),
    twg: await check(async () => {
      const res = await api.asUser().requestTeamworkGraph(
        Q_USER_TEAMS,
        { userId: `ari:cloud:identity::user/${context.accountId}`, first: 25 },
        OPERATION
      );
      const json = await res.json().catch(() => null);
      const edges = json?.data?.atlassianUserInTeams?.edges || [];
      return {
        res,
        errors: json?.errors?.map((e) => redact(e.message)) || [],
        teamCount: edges.length,
        teams: edges.map((e) => e?.node?.displayName).filter(Boolean)
      };
    }),
    jira: await check(async () => {
      const res = await api.asUser().requestJira(
        route`/rest/api/3/search/jql?jql=updated+%3E%3D+-30d+ORDER+BY+updated+DESC&maxResults=5&fields=summary,status,reporter`
      );
      const json = await res.json().catch(() => null);
      return { res, issueCount: json?.issues?.length || 0 };
    }),
    confluence: await check(async () => {
      const res = await api.asUser().requestConfluence(route`/wiki/api/v2/spaces?limit=5`);
      const json = await res.json().catch(() => null);
      return { res, spaceCount: json?.results?.length || 0 };
    })
  });
}
