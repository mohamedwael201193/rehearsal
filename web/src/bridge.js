/* global __FORGE__ */
import { compilePolicy, toggleClause } from '../../src/engine/policy-compiler.js';
import { replay, computeGraphImpact, usesGoalHealth } from '../../src/engine/replay-engine.js';
import { policyStatus } from '../../src/engine/policy-status.js';
import { suggestFixes } from '../../src/engine/smallest-fix.js';
import { applyPackGoalLinks, getPolicyPack, DEFAULT_PACK_ID } from '../../src/data/policy-packs.js';
import { createReceipt, canonicalJson, sha256 } from '../../src/engine/receipt.js';
import { Q4_FINANCE_LEDGER, SAMPLE_POLICIES, LEDGER_LABEL } from '../../src/data/q4-finance-ledger.js';

import { weeklyDigestFrom } from './workspace/cw33.js';

export const HANDLERS = ['getWorkspaceContext', 'compilePolicy', 'runRehearsal', 'suggestFixes',
  'getIssueCheck', 'getWeeklyDrift', 'getWeeklyDigest', 'getNewlyUnlinkedGoals', 'getWorkflowGate', 'saveApprovers', 'getApprovalState', 'approveRequest', 'withdrawApproval',
  'getGraphConnector', 'retryGraphObjects', 'readSentences', 'listProjects', 'seedSampleJiraRequests', 'saveTeamOverride',
  'listSpaces', 'publishToConfluence', 'getReceiptHistory',
  'getDigestDelivery', 'enableDigestDelivery', 'disableDigestDelivery', 'sendDigestNow'];

const ok = (data) => ({ ok: true, data });
const no = (code, message) => ({ ok: false, error: { code, message } });
const TEAMS = [...new Set(Q4_FINANCE_LEDGER.flatMap((r) => r.teams ?? []))].sort();
const unavailable = () => no('FORBIDDEN', 'Not available on this page. It has no Jira or Confluence connection.');

export function wrap(mode, call) {
  const bridge = { mode };
  for (const name of HANDLERS) {
    bridge[name] = async (input = {}) => {
      try {
        const response = await call(name, input);
        return typeof response?.ok === 'boolean' ? response : no('INTERNAL', 'No answer was received. Try again.');
      } catch (error) {
        console.warn('Rehearsal request failed:', name, error);
        return no('INTERNAL', 'The request did not get through. Check your connection and try again.');
      }
    };
  }
  return bridge;
}

