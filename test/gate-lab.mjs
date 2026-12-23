// One small company on fake Forge services, running the app's real gate, signing and connector code.
// `src` is the folder the code is loaded from, so the same attacks can run against a copy with one check taken out.
import { pathToFileURL } from 'node:url';
import { fakeKvs } from './fake-kvs.mjs';

export const POLICY = [
  'Gift cards are always refused.',
  'Marketing requests up to $200 are auto-approved.',
  'Purchases over $5,000 need VP approval.',
  'Purchases over $200 need Finance approval.',
  'Everything else is auto-approved.',
].join('\n');
export const TEAMS = { finance: 'team-finance', vp: 'team-vp' };
const DAY = 24 * 60 * 60 * 1000;
const reply = (json, status = 200) => ({ ok: status < 400, status, json: async () => json });
const adf = (lines) => ({ type: 'doc', content: lines.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) });

export async function loadApp(src) {
  const at = (file) => import(new URL(`forge/${file}`, pathToFileURL(`${src}/`)).href);
  const [validator, approvals, receipt, storage, jira, connector, facts, client, confluence, handlers] = await Promise.all(
    ['validator.js', 'approvals.js', 'approval-receipt.js', 'storage.js', 'jira-adapter.js', 'twg-connector.js', 'gate-facts.js', 'twg-client.js', 'confluence-adapter.js', 'handlers.js'].map(at));
  return { ...validator, ...approvals, ...receipt, ...storage, ...jira, ...connector, ...facts, ...client, ...confluence, ...handlers };
}

