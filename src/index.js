// Wiring only. Logic lives in src/forge.
import resolverModule from '@forge/resolver';
import apiModule from '@forge/api';
import { kvs, WhereConditions } from '@forge/kvs';
import { graph } from '@forge/teamwork-graph';
import { chat } from '@forge/llm';
import { createTwgClient } from './forge/twg-client.js';
import { createJiraAdapter } from './forge/jira-adapter.js';
import { createConfluenceAdapter } from './forge/confluence-adapter.js';
import { createStorage } from './forge/storage.js';
import { createDriftService } from './forge/drift.js';
import { createPolicyValidator } from './forge/validator.js';
import { createDigestJob, createDigestBuilder } from './forge/digest.js';
import { createDigestDelivery } from './forge/digest-delivery.js';
import { createHandlers } from './forge/handlers.js';
import { createRovoActions } from './forge/rovo-actions.js';
import { createApprovalService } from './forge/approvals.js';
import { secondReading } from './engine/policy-compiler.js';
import { createModelReader } from './forge/model-reader.js';
import { createTwgConnector } from './forge/twg-connector.js';

// Both packages are CommonJS: the bundler unwraps `default`, plain Node does not.
const Resolver = resolverModule.default ?? resolverModule;
const api = apiModule.default ?? apiModule;

const storage = createStorage({ kvs, beginsWith: WhereConditions.beginsWith });
const twg = createTwgClient({
  requestTeamworkGraph: (query, variables, operationName) =>
    api.asUser().requestTeamworkGraph(query, variables, operationName),
  kvs
});
const userJira = createJiraAdapter({ requestJira: (url, init) => api.asUser().requestJira(url, init) });
const appJira = createJiraAdapter({ requestJira: (url, init) => api.asApp().requestJira(url, init) });
const confluence = createConfluenceAdapter({ requestConfluence: (url, init) => api.asUser().requestConfluence(url, init) });
const drift = createDriftService({ storage, appJira, userJira, twg });

// The digest page is created and updated as the app, never as a person.
const appConfluence = createConfluenceAdapter({ requestConfluence: (url, init) => api.asApp().requestConfluence(url, init) });
const delivery = createDigestDelivery({ storage, confluence: appConfluence, build: createDigestBuilder({ storage, appJira }) });

// Writes published rules and signed approvals into Teamwork Graph and reads them back.
const connector = createTwgConnector({ graph, storage, siteUrl: () => appJira.siteUrl(), openToSite: (pageId) => appConfluence.openToSite(pageId) });
export const graphConnection = (request) => connector.onConnectionChange(request);
export const graphSync = () => connector.sync({ deadline: Date.now() + 45000 });

// Signing runs in the approver's own session.
const approvals = createApprovalService({ storage, jira: userJira, twg, publish: connector.publishDecision });

const handlers = createHandlers({ twg, jira: userJira, confluence, storage, drift, delivery, approvals, connector, readWithModel: createModelReader({ chat, settled: (sentence, answers) => !secondReading(sentence, answers).unsure }) });

const digestJob = createDigestJob({ storage, appJira, delivery });
export const weeklyDigest = () => digestJob();

const resolver = new Resolver();
for (const [name, handler] of Object.entries(handlers)) resolver.define(name, handler);

export const uiResolver = resolver.getDefinitions();
export const onRequestEvent = (event) => drift.onRequestEvent(event);

// Jira workflow gate. Jira is read as the app. Teamwork Graph is read as the person moving the issue.
const graphAs = (accountId) => (accountId ? createTwgClient({
  requestTeamworkGraph: (query, variables, operationName) => api.asUser(accountId).requestTeamworkGraph(query, variables, operationName),
  budgetMs: 5000,
}) : null);
const validatePolicy = createPolicyValidator({ storage, appJira, graphAs, witness: connector.witness });
export const validatePolicyTransition = (event) => validatePolicy(event);

// Read-only Rovo agent actions, run as the person asking.
const rovo = createRovoActions({ twg, jira: userJira, confluence, storage, drift, approvals });
export const rehearsePolicyDraft = (payload, context) => rovo.rehearsePolicyDraft(payload, context);
export const checkIssuePolicy = (payload, context) => rovo.checkIssuePolicy(payload, context);
export const ablateTeamworkGraph = (payload, context) => rovo.ablateTeamworkGraph(payload, context);
export const weeklyDriftCheck = (payload, context) => rovo.weeklyDriftCheck(payload, context);