/* The hosted page: the same engine, sample data only, nothing leaves the browser. */
export function createDemoBridge() {
  const overrides = {};

  const rehearse = (input) => {
    const pack = getPolicyPack(input.packId ?? DEFAULT_PACK_ID);
    const disabled = new Set(input.disabledEdges ?? []);
    const emptyTeams = Boolean(input.simulateEmptyGraph) || disabled.has('teams');
    const disableGoals = disabled.has('goals');
    const disableSpace = disabled.has('space');
    let requests = pack.requests.map((r) => {
      const manual = overrides[r.requester.accountId];
      if (manual) return { ...r, teams: manual, teamProvenance: 'MANUAL_OVERRIDE' };
      return emptyTeams ? { ...r, teams: null, teamProvenance: 'UNKNOWN' } : r;
    });
    requests = applyPackGoalLinks(requests, pack.id, { enabled: !disableGoals });
    const spaceTeams = disableSpace ? [] : pack.spaceTeams.teams;
    const packTeams = [...new Set(pack.requests.flatMap((r) => r.teams ?? []))];
    const knownTeams = [...new Set([...TEAMS, ...packTeams, ...Object.values(overrides).flat(), ...(input.knownTeams ?? [])])].sort();
    let ast = compilePolicy(input.text, { knownTeams });
    for (const id of input.disabledClauseIds ?? []) {
      if (ast.clauses.some((c) => c.id === id)) ast = toggleClause(ast, id, false);
    }
    const result = replay({ draft: ast, requests, announcementTeam: input.announcementTeam ?? null, peopleTeams: overrides, spaceTeams });
    const graphImpact = computeGraphImpact({ draft: ast, requests, announcementTeam: input.announcementTeam ?? null, peopleTeams: overrides, spaceTeams });
    return {
      mode: 'ledger', source: 'DEMO_LEDGER', label: pack.label, packId: pack.id, fetched: requests.length, skipped: 0, truncated: false,
      requests, result, traces: result.traces, summary: result.summary, audienceGap: result.audienceGap,
      graphImpact,
      graphEdges: {
        goalUpdates: {
          status: disableGoals ? 'empty' : 'sample', usedByPolicy: usesGoalHealth(ast), answersDecided: graphImpact.health?.answersDecided ?? 0,
        },
        teams: { status: emptyTeams ? 'empty' : 'sample', disabled: emptyTeams, answersDecided: graphImpact.teams.answersDecided },
        goals: { status: disableGoals ? 'empty' : 'sample', sample: true, disabled: disableGoals, answersDecided: graphImpact.goals.answersDecided },
        space: { status: disableSpace ? 'empty' : 'sample', sample: true, disabled: disableSpace, linkedTeams: spaceTeams, missedTeams: graphImpact.space.missedTeams },
      },
      teamLookup: 'not_used', graph: { status: 'not_used', errors: [] }, warnings: [], overrides: [], knownTeams, ast,
    };
  };

  const handlers = {
    getWorkspaceContext: () => ok({
      accountId: 'demo-viewer', displayName: null, product: null, canEditTeams: true, storageAvailable: false,
      samplePolicies: SAMPLE_POLICIES, ledgerLabel: LEDGER_LABEL, rehearsals: [],
    }),
    compilePolicy: ({ text, knownTeams = TEAMS }) => ok({ ast: compilePolicy(text, { knownTeams }) }),
    // Wording that cannot be replayed returns the reasons and no result counts at all.
    runRehearsal: (input) => {
      const run = rehearse(input);
      const { canReplay, complete, message, notUnderstood } = policyStatus(run.ast);
      if (!canReplay) {
        const { result, traces, summary, audienceGap, graphImpact, graphEdges, ...rest } = run;
        return ok({ status: 'NEEDS_WORDING', message, notUnderstood, ...rest });
      }
      return ok(complete ? { status: 'COMPLETE', ...run } : { status: 'PARTIAL', message, notUnderstood, ...run });
    },
    suggestFixes: (input) => {
      const run = rehearse(input);
      return ok(suggestFixes({ ast: run.ast, requests: run.requests, goal: input.goal || 'fewer_finance', announcementTeam: input.announcementTeam ?? null, knownTeams: run.knownTeams, limit: input.limit || 3 }));
    },
    getIssueCheck: () => ok({ hasActiveRule: false, issueKey: null }),
    getWorkflowGate: () => ok({
      validatorName: 'Rehearsal spending policy gate', failClosed: true, canManage: false, hasActiveRule: false, activeRule: null, roles: [], demo: true,
    }),
    getGraphConnector: () => ok({ demo: true, connected: false }),
    saveApprovers: unavailable,
    getApprovalState: unavailable,
    approveRequest: unavailable,
    withdrawApproval: unavailable,
    retryGraphObjects: unavailable,
    readSentences: unavailable,
    getWeeklyDrift: (input) => {
      const pack = getPolicyPack(input.packId ?? DEFAULT_PACK_ID);
      const run = rehearse({
        packId: pack.id,
        text: input.text || pack.policies[0].text,
        announcementTeam: input.announcementTeam ?? pack.policies[0].announcementTeam,
      });
      if (!policyStatus(run.ast).canReplay) return ok({ hasActiveRule: false });
      const recent = run.requests.slice(-7);
      const traceById = new Map(run.result.traces.map((t) => [t.requestId, t]));
      const records = recent.map((req) => {
        const tr = traceById.get(req.id);
        const differs = tr && tr.rehearsedOutcome !== 'UNDECIDED' && req.previousOutcome && tr.rehearsedOutcome !== req.previousOutcome;
        return {
          issueKey: req.key || req.id,
          summary: req.summary,
          amount: req.amount,
          currency: req.currency,
          verdict: tr?.rehearsedOutcome ?? 'UNDECIDED',
          humanOutcome: req.previousOutcome,
          comparison: differs ? 'DIFFERS' : 'MATCHES',
        };
      });
      const drifted = records.filter((r) => r.comparison === 'DIFFERS');
      const dollarsAtRisk = Math.round(drifted.reduce((s, r) => s + (r.currency === 'USD' ? Number(r.amount) || 0 : 0), 0) * 100) / 100;
      return ok({
        hasActiveRule: true,
        demoLabel: 'Weekly drift monitor',
        department: pack.department,
        windowDays: 7,
        total: records.length,
        differs: drifted.length,
        matches: records.filter((r) => r.comparison === 'MATCHES').length,
        dollarsAtRisk,
        waitingForGraph: 0,
        issueKeys: records.map((r) => r.issueKey),
        records,
      });
    },
    getWeeklyDigest: (input) => {
      const pack = getPolicyPack(input.packId ?? DEFAULT_PACK_ID);
      const run = rehearse({ packId: pack.id, text: input.text || pack.policies[0].text });
      return ok({ ...weeklyDigestFrom(run), sample: true });
    },
    getNewlyUnlinkedGoals: () => ok({ checked: false, unlinked: [] }),
    listProjects: () => ok({ projects: [] }),
    seedSampleJiraRequests: unavailable,
    saveTeamOverride: ({ accountId, teams }) => {
      if (teams.length) overrides[accountId] = [...teams];
      else delete overrides[accountId];
      return ok({ override: { accountId, teams, by: 'demo-viewer', at: new Date().toISOString() } });
    },
    listSpaces: () => ok({ spaces: [] }),
    // Builds the real receipt. No page is created, so no page is returned.
    publishToConfluence: (input) => {
      const run = rehearse(input);
      if (run.ast.clauses.some((c) => c.enabled && c.kind === 'unparsed')) {
        return no('PUBLISH_REFUSED', 'A sentence in the policy was not understood. Reword or disable it first.');
      }
      const given = input.undecidedDecisions ?? {};
      const open = run.traces.filter((t) => t.rehearsedOutcome === 'UNDECIDED');
      const missing = open.filter((t) => !given[t.requestId]).length;
      if (missing) return no('PUBLISH_REFUSED', `${missing} undecided request(s) still need an owner decision.`);
      const decisions = Object.fromEntries(open.map((t) => [t.requestId, given[t.requestId]]));
      const receipt = createReceipt({
        ast: run.ast, requests: run.requests, result: run.result, timestamp: new Date().toISOString(), mode: run.mode,
      });
      const ownerDecisionsHash = sha256(canonicalJson(decisions));
      return ok({
        simulated: true, page: null, receipt, ownerDecisions: decisions, receiptSaved: false,
        publication: {
          ownerDecisionsHash,
          publicationDigest: sha256(canonicalJson({ receiptHash: receipt.receiptHash, ownerDecisionsHash })),
        },
      });
    },
    getReceiptHistory: () => ok({ receipts: [] }),
    getDigestDelivery: () => ok({ enabled: false, canManage: false, demo: true }),
    enableDigestDelivery: unavailable,
    disableDigestDelivery: unavailable,
    sendDigestNow: unavailable,
  };

  return wrap('demo', (name, input) => handlers[name](input));
}

