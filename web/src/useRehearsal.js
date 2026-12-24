import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { compilePolicy, createHistory, toggleClause } from '../../src/engine/policy-compiler.js';
import {
  activeSpaceTeamsFor, applyGraphEdges, compileDraft, localGraphImpact, localReplay, publishInput, teamNames,
  namedFirstApprover, sampleOverlayActive, withoutGoalHealth,
} from './rehearsalModel.js';
import { policyStatus } from './workspace/previewModel.js';
import { projectOf, projectsOf } from '../../src/engine/project-filter.js';
import { createReceipt } from '../../src/engine/receipt.js';
import { POLICY_PACKS, getPolicyPack, DEFAULT_PACK_ID } from '../../src/data/policy-packs.js';

const NONE = [];
// Team names used when a load reports none (for example a Jira search with 0 matching issues).
const FALLBACK_TEAMS = [...new Set(getPolicyPack(DEFAULT_PACK_ID).requests.flatMap((q) => q.teams ?? []))].sort();

function sampleRun(packId = DEFAULT_PACK_ID) {
  const pack = getPolicyPack(packId);
  const packTeams = [...new Set(pack.requests.flatMap((q) => q.teams ?? []))].sort();
  return {
    mode: 'ledger', source: 'DEMO_LEDGER', packId: pack.id, label: pack.label, fetched: pack.requests.length,
    skipped: 0, truncated: false, requests: pack.requests, teamLookup: 'not_used',
    graph: { status: 'not_used', errors: [] }, warnings: [], overrides: [], knownTeams: packTeams, audienceGap: null,
  };
}
const emptyRun = () => ({ ...sampleRun(DEFAULT_PACK_ID), mode: 'jira', source: 'JIRA_LIVE', label: '', fetched: 0, requests: NONE });

