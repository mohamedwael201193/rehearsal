/* global __FORGE__ */
import { compilePolicy, toggleClause } from '../../src/engine/policy-compiler.js';
import { replay } from '../../src/engine/replay-engine.js';
import { createReceipt, canonicalJson, sha256 } from '../../src/engine/receipt.js';
import { Q4_FINANCE_LEDGER, SAMPLE_POLICIES, LEDGER_LABEL } from '../../src/data/q4-finance-ledger.js';

export const HANDLERS = ['getWorkspaceContext', 'compilePolicy', 'runRehearsal', 'listProjects',
  'seedSampleJiraRequests', 'saveTeamOverride', 'listSpaces', 'publishToConfluence', 'getReceiptHistory'];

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
    const requests = Q4_FINANCE_LEDGER.map((r) => {
      const manual = overrides[r.requester.accountId];
      if (manual) return { ...r, teams: manual, teamProvenance: 'MANUAL_OVERRIDE' };
      return input.simulateEmptyGraph ? { ...r, teams: null, teamProvenance: 'UNKNOWN' } : r;
    });
    const knownTeams = [...new Set([...TEAMS, ...Object.values(overrides).flat(), ...(input.knownTeams ?? [])])].sort();
    let ast = compilePolicy(input.text, { knownTeams });
    for (const id of input.disabledClauseIds ?? []) {
      if (ast.clauses.some((c) => c.id === id)) ast = toggleClause(ast, id, false);
    }
    const result = replay({ draft: ast, requests, announcementTeam: input.announcementTeam ?? null, peopleTeams: overrides });
    return {
      mode: 'ledger', source: 'DEMO_LEDGER', label: LEDGER_LABEL, fetched: requests.length, skipped: 0, truncated: false,
      requests, result, traces: result.traces, summary: result.summary, audienceGap: result.audienceGap,
      teamLookup: 'not_used', graph: { status: 'not_used', errors: [] }, warnings: [], overrides: [], knownTeams, ast,
    };
  };

  const handlers = {
    getWorkspaceContext: () => ok({
      accountId: 'demo-viewer', displayName: null, product: null, canEditTeams: true, storageAvailable: false,
      samplePolicies: SAMPLE_POLICIES, ledgerLabel: LEDGER_LABEL, rehearsals: [],
    }),
    compilePolicy: ({ text, knownTeams = TEAMS }) => ok({ ast: compilePolicy(text, { knownTeams }) }),
    runRehearsal: (input) => ok(rehearse(input)),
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
  if ((host === 'localhost' || host === '127.0.0.1') && new URLSearchParams(globalThis.location.search).get('shell') === 'forge') {
    return { ...demo, mode: 'forge' };
  }
  return demo;
}
