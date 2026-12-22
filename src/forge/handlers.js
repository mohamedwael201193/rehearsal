// Resolver logic. The viewer comes from the resolver context only; results are computed here, never taken from the browser.
import { compilePolicy as defaultCompile, toggleClause, renderPolicyText } from '../engine/policy-compiler.js';
import { replay as defaultReplay } from '../engine/replay-engine.js';
import { createReceipt as defaultReceipt, canonicalJson, sha256 } from '../engine/receipt.js';
import { SAMPLE_POLICIES, LEDGER_LABEL, Q4_FINANCE_LEDGER } from '../data/q4-finance-ledger.js';
import { ledgerResult, ISSUE_KEY, PROJECT_KEY } from './jira-adapter.js';
import { renderReceiptStorage } from './confluence-adapter.js';
import { text } from './storage.js';
import { needsConsent, RESERVED_KEYS } from './http.js';

const OWNER_VERDICTS = new Set(['AUTO_APPROVED', 'NEEDS_FINANCE', 'NEEDS_VP', 'REFUSED']);
const SAFE_CODES = new Set([
  'BAD_INPUT', 'UNAUTHENTICATED', 'PUBLISH_REFUSED', 'JIRA_SEARCH_FAILED', 'CONFLICT', 'CONFLUENCE_FAILED',
  'MARKER_CONFLICT', 'STORAGE_UNAVAILABLE', 'TOO_LARGE', 'FORBIDDEN', 'CONFIRM_REQUIRED', 'SAMPLE_FAILED'
]);

const fail = (code, message) => Object.assign(new Error(message), { code });
// Forge stops a resolver after 25 seconds; this leaves room to replay and write the page.
const LOOKUP_DEADLINE_MS = 18000;
const strings = (list, max = 100) =>
  (Array.isArray(list) ? list.slice(0, max).filter((s) => typeof s === 'string' && s.length <= 100) : []);

