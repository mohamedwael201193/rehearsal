// Wiring only. Logic lives in src/forge.
import resolverModule from '@forge/resolver';
import apiModule, { route } from '@forge/api';
import { kvs, WhereConditions } from '@forge/kvs';
import { createTwgClient } from './forge/twg-client.js';
import { createJiraAdapter } from './forge/jira-adapter.js';
import { createConfluenceAdapter } from './forge/confluence-adapter.js';
import { createStorage } from './forge/storage.js';
import { createHandlers } from './forge/handlers.js';
import { createProbe } from './forge/probe.js';

// Both packages are CommonJS: the bundler unwraps `default`, plain Node does not.
const Resolver = resolverModule.default ?? resolverModule;
const api = apiModule.default ?? apiModule;

const handlers = createHandlers({
  twg: createTwgClient({
    requestTeamworkGraph: (query, variables, operationName) =>
      api.asUser().requestTeamworkGraph(query, variables, operationName),
    kvs
  }),
  jira: createJiraAdapter({ requestJira: (url, init) => api.asUser().requestJira(url, init) }),
  confluence: createConfluenceAdapter({ requestConfluence: (url, init) => api.asUser().requestConfluence(url, init) }),
  storage: createStorage({ kvs, beginsWith: WhereConditions.beginsWith }),
  probe: createProbe({ api, route })
});

const resolver = new Resolver();
for (const [name, handler] of Object.entries(handlers)) resolver.define(name, handler);

export const probeResolver = resolver.getDefinitions();