export function useRehearsal(bridge) {
  const forge = bridge.mode === 'forge';
  const [context, setContext] = useState(null);
  const [packId, setPackId] = useState(DEFAULT_PACK_ID);
  const activePack = useMemo(() => getPolicyPack(packId), [packId]);
  const [data, setData] = useState(forge ? emptyRun : () => sampleRun(DEFAULT_PACK_ID));
  const [policyId, setPolicyId] = useState(() => getPolicyPack(DEFAULT_PACK_ID).policies[0].id);
  const [announcementTeam, setAnnouncementTeam] = useState(() => getPolicyPack(DEFAULT_PACK_ID).policies[0].announcementTeam);
  const [disabledEdges, setDisabledEdges] = useState({ teams: false, goals: false, space: false, health: false });
  const [useSampleGraph, setUseSampleGraph] = useState(false);
  const [weeklyDrift, setWeeklyDrift] = useState(null);
  const [weeklyDigest, setWeeklyDigest] = useState(null);
  const [unlinked, setUnlinked] = useState(null);
  const [workflowGate, setWorkflowGate] = useState(null);
  // Set when the first Jira load found 0 matching issues and the 48-request sample is shown instead.
  const [jiraFallback, setJiraFallback] = useState(null);
  // Live Atlassian Teams read from Teamwork Graph, kept when the sample quarter is shown instead of an empty Jira.
  const [liveTeams, setLiveTeams] = useState(null);
  const [overrides, setOverrides] = useState({});
  // Model readings a person accepted, by sentence. Each is checked again by the compiler.
  const [readings, setReadings] = useState({});
  const [ownerDecisions, setDecisions] = useState({});
  const [selectedId, select] = useState(null);
  const [status, setStatus] = useState(forge ? 'loading' : 'ready');
  const [error, setError] = useState(null);
  const [, setVersion] = useState(0);
  const [stamp, setStamp] = useState(0);
  const [chosenProject, setChosenProject] = useState('');
  const histories = useRef(new Map());
  const sequence = useRef(0);
  // The announcement space, kept for the session. A ref too, so a load started now already sends it.
  const [spaceId, setSpaceId] = useState('');
  const spaceRef = useRef('');
  const [spaces, setSpaces] = useState(null);
  const [spacesError, setSpacesError] = useState('');
  const spacesRef = useRef(null);
  const source = useRef({ mode: 'jira' });

  const simulateEmpty = Boolean(disabledEdges.teams);
  const setSimulateEmpty = useCallback((val) => {
    setDisabledEdges((prev) => ({ ...prev, teams: Boolean(typeof val === 'function' ? val(prev.teams) : val) }));
  }, []);
  const toggleEdge = useCallback((edge) => {
    setDisabledEdges((prev) => ({ ...prev, [edge]: !prev[edge] }));
  }, []);
  const restoreEdges = useCallback(() => setDisabledEdges({ teams: false, goals: false, space: false, health: false }), []);

  // The server list may predate a pack draft, so any missing one is added.
  const policies = packId === DEFAULT_PACK_ID && context?.samplePolicies?.length
    ? [...context.samplePolicies, ...activePack.policies.filter((p) => !context.samplePolicies.some((s) => s.id === p.id))] : activePack.policies;
  const knownTeams = useMemo(
    () => teamNames(data.knownTeams?.length ? data.knownTeams : FALLBACK_TEAMS, overrides),
    [data.knownTeams, overrides],
  );
  // Present only on live Jira runs whose team lookup finished.
  const siteTeams = useMemo(() => (data.siteTeams ? teamNames(data.siteTeams, overrides) : undefined), [data.siteTeams, overrides]);
  const compile = useCallback((text) => compilePolicy(text, { knownTeams, readings, ...(siteTeams ? { siteTeams } : {}) }), [knownTeams, siteTeams, readings]);

  if (!histories.current.has(policyId)) {
    const policy = policies.find((p) => p.id === policyId);
    histories.current.set(policyId, createHistory(compile(policy?.text ?? '')));
  }
  const history = histories.current.get(policyId);
  const stored = history.current;
  // Team names learned after a load can change how a sentence reads; enabled flags are kept.
  const ast = useMemo(() => compileDraft(stored, knownTeams, siteTeams, readings), [stored, knownTeams, siteTeams, readings]);
  const bump = () => setVersion((v) => v + 1);
  // Whether the draft can be replayed at all, and which sentences are left out.
  const policy = useMemo(() => policyStatus(ast), [ast]);

  const isLedger = data.mode === 'ledger' || data.source === 'DEMO_LEDGER';
  const sampleId = data.packId ?? DEFAULT_PACK_ID;
  // Live issues only: the projects that were read, and the one chosen. A project no longer in the list falls back to all.
  const projects = useMemo(() => (isLedger ? NONE : projectsOf(data.requests)), [isLedger, data.requests]);
  const projectFilter = projects.includes(chosenProject) ? chosenProject : '';
  const loaded = useMemo(
    () => (projectFilter ? data.requests.filter((q) => projectOf(q) === projectFilter) : data.requests),
    [data.requests, projectFilter],
  );
  const requests = useMemo(
    () => withoutGoalHealth(applyGraphEdges(loaded, { overrides, disabledEdges, useSampleGraph, isLedger, packId: sampleId }), disabledEdges.health),
    [loaded, overrides, disabledEdges, useSampleGraph, isLedger, sampleId],
  );
  // The same requests with all edge-removal switches off (for ablation counts).
  const baseRequests = useMemo(
    () => applyGraphEdges(loaded, { overrides, disabledEdges: { teams: false, goals: false, space: false }, useSampleGraph, isLedger, packId: sampleId }),
    [loaded, overrides, useSampleGraph, isLedger, sampleId],
  );
  // Sample space teams never carry over to live Jira data once the sample switch is off.
  const serverSample = data.graphEdges?.space?.sample && !isLedger && !useSampleGraph;
  const serverSpaceTeams = (!serverSample && data.graphEdges?.space?.linkedTeams) || NONE;
  const spaceTeams = useMemo(
    () => activeSpaceTeamsFor({ disabledEdges, serverSpaceTeams, useSampleGraph, isLedger, packId: sampleId }),
    [disabledEdges, serverSpaceTeams, useSampleGraph, isLedger, sampleId],
  );
  const baseSpaceTeams = useMemo(
    () => activeSpaceTeamsFor({ disabledEdges: { space: false }, serverSpaceTeams, useSampleGraph, isLedger, packId: sampleId }),
    [serverSpaceTeams, useSampleGraph, isLedger, sampleId],
  );

  const result = useMemo(
    () => localReplay({ ast, requests, announcementTeam, overrides, simulateEmpty, serverGap: data.audienceGap, spaceTeams }),
    [ast, requests, announcementTeam, overrides, simulateEmpty, data.audienceGap, spaceTeams],
  );

  const graphImpact = useMemo(
    () => localGraphImpact({ ast, baseRequests, announcementTeam, overrides, spaceTeams: baseSpaceTeams }),
    [ast, baseRequests, announcementTeam, overrides, baseSpaceTeams],
  );

  const run = useMemo(() => ({
    ...data, requests, result, ast, traces: result.traces, summary: result.summary, audienceGap: result.audienceGap, graphImpact,
  }), [data, requests, result, ast, graphImpact]);

  const overlayActive = sampleOverlayActive(requests, isLedger);

  // Built on first read, then fixed until the inputs change or a new print is stamped.
  const receiptBox = useMemo(() => {
    let value = null;
    return () => {
      if (value) return value;
      // A receipt for live issues is always computed without sample links or sample space teams.
      const live = overlayActive
        ? withoutGoalHealth(applyGraphEdges(loaded, { overrides, disabledEdges, useSampleGraph: false, isLedger, packId: sampleId }), disabledEdges.health)
        : requests;
      const replayed = overlayActive
        ? localReplay({ ast, requests: live, announcementTeam, overrides, simulateEmpty, serverGap: data.audienceGap, spaceTeams: [] })
        : result;
      value = createReceipt({ ast, requests: live, result: replayed, timestamp: new Date().toISOString(), mode: data.mode });
      return value;
    };
  }, [ast, requests, result, data.mode, stamp]);

  const fail = (problem) => {
    setError(problem ?? { code: 'INTERNAL', message: 'Something went wrong. Try again.' });
    setStatus('error');
  };

  const load = async (input, { keep = false, first = false } = {}) => {
    const ticket = ++sequence.current;
    setStatus('loading');
    setError(null);
    const response = await bridge.runRehearsal({
      // A draft that cannot be replayed must not stop the issues loading, so the sample draft fetches them.
      text: policy.canReplay ? ast.source : getPolicyPack(DEFAULT_PACK_ID).policies[0].text, announcementTeam, useSampleGraph,
      acceptedReadings: Object.keys(ast.readings ?? {}),
      ...(forge && spaceRef.current ? { spaceId: spaceRef.current } : {}), ...input,
    });
    if (ticket !== sequence.current) return response;
    if (!response.ok) {
      fail(response.error);
      // The teams on screen belong to the previous space, so they are dropped.
      if (keep) setData((d) => ({ ...d, graphEdges: { ...d.graphEdges, space: { status: 'unavailable', linkedTeams: [] } } }));
      return response;
    }
    // An empty first search is replaced by the sample at once; showing it would tear down a rule being typed.
    if (first && !response.data?.requests?.length) return response;
    source.current = input;
    if (response.data?.liveTeams?.teams?.length) setLiveTeams(response.data.liveTeams);
    if (input.mode !== 'ledger' || !input.fallback) setJiraFallback(null);
    setData({ ...response.data, requests: response.data?.requests ?? [] });
    // A change of space changes no answer, so the choices already made stay.
    if (!keep) {
      setOverrides({});
      setDecisions({});
      select(null);
    }
    setStatus('ready');
    return response;
  };

  const pickSpace = (id) => {
    spaceRef.current = id;
    setSpaceId(id);
  };

  // Listed once. A failure is noted beside the choice and never stops the rehearsal.
  const ensureSpaces = async () => {
    if (spacesRef.current) return { ok: true, data: { spaces: spacesRef.current } };
    const response = await bridge.listSpaces({});
    if (!response.ok) {
      setSpacesError(response.error.message);
      return response;
    }
    const found = response.data.spaces ?? [];
    spacesRef.current = found;
    setSpaces(found);
    setSpacesError('');
    // Personal space keys start with "~"; a team space is the likelier place to announce a rule.
    if (!spaceRef.current) pickSpace((found.find((s) => !String(s.key).startsWith('~')) ?? found[0])?.id ?? '');
    return response;
  };

  const chooseSpace = async (id) => {
    if (id === spaceRef.current) return;
    pickSpace(id);
    if (source.current.mode === 'jira') await load(source.current, { keep: true });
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
      // Skip full workspace load when mounted inside the compact Jira issueContext view.
      if (response.data?.extensionType === 'jira:issueContext') return;
      if (forge) {
        if (response.data?.spaceId) pickSpace(response.data.spaceId);
        await ensureSpaces();
        await loadInitial();
        const driftRes = await bridge.getWeeklyDrift?.({});
        if (live && driftRes?.ok) setWeeklyDrift(driftRes.data);
        bridge.getNewlyUnlinkedGoals?.({}).then((res) => { if (live && res?.ok) setUnlinked(res.data); });
        const digestRes = await bridge.getWeeklyDigest?.({});
        if (live && digestRes?.ok) setWeeklyDigest(digestRes.data);
        const gateRes = await bridge.getWorkflowGate?.({});
        if (live && gateRes?.ok) setWorkflowGate(gateRes.data);
      }
    })();
    return () => { live = false; };
  }, [bridge]);

  // Keep demo weekly drift in sync with the active pack and draft on the hosted page.
  useEffect(() => {
    if (forge) return;
    let live = true;
    bridge.getWeeklyDrift?.({ packId, text: ast.source, announcementTeam }).then((res) => {
      if (live && res?.ok) setWeeklyDrift(res.data);
    });
    bridge.getWeeklyDigest?.({ packId, text: ast.source }).then((res) => {
      if (live && res?.ok) setWeeklyDigest(res.data);
    });
    return () => { live = false; };
  }, [forge, bridge, packId, ast.source, announcementTeam]);

  const selectPack = (nextPackId) => {
    const nextPack = getPolicyPack(nextPackId);
    setPackId(nextPack.id);
    setData(sampleRun(nextPack.id));
    setJiraFallback(null);
    setDisabledEdges({ teams: false, goals: false, space: false, health: false });
    setPolicyId(nextPack.policies[0].id);
    setAnnouncementTeam(nextPack.policies[0].announcementTeam);
    setDecisions({});
    select(null);
    if (!histories.current.has(nextPack.policies[0].id)) {
      histories.current.set(nextPack.policies[0].id, createHistory(compile(nextPack.policies[0].text)));
    }
    bump();
  };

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

  // Text still waiting to be read when the editor leaves the screen is kept, without changing the chosen draft.
  const keepCustomText = (text) => {
    histories.current.set('custom', createHistory(compile(text)));
    bump();
  };

  // A suggested wording a person accepted: the new text, with switched-off sentences still off.
  const acceptWording = ({ text, off }) => {
    let next = compile(text);
    for (const clause of next.clauses) if (off.includes(clause.rawText)) next = toggleClause(next, clause.id, false);
    histories.current.set('custom', createHistory(next));
    setPolicyId('custom');
    bump();
  };

  const acceptReading = ({ key, proposal }) => setReadings((now) => ({ ...now, [key]: proposal }));
  const setAsideReadings = (list) => { if (list.length) setReadings((now) => ({ ...now, ...Object.fromEntries(list.map((x) => [x.key, x.proposal])) })); };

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
      setError(response.error ?? { code: 'INTERNAL', message: 'Something went wrong. Try again.' });
      setStatus('ready');
      return response;
    }
    setOverrides((current) => ({ ...current, [accountId]: list }));
    setStatus('ready');
    if (forge && !list.length) await load(source.current);
    return response;
  };

  const setOwnerDecision = (requestId, verdict) => setDecisions((current) => {
    const next = { ...current };
    if (verdict) next[requestId] = verdict;
    else delete next[requestId];
    return next;
  });

  const refreshGate = async () => {
    const response = await bridge.getWorkflowGate?.({});
    if (response?.ok) setWorkflowGate(response.data);
    return response;
  };

  const publish = async ({ spaceId, pageId, parentId, title, projectKey, graphAudience, allowSampleRehearsal } = {}) => {
    if (overlayActive) {
      const problem = { code: 'PUBLISH_REFUSED', message: 'Turn off the sample goal links before publishing. They are not from your site.' };
      setError(problem);
      return { ok: false, error: problem };
    }
    // The server replays with goal health, so a result without it is a what-if and is never published.
    if (disabledEdges.health) {
      const problem = { code: 'PUBLISH_REFUSED', message: 'Turn goal health back on before publishing. Switching it off is a what-if on this screen only.' };
      setError(problem);
      return { ok: false, error: problem };
    }
    setStatus('working');
    setError(null);
    const local = receiptBox();
    const response = await bridge.publishToConfluence(publishInput({
      ast, result, source: source.current, mode: data.mode, announcementTeam, simulateEmpty, disabledEdges,
      knownTeams, ownerDecisions, onlyProject: projectFilter || null, graphAudience, allowSampleRehearsal, target: { spaceId, pageId, parentId, title, projectKey },
    }));
    if (!response.ok) {
      setError(response.error ?? { code: 'INTERNAL', message: 'Something went wrong. Try again.' });
      setStatus('ready');
      return response;
    }
    setStatus('ready');
    const driftRes = await bridge.getWeeklyDrift?.({});
    if (driftRes?.ok) setWeeklyDrift(driftRes.data);
    refreshGate();
    const differs = response.data.receipt?.contentHash !== local.contentHash;
    return { ...response, data: { ...response.data, differs } };
  };

  // First load only: an empty Jira search shows the sample quarter with a banner instead of an empty box.
  const loadInitial = async () => {
    const response = await load({ mode: 'jira' }, { first: true });
    if (!response.ok || response.data?.requests?.length) return response;
    const jira = { jql: response.data?.jql ?? null, skipped: response.data?.skipped ?? 0 };
    const sample = await load({ mode: 'ledger', fallback: true });
    if (sample.ok) setJiraFallback(jira);
    return sample;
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
    mode: bridge.mode, context, bridge,
    // Live Jira data keeps the plain word; a sample pack may call its first review something else.
    firstReview: namedFirstApprover(ast) ?? (isLedger ? getPolicyPack(sampleId).firstReview : 'Finance'),
    overlayActive,
    packId, activePack, packs: POLICY_PACKS, selectPack,
    policies, policyId, selectPolicy,
    title: policies.find((p) => p.id === policyId)?.title ?? 'Your own policy',
    setCustomText, keepCustomText, acceptWording, acceptReading, setAsideReadings,
    ast, setAst,
    policy,
    undo: () => { history.undo(); bump(); },
    redo: () => { history.redo(); bump(); },
    reset,
    canUndo: history.canUndo, canRedo: history.canRedo,
    requests, baseRequests, result, run, knownTeams, sourceLabel: data.label,
    jiraFallback, liveTeams,
    simulateEmpty, setSimulateEmpty,
    disabledEdges, toggleEdge, restoreEdges,
    useSampleGraph, setUseSampleGraph,
    graphImpact, spaceTeams, weeklyDrift, weeklyDigest, unlinked, workflowGate, refreshGate, forge,
    announcementTeam, setAnnouncementTeam,
    assignTeam, ownerDecisions, setOwnerDecision,
    selectedId, select,
    get receipt() { return receiptBox(); },
    stampReceipt: () => setStamp((s) => s + 1),
    publish, status, error,
    loadFromJira, loadFromJql, useSample, seed,
    hasCustom: histories.current.has('custom'),
    projects, projectFilter,
    chooseProject: (key) => { setChosenProject(key); select(null); },
    listProjects: () => list('listProjects'),
    spaceId, spaces, spacesError, chooseSpace, ensureSpaces,
  };
}