export function createHandlers(deps) {
  const {
    twg, jira, confluence, storage, probe, now = Date.now,
    compilePolicy = defaultCompile, replay = defaultReplay, createReceipt = defaultReceipt
  } = deps;

  const handle = (fn) => async ({ payload, context } = {}) => {
    try {
      const viewerId = context?.accountId;
      if (!viewerId) throw fail('UNAUTHENTICATED', 'Sign in to use Rehearsal.');
      return { ok: true, data: await fn(payload || {}, viewerId, context) };
    } catch (err) {
      // Forge needs this error to reach it so it can ask the user for consent.
      if (needsConsent(err)) throw err;
      if (SAFE_CODES.has(err?.code)) return { ok: false, error: { code: err.code, message: err.message } };
      if (err instanceof TypeError) return { ok: false, error: { code: 'BAD_INPUT', message: 'The input could not be processed.' } };
      return { ok: false, error: { code: 'INTERNAL', message: 'Something went wrong. Try again.' } };
    }
  };

  async function readOverrides(ids, warnings) {
    try {
      return await storage.getOverrides(ids);
    } catch (err) {
      warnings.push({
        code: err?.code === 'STORAGE_UNAVAILABLE' ? 'STORAGE_UNAVAILABLE' : 'OVERRIDES_UNREADABLE',
        message: 'Saved team overrides could not be read, so none were applied.'
      });
      return {};
    }
  }

  async function rehearse(payload, viewerId) {
    const started = now();
    const policyText = text(payload.text, 'text', 20000);
    const mode = payload.mode ?? 'jira';
    if (mode !== 'jira' && mode !== 'ledger') throw fail('BAD_INPUT', 'mode must be "jira" or "ledger".');
    const jql = text(payload.jql, 'jql', 2000, { optional: true });
    const announcementTeam = text(payload.announcementTeam, 'announcementTeam', 100, { optional: true }) || null;
    const simulateEmpty = payload.simulateEmptyGraph === true;

    let issueKeys;
    if (payload.issueKeys != null) {
      const list = payload.issueKeys;
      if (mode !== 'jira' || !Array.isArray(list) || !list.length || list.length > 50
        || !list.every((k) => typeof k === 'string' && ISSUE_KEY.test(k))) {
        throw fail('BAD_INPUT', 'issueKeys must be 1 to 50 issue keys, in "jira" mode.');
      }
      issueKeys = [...new Set(list)];
    }

    // A failed search throws here; it is never replaced with sample data.
    const fetched = mode === 'ledger' ? ledgerResult() : await jira.fetchRequests({ jql: jql || undefined, issueKeys });
    const ledger = fetched.source === 'DEMO_LEDGER';
    const warnings = [];
    const ids = [...new Set(fetched.requests.flatMap((r) => [r.requester?.accountId, r.approver?.accountId]).filter(Boolean))];
    const overrides = await readOverrides(ids, warnings);

    let graph = { status: 'not_used', errors: [] };
    let byAccount = {};
    if (ledger) {
      // Invented people: the graph is never asked about them.
      for (const r of fetched.requests) {
        byAccount[r.requester.accountId] = simulateEmpty || !r.teams?.length
          ? { teams: null, provenance: 'UNKNOWN' }
          : { teams: r.teams, provenance: 'DEMO_LEDGER' };
      }
      for (const id of ids) {
        if (overrides[id]?.teams?.length) byAccount[id] = { teams: overrides[id].teams, provenance: 'MANUAL_OVERRIDE' };
      }
    } else {
      const resolved = await twg.resolveTeams(ids, {
        viewerId, overrides, simulateEmpty, timeLimitMs: Math.max(0, LOOKUP_DEADLINE_MS - (now() - started))
      });
      byAccount = resolved.byAccount;
      graph = { status: resolved.status, errors: resolved.errors };
    }

    const requests = fetched.requests.map((r) => {
      const found = byAccount[r.requester?.accountId];
      return { ...r, teams: found?.teams ?? null, teamProvenance: found?.teams ? found.provenance : 'UNKNOWN' };
    });
    const peopleTeams = Object.fromEntries(Object.entries(byAccount).map(([id, v]) => [id, v.teams]));

    // Team names the compiler may recognise. The ledger's names stay known even when its memberships are blanked.
    const knownTeams = [...new Set([
      ...(ledger ? Q4_FINANCE_LEDGER.flatMap((r) => r.teams || []) : []),
      ...Object.values(byAccount).flatMap((v) => v.teams || []),
      ...strings(payload.knownTeams, 50)
    ])].sort();
    let ast = compilePolicy(policyText, { knownTeams });
    for (const id of strings(payload.disabledClauseIds)) {
      if (ast.clauses.some((c) => c.id === id)) ast = toggleClause(ast, id, false);
    }
    const result = replay({ draft: ast, requests, announcementTeam, peopleTeams });

    if (ledger && simulateEmpty) graph = { status: 'empty', errors: [] };
    if (['empty', 'partial', 'unavailable'].includes(graph.status)) {
      const hint = graph.errors.find((e) => /HTTP (401|403|429)/.test(e.message))?.message;
      warnings.push({
        code: 'TEAMS_INCOMPLETE',
        message: `Team membership is unknown for some or all people. This is missing data, not a team decision.${hint ? ` ${hint}` : ''}`
      });
    }
    // With unknown teams no change can be seen for those requests, so an empty gap is not "nobody is missing".
    const gap = result.audienceGap;
    if (gap?.status === 'COMPLETE' && result.traces.some((t) => t.missingFacts?.includes('team_membership'))) {
      gap.status = gap.covered.length ? 'PARTIAL' : 'UNKNOWN';
    }
    // Who set each override that applies to the people in this view.
    const appliedOverrides = ids.filter((id) => Object.hasOwn(overrides, id))
      .map((id) => ({ accountId: id, by: overrides[id].by, at: overrides[id].at }));

    return {
      mode: ledger ? 'ledger' : 'jira', source: fetched.source, label: fetched.label,
      fetched: fetched.fetched, skipped: fetched.skipped, truncated: fetched.truncated,
      graph, warnings, overrides: appliedOverrides, knownTeams, ast, requests, result
    };
  }

  function ownerDecisions(raw, result) {
    const given = raw && typeof raw === 'object' ? raw : {};
    if (Object.keys(given).some((k) => RESERVED_KEYS.has(k))) throw fail('BAD_INPUT', 'undecidedDecisions has a reserved key.');
    const decisions = {};
    let missing = 0;
    for (const trace of result.traces) {
      if (trace.rehearsedOutcome !== 'UNDECIDED') continue;
      const verdict = Object.hasOwn(given, trace.requestId) ? given[trace.requestId] : null;
      if (OWNER_VERDICTS.has(verdict)) decisions[trace.requestId] = verdict;
      else missing++;
    }
    if (missing) throw fail('PUBLISH_REFUSED', `${missing} undecided request(s) still need an owner decision.`);
    return decisions;
  }

  return {
    getWorkspaceContext: handle(async (payload, viewerId, context) => {
      let rehearsals = [];
      let storageAvailable = true;
      try {
        rehearsals = await storage.listRehearsals(viewerId);
      } catch {
        storageAvailable = false;
      }
      const type = String(context?.extension?.type ?? '');
      return {
        accountId: viewerId,
        displayName: await jira.currentUserName(),
        product: ['jira', 'confluence'].find((p) => type.startsWith(`${p}:`)) ?? null,
        canEditTeams: await jira.canEditTeams(payload.projectKey),
        samplePolicies: SAMPLE_POLICIES, ledgerLabel: LEDGER_LABEL, storageAvailable, rehearsals
      };
    }),

    compilePolicy: handle(async (payload) => ({
      ast: compilePolicy(text(payload.text, 'text', 20000), { knownTeams: strings(payload.knownTeams, 50) })
    })),

    runRehearsal: handle(async (payload, viewerId) => {
      const run = await rehearse(payload, viewerId);
      if (payload.saveAs) {
        try {
          await storage.saveRehearsal({ title: payload.saveAs, policyText: run.ast.source, by: viewerId });
        } catch (err) {
          if (err?.code === 'BAD_INPUT') throw err;
          run.warnings.push({ code: 'NOT_SAVED', message: 'The rehearsal ran but could not be saved.' });
        }
      }
      const { traces, summary, audienceGap } = run.result;
      return { ...run, traces, summary, audienceGap, teamLookup: run.graph.status };
    }),

    listProjects: handle(async () => ({ projects: await jira.listProjects() })),
    listSpaces: handle(async () => ({ spaces: await confluence.listSpaces() })),

    seedSampleJiraRequests: handle(async (payload, viewerId) => {
      const projectId = /^\d{1,20}$/.test(String(payload.projectId ?? '')) ? String(payload.projectId) : null;
      const projectKey = typeof payload.projectKey === 'string' && PROJECT_KEY.test(payload.projectKey) ? payload.projectKey : null;
      if (!projectId && !projectKey) throw fail('BAD_INPUT', 'Choose a project: give a valid projectId or projectKey.');
      if (payload.confirm !== true) throw fail('CONFIRM_REQUIRED', 'Creating sample issues needs confirm: true. Nothing was created.');
      const out = await jira.seedSamples({
        projectId, projectKey, viewerId,
        knownKeys: async (key) => {
          try { return await storage.getSampleKeys(key); } catch { return []; }
        }
      });
      if (out.status !== 'EXISTING') {
        // Without this record a repeat call still finds the samples once Jira has indexed them.
        try { await storage.saveSampleKeys(out.projectKey, out.keys); } catch { /* the issues exist either way */ }
      }
      return out;
    }),

    // Admins only, because an override applies to everyone. Each change is stored with who made it and when.
    saveTeamOverride: handle(async (payload, viewerId) => {
      if (!(await jira.canEditTeams(payload.projectKey))) {
        throw fail('FORBIDDEN', 'Only a Jira administrator, or an administrator of the given project, can change teams.');
      }
      return { override: await storage.saveOverride({ accountId: payload.accountId, teams: payload.teams, by: viewerId }) };
    }),

    publishToConfluence: handle(async (payload, viewerId) => {
      const title = text(payload.title, 'title', 200, { optional: true });
      if (!payload.pageId && !payload.spaceId) throw fail('BAD_INPUT', 'Choose a space or an existing page.');
      const run = await rehearse(payload, viewerId);
      const { ast, requests, result } = run;
      if (run.warnings.some((w) => w.code === 'OVERRIDES_UNREADABLE')) {
        throw fail('PUBLISH_REFUSED', 'Saved team overrides could not be read. Try again.');
      }
      if (ast.clauses.some((c) => c.enabled !== false && c.kind === 'unparsed')) {
        throw fail('PUBLISH_REFUSED', 'A sentence in the policy was not understood. Reword or disable it first.');
      }
      if (ast.diagnostics.some((d) => d.code === 'INVALID_RANGE')) {
        throw fail('PUBLISH_REFUSED', 'A clause has an impossible amount range.');
      }
      const decisions = ownerDecisions(payload.undecidedDecisions, result);
      const timestamp = new Date(now()).toISOString();
      const receipt = createReceipt({ ast, requests, result, timestamp, mode: run.mode });
      const ownerDecisionsHash = sha256(canonicalJson(decisions));
      const publication = {
        ownerDecisionsHash,
        publicationDigest: sha256(canonicalJson({ receiptHash: receipt.receiptHash, ownerDecisionsHash }))
      };
      const section = renderReceiptStorage({
        publication, graph: run.graph.status === 'not_used' ? '' : run.graph.status,
        wording: renderPolicyText(ast), result, requests, decisions, receipt,
        source: run.truncated ? `${run.source} (truncated to the first ${run.fetched} issues)` : run.source,
        label: run.label, overrideCount: run.overrides.length
      });
      const page = await confluence.publish({
        pageId: payload.pageId, spaceId: payload.spaceId, parentId: payload.parentId,
        title: title || `Rehearsal receipt ${timestamp}`, section
      });
      let receiptSaved = true;
      try {
        await storage.saveReceipt({
          receiptHash: receipt.receiptHash, contentHash: receipt.contentHash, timestamp, mode: run.mode,
          source: run.source, by: viewerId, pageId: page.pageId, ...publication,
          flipped: result.summary.flipped, undecided: result.summary.undecided,
          ownerDecisions: Object.keys(decisions).length
        });
      } catch {
        receiptSaved = false;
      }
      return { page, receipt, publication, ownerDecisions: decisions, receiptSaved };
    }),

    getReceiptHistory: handle(async (payload) => ({ receipts: await storage.listReceipts(payload.limit) })),

    runProbe: handle(async (_payload, _viewerId, context) => probe(context))
  };
}