/* A site with one published rule, a Finance team, a VP team, and requests from Rep. */
export async function createLab(app, { policy = POLICY, projectKey = null, connected = false } = {}) {
  let clock = Date.parse('2026-12-01T09:00:00Z');
  const now = () => clock;
  const kvs = fakeKvs();
  // Something another person does in the instant before the first write to a key of this kind.
  let meanwhile = null;
  const write = kvs.set;
  kvs.set = async (key, ...rest) => {
    if (meanwhile && key.startsWith(meanwhile.prefix)) {
      const { act } = meanwhile;
      meanwhile = null;
      await act();
    }
    return write(key, ...rest);
  };
  const storage = app.createStorage({ kvs });
  const issues = new Map();
  const people = {
    rep: [{ id: 'team-sales', name: 'Sales' }], mark: [{ id: 'team-marketing', name: 'Marketing' }],
    fin: [{ id: TEAMS.finance, name: 'Finance' }], vic: [{ id: TEAMS.vp, name: 'VP' }],
    // Someone made a team of their own and called it Finance.
    imposter: [{ id: 'team-fake', name: 'Finance' }],
  };
  const world = { jiraDown: false, graphDown: false, storageDown: false, siteDown: false, copiesDown: false, goals: {},
    // Jira: who administers the site, and which projects the others administer.
    admin: false, projectAdmin: [],
    // Confluence: the rule's page 7 under its parent 6, in a space a group can view.
    pages: { 7: { state: 'OPEN', parentId: '6' }, 6: { state: 'OPEN' } }, spaceViewers: ['group'], confluenceDown: false,
  };

  const requestJira = async (url) => {
    if (world.jiraDown) return reply({}, 503);
    if (url.value.includes('/mypermissions')) {
      const project = /projectKey=([^&]+)/.exec(url.value)?.[1];
      return reply({ permissions: { ADMINISTER: { havePermission: world.admin }, ADMINISTER_PROJECTS: { havePermission: world.projectAdmin.includes(project) } } });
    }
    if (url.value.endsWith('/search/jql')) return reply({ issues: [...issues.values()], isLast: true });
    if (url.value.endsWith('/field')) return reply([{ id: 'customfield_1', name: 'Amount', custom: true }, { id: 'customfield_2', name: 'Vendor', custom: true }]);
    if (url.value.endsWith('/serverInfo')) return world.siteDown ? reply({}, 503) : reply({ baseUrl: 'https://example.atlassian.net' });
    const key = /issue\/([^?]+)/.exec(url.value)?.[1];
    return issues.has(key) ? reply(structuredClone(issues.get(key))) : reply({}, 404);
  };
  const jira = app.createJiraAdapter({ requestJira });
  const client = app.createTwgClient({ requestTeamworkGraph: async (query, variables) => {
    if (world.graphDown) return reply({}, 503);
    const edges = (people[String(variables.userId).split('/').pop()] ?? []).map((t) => ({ node: { id: t.id, displayName: t.name } }));
    return reply({ data: { atlassianUserInTeams: { edges, pageInfo: { hasNextPage: false } } } });
  } });
  const twg = {
    // The app's own client reads the teams, over a stand-in for the network only.
    resolveTeams: (...args) => client.resolveTeams(...args),
    async requestGoals(ids) {
      return { rows: world.graphDown ? {} : Object.fromEntries(ids.filter((id) => world.goals[id]).map((id) => [id, world.goals[id]])) };
    },
    async fetchGoalUpdates(ids) { return { status: 'live', rows: Object.fromEntries(ids.map((id) => [id, null])) }; },
  };

  const requestConfluence = async (url, init) => {
    if (init.method === 'POST') return reply({ id: '7', version: { number: 1 }, _links: { base: 'https://example.atlassian.net/wiki', webui: '/p/7' } });
    if (world.confluenceDown) return reply({}, 503);
    if (url.value.includes('/spaces/')) return reply({ results: world.spaceViewers.map((type) => ({ principal: { type, id: 'x' }, operation: { key: 'read', targetType: 'space' } })) });
    const id = /pages\/(\d+)/.exec(url.value)?.[1];
    const page = world.pages[id];
    if (!page) return reply({}, 404);
    if (url.value.endsWith('/restriction-state')) return reply({ state: page.state });
    return reply({ id, status: 'current', spaceId: '9', parentId: page.parentId ?? null, parentType: page.parentId ? 'page' : null });
  };
  const confluence = app.createConfluenceAdapter({ requestConfluence });

  const stored = new Map();
  const graph = {
    async setObjects({ objects }) {
      for (const o of objects) stored.set(o.id, structuredClone(o));
      return { success: true, results: { accepted: objects.map((o) => ({ entityId: o.id })), rejected: [] } };
    },
    async getObjectByExternalId({ externalId }) { return world.copiesDown ? { success: false, error: 'unavailable' } : { success: true, object: structuredClone(stored.get(externalId) ?? null) }; },
    async getObjectIndexStatusByExternalId() { return { success: true, status: 'INDEXED' }; },
  };
  const connector = app.createTwgConnector({ graph, storage, siteUrl: () => jira.siteUrl(), openToSite: (id) => confluence.openToSite(id), now, log: null });
  if (connected) await storage.saveConnection({ connectionId: 'c1', name: 'Rehearsal' });
  const approvals = app.createApprovalService({ storage, jira, twg, publish: connector.publishDecision, now });
  const downStorage = new Proxy(storage, { get: (t, k) => (world.storageDown && k !== 'saveGateDecision' ? async () => { throw new Error('storage is down'); } : t[k]) });
  const gate = app.createPolicyValidator({ storage: downStorage, appJira: jira, graphAs: () => (world.noImpersonation ? null : twg), witness: connector.witness, now, log: null });

  const publish = (policyText = policy, digest = 'digest-1', audience = 'PUBLISHER') => storage.saveActiveRule({ policyText, digest, projectKey, pageId: '7', publishedBy: 'admin', audience });
  if (policy) await publish();
  await storage.saveApprovers({
    finance: { name: 'Finance', teamId: TEAMS.finance, teamName: 'Finance' }, vp: { name: 'VP', teamId: TEAMS.vp, teamName: 'VP' },
  }, 'admin');

  const handlers = app.createHandlers({ storage, twg, jira, confluence, approvals, connector, now });
  const context = { cloudId: 'cloud-1' };
  const lab = {
    app, kvs, storage, world, people, issues, approvals, connector, twg, jira, graph: stored, publish, now,
    pass: (ms) => { clock += ms; }, DAY,
    issue(key, lines, { by = 'rep', creator = by, labels = [], summary = 'Purchase request', comments = [], fields = {} } = {}) {
      issues.set(key, {
        id: key.replace(/\D/g, ''), key,
        fields: {
          summary, description: adf(lines), labels, created: '2026-11-30T09:00:00Z', status: { name: 'To Do' }, project: { key: key.split('-')[0] },
          reporter: { accountId: by, displayName: by }, creator: { accountId: creator, displayName: creator },
          comment: { comments: comments.map((body) => ({ author: { accountId: by }, body: adf([body]) })) },
          ...fields,
        },
        changelog: { histories: [] },
      });
    },
    edit(key, change) { change(issues.get(key).fields); },
    describe: (key, lines) => { issues.get(key).fields.description = adf(lines); },
    adf,
    move: (key, { by = 'rep', modifiedFields = {} } = {}) => gate({ issue: { key }, user: { accountId: by }, transition: { name: 'Done' }, context, modifiedFields }),
    raw: (payload) => gate(payload),
    // What a screen of the app asks for, as this person.
    ask: (name, accountId, payload = {}) => handlers[name]({ payload, context: { accountId, ...context } }),
    meanwhile: (prefix, act) => { meanwhile = { prefix, act }; },
    comment: (key, body, by = 'rep') => { issues.get(key).fields.comment.comments.push({ author: { accountId: by }, body: adf([body]) }); },
    look: (key, viewerId) => approvals.state({ issueKey: key, viewerId, ...context }),
    async sign(key, viewerId, seen) {
      const state = seen ?? (await approvals.state({ issueKey: key, viewerId, ...context })).seen;
      return approvals.approve({ issueKey: key, viewerId, ...context, seen: state });
    },
    withdraw: (key, viewerId, id) => approvals.withdraw({ issueKey: key, viewerId, ...context, id }),
  };
  return lab;
}
