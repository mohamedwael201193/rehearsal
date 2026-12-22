// Read-only access to one Jira Cloud site over an API token. Issues are read and mapped by the
// app's own adapter; this file supplies its transport and enforces what may be sent.
// No message here contains a header, a response body or a transport error, so the token cannot leak.

export const ENV = ['JIRA_BASE_URL', 'FORGE_EMAIL', 'FORGE_API_TOKEN'];
export const TIMEOUT_MS = 15000;
export const MAX_BYTES = 20_000_000;
const SEARCH = '/rest/api/3/search/jql';
const SITE = /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+atlassian\.net\/?$/i;

export class LiveError extends Error {}

export function readConfig(env) {
  if (ENV.some((name) => !env[name]?.trim())) {
    throw new LiveError(`Live Jira is not configured. Set ${ENV.join(', ')} in the server's environment.`);
  }
  const base = env.JIRA_BASE_URL.trim();
  if (!SITE.test(base)) {
    throw new LiveError('JIRA_BASE_URL must look like https://your-site.atlassian.net, with no credentials, port or path.');
  }
  const url = new URL(base);
  const auth = Buffer.from(`${env.FORGE_EMAIL.trim()}:${env.FORGE_API_TOKEN.trim()}`).toString('base64');
  return { origin: url.origin, host: url.host, authorization: `Basic ${auth}` };
}

async function readBody(res) {
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body ?? []) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new LiveError('A Jira response was larger than the size limit.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const problem = (status) => {
  if (status >= 300 && status < 400) return 'Jira answered with a redirect, which is not followed.';
  if (status === 401) return 'Jira refused the credentials (HTTP 401). Check FORGE_EMAIL and FORGE_API_TOKEN.';
  if (status === 429) return 'Jira is limiting requests (HTTP 429). Wait and try again.';
  return `Jira request failed with HTTP ${status}.`;
};

/* The adapter's requestJira. Only GET and the read-only search POST can be sent.
   `failure` keeps the first failed read, because the adapter tolerates some of them. */
export function createClient({ origin, authorization }) {
  const client = { failure: null };

  async function send(path, init) {
    const method = String(init.method ?? 'GET').toUpperCase();
    const url = new URL(path, origin);
    const allowed = url.origin === origin && url.pathname.startsWith('/rest/api/3/')
      && (method === 'GET' || (method === 'POST' && url.pathname === SEARCH));
    if (!allowed) throw new LiveError('Blocked: this server only reads from Jira.');
    let status;
    let text;
    try {
      const res = await fetch(url, {
        method,
        headers: { Accept: 'application/json', Authorization: authorization, ...(method === 'POST' && { 'Content-Type': 'application/json' }) },
        ...(method === 'POST' && { body: init.body }),
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      status = res.headers.get('x-seraph-loginreason') === 'AUTHENTICATED_FAILED' ? 401 : res.status;
      if (status < 200 || status >= 300) {
        await res.body?.cancel();
        throw new LiveError(problem(status));
      }
      text = await readBody(res);
    } catch (err) {
      if (err instanceof LiveError) throw err;
      throw new LiveError(err?.name === 'TimeoutError' ? 'Jira did not answer in time.' : 'Jira could not be reached.');
    }
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new LiveError('Jira returned a response that is not JSON.');
    }
    return { ok: true, status, json: async () => data };
  }

  client.requestJira = async (route, init = {}) => {
    const path = typeof route === 'string' ? route : route.value;
    try {
      return await send(path, init);
    } catch (err) {
      // Display names are cosmetic; every other read changes which requests or facts are seen.
      if (!path.startsWith('/rest/api/3/user/bulk?')) client.failure ??= err;
      throw err;
    }
  };
  return client;
}

export async function fetchLive(config, { projectKey, maxIssues }) {
  const { createJiraAdapter, PROJECT_KEY } = await import('../src/forge/jira-adapter.js');
  if (projectKey !== undefined && !PROJECT_KEY.test(projectKey)) throw new LiveError('projectKey is not a valid Jira project key.');
  const client = createClient(config);
  let found;
  try {
    found = await createJiraAdapter({ requestJira: client.requestJira }).fetchRequests({ projectKey, maxResults: maxIssues });
  } catch (err) {
    throw client.failure ?? (err instanceof LiveError ? err : new LiveError('Jira returned an unexpected response.'));
  }
  if (client.failure) throw client.failure;
  const requests = [...new Map(found.requests.map((r) => [r.id, r])).values()];
  return { requests, fetched: found.fetched, skipped: found.skipped, truncated: found.truncated };
}