export function createBridge() {
  // Set at build time, so the hosted bundle never contains or waits for the Forge bridge.
  if (typeof __FORGE__ !== 'undefined' && __FORGE__) {
    return wrap('forge', async (name, input) => {
      const { invoke } = await import('@forge/bridge');
      return invoke(name, JSON.parse(JSON.stringify(input)));
    });
  }
  const demo = createDemoBridge();
  // Local preview only: ?shell=forge on this machine shows the Jira app shell with sample data.
  const host = globalThis.location?.hostname;
  const params = new URLSearchParams(globalThis.location?.search ?? '');
  if ((host === 'localhost' || host === '127.0.0.1') && params.get('shell') === 'forge') {
    // &jira=empty stands for a site with no purchase requests.
    return params.get('jira') === 'empty' ? emptySite({ ...demo, mode: 'forge' }) : { ...demo, mode: 'forge' };
  }
  return demo;
}

/* The mock bridge as a fresh site sees it: the Jira search finds nothing; the sample data still loads. */
export function emptySite(bridge) {
  return {
    ...bridge,
    runRehearsal: (input) => (input.mode === 'jira' ? Promise.resolve(ok({
      mode: 'jira', source: 'JIRA_LIVE', label: 'Live Jira: 0 purchase requests', fetched: 0, skipped: 0, truncated: false,
      requests: [], warnings: [], overrides: [], knownTeams: [], teamLookup: 'not_used', graph: { status: 'not_used', errors: [] },
    })) : bridge.runRehearsal(input)),
  };
}
