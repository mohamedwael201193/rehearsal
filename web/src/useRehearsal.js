import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { compilePolicy, createHistory } from '../../src/engine/policy-compiler.js';
import { applyTeams, compileDraft, localReplay, publishInput, teamNames } from './rehearsalModel.js';
import { createReceipt } from '../../src/engine/receipt.js';
import { Q4_FINANCE_LEDGER, SAMPLE_POLICIES, LEDGER_LABEL } from '../../src/data/q4-finance-ledger.js';

const LEDGER_TEAMS = [...new Set(Q4_FINANCE_LEDGER.flatMap((q) => q.teams ?? []))].sort();
const NONE = [];

function sampleRun() {
  return {
    mode: 'ledger', source: 'DEMO_LEDGER', label: LEDGER_LABEL, fetched: Q4_FINANCE_LEDGER.length,
    skipped: 0, truncated: false, requests: Q4_FINANCE_LEDGER, teamLookup: 'not_used',
    graph: { status: 'not_used', errors: [] }, warnings: [], overrides: [], knownTeams: LEDGER_TEAMS, audienceGap: null,
  };
}
const emptyRun = () => ({ ...sampleRun(), mode: 'jira', source: 'JIRA_LIVE', label: '', fetched: 0, requests: NONE });

export function useRehearsal(bridge) {
  const forge = bridge.mode === 'forge';
  const [context, setContext] = useState(null);
  const [data, setData] = useState(forge ? emptyRun : sampleRun);
  const [policyId, setPolicyId] = useState(SAMPLE_POLICIES[0].id);
  const [announcementTeam, setAnnouncementTeam] = useState(SAMPLE_POLICIES[0].announcementTeam);
  const [simulateEmpty, setSimulateEmpty] = useState(false);
  const [overrides, setOverrides] = useState({});
  const [ownerDecisions, setDecisions] = useState({});
  const [selectedId, select] = useState(null);
  const [status, setStatus] = useState(forge ? 'loading' : 'ready');
  const [error, setError] = useState(null);
  const [, setVersion] = useState(0);
  const [stamp, setStamp] = useState(0);
  const histories = useRef(new Map());
  const sequence = useRef(0);
  const source = useRef({ mode: 'jira' });

  const policies = context?.samplePolicies ?? SAMPLE_POLICIES;
  const knownTeams = useMemo(
    () => teamNames(data.knownTeams?.length ? data.knownTeams : LEDGER_TEAMS, overrides),
    [data.knownTeams, overrides],
  );
  const compile = useCallback((text) => compilePolicy(text, { knownTeams }), [knownTeams]);

  if (!histories.current.has(policyId)) {
    const policy = policies.find((p) => p.id === policyId);
    histories.current.set(policyId, createHistory(compile(policy?.text ?? '')));
  }
  const history = histories.current.get(policyId);
  const stored = history.current;
  // Team names learned after a load can change how a sentence reads; enabled flags are kept.
  const ast = useMemo(() => compileDraft(stored, knownTeams), [stored, knownTeams]);
  const bump = () => setVersion((v) => v + 1);

  const requests = useMemo(() => applyTeams(data.requests, overrides, simulateEmpty), [data.requests, overrides, simulateEmpty]);
  // The same requests with the empty-graph switch off.
  const baseRequests = useMemo(() => applyTeams(data.requests, overrides, false), [data.requests, overrides]);

  const result = useMemo(
    () => localReplay({ ast, requests, announcementTeam, overrides, simulateEmpty, serverGap: data.audienceGap }),
    [ast, requests, announcementTeam, overrides, simulateEmpty, data.audienceGap],
  );

  const run = useMemo(() => ({
    ...data, requests, result, ast, traces: result.traces, summary: result.summary, audienceGap: result.audienceGap,
  }), [data, requests, result, ast]);

  // Built on first read, then fixed until the inputs change or a new print is stamped.
  const receiptBox = useMemo(() => {
    let value = null;
    return () => {
      value ??= createReceipt({ ast, requests, result, timestamp: new Date().toISOString(), mode: data.mode });
      return value;
    };
  }, [ast, requests, result, data.mode, stamp]);

  const fail = (problem) => {
    setError(problem ?? { code: 'INTERNAL', message: 'Something went wrong. Try again.' });
    setStatus('error');
  };

  const load = async (input) => {
    const ticket = ++sequence.current;
    setStatus('loading');
    setError(null);
    const response = await bridge.runRehearsal({
      text: ast.source.trim() ? ast.source : SAMPLE_POLICIES[0].text, announcementTeam, ...input,
    });
    if (ticket !== sequence.current) return response;
    if (!response.ok) {
      fail(response.error);
      return response;
    }
    source.current = input;
    setData(response.data);
    setOverrides({});
    setDecisions({});
    select(null);
    setStatus('ready');
    return response;
  };

  useEffect(() => {
    let live = true;
    (async () => {
      const response = await bridge.getWorkspaceContext({});
      if (!live) return;
      if (!response.ok) {
        if (forge) fail(response.error);
        return;
      }
      setContext(response.data);
      if (forge) await load({ mode: 'jira' });
    })();
    return () => { live = false; };
  }, [bridge]);

  const selectPolicy = (id) => {
    if (id === 'custom') {
      if (!histories.current.has('custom')) histories.current.set('custom', createHistory(compile(ast.source)));
    } else {
      const policy = policies.find((p) => p.id === id);
      if (!policy) return;
      setAnnouncementTeam(policy.announcementTeam);
    }
    setPolicyId(id);
    setDecisions({});
  };

  const setCustomText = (text) => {
    histories.current.set('custom', createHistory(compile(text)));
    setPolicyId('custom');
    bump();
  };

  const setAst = (next) => {
    history.push(next);
    bump();
  };

  const reset = () => {
    const original = policies.find((p) => p.id === policyId);
    if (original) histories.current.set(policyId, createHistory(compile(original.text)));
    else while (history.canUndo) history.undo();
    bump();
  };

  const assignTeam = async (accountId, teams) => {
    const list = (Array.isArray(teams) ? teams : [teams]).filter(Boolean);
    setError(null);
    const response = await bridge.saveTeamOverride({ accountId, teams: list });
    if (!response.ok) {
      fail(response.error);
      return response;
    }
    setOverrides((current) => ({ ...current, [accountId]: list }));
    setStatus('ready');
    // Clearing a saved override needs the server's view again.
    if (forge && !list.length) await load(source.current);
    return response;
  };

  const setOwnerDecision = (requestId, verdict) => setDecisions((current) => {
    const next = { ...current };
    if (verdict) next[requestId] = verdict;
    else delete next[requestId];
    return next;
  });

  const publish = async ({ spaceId, pageId, parentId, title } = {}) => {
    setStatus('working');
    setError(null);
    const local = receiptBox();
    const response = await bridge.publishToConfluence(publishInput({
      ast, result, source: source.current, mode: data.mode, announcementTeam, simulateEmpty, knownTeams,
      ownerDecisions, target: { spaceId, pageId, parentId, title },
    }));
    if (!response.ok) {
      fail(response.error);
      return response;
    }
    setStatus('ready');
    // The server replays for itself; say so if it saw something other than this screen.
    const differs = response.data.receipt?.contentHash !== local.contentHash;
    return { ...response, data: { ...response.data, differs } };
  };

  const loadFromJql = (jql) => load(jql?.trim() ? { mode: 'jira', jql: jql.trim() } : { mode: 'jira' });

  const loadFromJira = (issueKeys) => load(issueKeys?.length ? { mode: 'jira', issueKeys: issueKeys.slice(0, 50) } : { mode: 'jira' });

  const useSample = () => {
    if (forge) return load({ mode: 'ledger' });
    setData(sampleRun());
    setStatus('ready');
    setError(null);
    return Promise.resolve({ ok: true, data: sampleRun() });
  };

  const seed = async (projectKey) => {
    setStatus('working');
    setError(null);
    const response = await bridge.seedSampleJiraRequests({ projectKey, confirm: true });
    if (!response.ok) fail(response.error);
    else if (response.data.keys?.length) await loadFromJira(response.data.keys);
    else setStatus('ready');
    return response;
  };

  const list = async (name) => {
    const response = await bridge[name]({});
    if (!response.ok) setError(response.error);
    return response;
  };

  return {
    mode: bridge.mode, context,
    policies, policyId, selectPolicy,
    title: policies.find((p) => p.id === policyId)?.title ?? 'Your own policy',
    setCustomText,
    ast, setAst,
    undo: () => { history.undo(); bump(); },
    redo: () => { history.redo(); bump(); },
    reset,
    canUndo: history.canUndo, canRedo: history.canRedo,
    requests, baseRequests, result, run, knownTeams, sourceLabel: data.label,
    simulateEmpty, setSimulateEmpty,
    announcementTeam, setAnnouncementTeam,
    assignTeam, ownerDecisions, setOwnerDecision,
    selectedId, select,
    get receipt() { return receiptBox(); },
    stampReceipt: () => setStamp((s) => s + 1),
    publish, status, error,
    loadFromJira, loadFromJql, useSample, seed,
    hasCustom: histories.current.has('custom'),
    listProjects: () => list('listProjects'),
    listSpaces: () => list('listSpaces'),
  };
}
