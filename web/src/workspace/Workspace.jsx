import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { patchClauseTeam, patchClauseThreshold } from '../../../src/engine/policy-compiler.js';
import { replay } from '../../../src/engine/replay-engine.js';
import Score from '../score/Score.jsx';
import PlaybackDeck from '../play/PlaybackDeck.jsx';
import PackBar from './PackBar.jsx';
import Preview from './Preview.jsx';
import { policyStatus } from './previewModel.js';
import GraphStrip from './GraphStrip.jsx';
import SmallestFixPanel from './SmallestFixPanel.jsx';
import Instruments from './Instruments.jsx';
import Inspector from './Inspector.jsx';
import ValuePopover from './ValuePopover.jsx';
import RequestList from './RequestList.jsx';
import AudienceGap from './AudienceGap.jsx';
import JiraTools from './JiraTools.jsx';
import { Empty, Loading } from './States.jsx';
import { SAMPLE_OVERLAY_WARNING } from '../../../src/forge/notices.js';
import { JiraEmpty, jiraEmpty } from './JiraNotice.jsx';
import './jira-notice.css';
import { clauseParts, currencyNote, hasDollars, largestChange, money, partialView, plural, teamNote } from './model.js';
import './workspace.css';

const LOWER = [['graph', 'Teamwork Graph'], ['audience', 'Who would miss it']];

/* Both panels stay mounted, so their switches keep their state. */
function LowerTabs({ r, result }) {
  const [tab, setTab] = useState('graph');
  const onKeyDown = (e) => {
    const at = LOWER.findIndex(([id]) => id === tab);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1 + LOWER.length, Home: 0, End: LOWER.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const [id] = LOWER[to % LOWER.length];
    setTab(id);
    e.currentTarget.querySelector(`#ws-tab-${id}`)?.focus();
  };
  return (
    <div className="ws-lower">
      <div className="ws-lower-tabs" role="tablist" aria-label="Graph and audience" onKeyDown={onKeyDown}>
        {LOWER.map(([id, label]) => (
          <button
            key={id} id={`ws-tab-${id}`} type="button" role="tab" aria-selected={tab === id} aria-controls={`ws-tabpanel-${id}`}
            tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div id="ws-tabpanel-graph" role="tabpanel" aria-labelledby="ws-tab-graph" hidden={tab !== 'graph'}>
        <GraphStrip r={r} />
      </div>
      <div id="ws-tabpanel-audience" className="ws-audience" role="tabpanel" aria-labelledby="ws-tab-audience" hidden={tab !== 'audience'}>
        <AudienceGap r={r} result={result} />
      </div>
    </div>
  );
}

const TEAMS = ['Engineering', 'Finance', 'HR', 'Marketing', 'Operations', 'Sales', 'Support'];

export default function Workspace({ r, playback, onPublish, onPrint, tools = true }) {
  const rootRef = useRef(null);
  const [openKey, setOpenKey] = useState(null);
  const [preview, setPreview] = useState(null);
  const [inspectId, setInspect] = useState(null);
  const [fixesOpen, setFixesOpen] = useState(false);
  const pending = useRef(null);
  const latest = useRef(r);
  latest.current = r;

  const ast = preview ?? r.ast;
  const result = useMemo(
    () => (preview ? replay({ draft: preview, requests: r.requests, announcementTeam: r.announcementTeam, spaceTeams: r.spaceTeams }) : r.result),
    [preview, r.requests, r.result, r.announcementTeam, r.spaceTeams],
  );
  const status = useMemo(() => policyStatus(ast), [ast]);
  const { answered } = playback;
  const view = useMemo(
    () => partialView({ ast, requests: r.requests, result, answered }),
    [ast, r.requests, result, answered],
  );
  const teams = useMemo(
    () => [...new Set([...TEAMS, ...(r.knownTeams ?? [])])].sort(),
    [r.knownTeams],
  );

  const [clauseId, tokenIndex] = openKey?.split(':') ?? [];
  const clause = ast.clauses.find((c) => c.id === clauseId);
  const token = clause?.tokens[Number(tokenIndex)];
  const editing = token && ['amount', 'percent', 'days', 'hours', 'cap', 'team'].includes(token.type) && clause.enabled;
  useEffect(() => { if (openKey && !editing) setOpenKey(null); }, [openKey, editing]);

  const onPreview = (value) => {
    const base = latest.current.ast;
    const from = base.clauses.find((c) => c.id === clauseId)?.tokens[Number(tokenIndex)];
    if (!from) return;
    try {
      const next = from.type === 'team'
        ? patchClauseTeam(base, clauseId, from.value, value)
        : patchClauseThreshold(base, clauseId, from.field, value, from.type);
      pending.current = next;
      setPreview(next);
    } catch {
      // The compiler refused this value, so the sentence stays as it is.
    }
  };
  const onCommit = () => {
    const next = pending.current;
    pending.current = null;
    if (next && next.source !== latest.current.ast.source) latest.current.setAst(next);
    setPreview(null);
  };

  const show = useCallback((id) => {
    const el = rootRef.current?.querySelector(`[data-clause="${id}"]`) ?? rootRef.current?.querySelector('.ws-custom textarea');
    el?.scrollIntoView({ block: 'center' });
    el?.focus({ preventScroll: true });
  }, []);

  // The note under the pointer or focus, else the chosen request, else the largest change so far.
  const traceFor = (id) => result.traces.find((t) => t.requestId === id);
  const focusId = inspectId ?? r.selectedId;
  const largest = focusId ? null : largestChange(r.requests, view.traces);
  const request = focusId ? r.requests.find((q) => q.id === focusId) : largest;
  const trace = request ? traceFor(request.id) : null;
  let heading = view.done ? 'Largest change' : 'Largest change so far';
  if (focusId) heading = focusId === r.selectedId && !inspectId ? 'Selected request' : 'This request';
  // The sentence marked in the rule follows the focus, else where the replay is.
  const replayingId = !view.done && answered ? playback.state?.request?.id : null;
  const marked = focusId ?? replayingId;
  const decidingId = marked && !view.pending.has(marked) ? traceFor(marked)?.matchedClauseId ?? null : null;

  const baseTraces = useMemo(
    () => (r.simulateEmpty ? replay({ draft: ast, requests: r.baseRequests }).traces : null),
    [r.simulateEmpty, r.baseRequests, ast],
  );
  const note = teamNote(result.traces, baseTraces ?? result.traces, r.simulateEmpty);
  const graph = r.mode === 'forge' && r.run?.mode === 'jira' && !r.simulateEmpty ? r.run.graph?.status : null;
  const empty = !r.requests.length;
  const loading = r.status === 'loading';
  const { summary } = view;
  const warnings = r.run?.warnings?.filter((w) => !(empty && w.code === 'TEAMS_INCOMPLETE')) ?? [];
  const pick = (id) => {
    r.select(id);
    requestAnimationFrame(() => requestAnimationFrame(() => rootRef.current?.querySelector(`[data-row="${id}"]`)?.scrollIntoView({ block: 'center' })));
  };
  const rehearseFix = () => {
    setFixesOpen(true);
    requestAnimationFrame(() => rootRef.current?.querySelector('[data-testid="smallest-fix"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  };

  return (
    <div ref={rootRef} className={`ws${openKey ? ' is-editing' : ''}`}>
      {r.mode === 'forge' && tools && <JiraTools r={r} />}
      {!empty && r.error && <p className="ws-banner is-error" role="alert">{r.error.message}</p>}
      {warnings.length === 1 && <p className="ws-banner">{warnings[0].message}</p>}
      {warnings.length > 1 && (
        <div className="ws-banner ws-warnings">
          <span>{warnings[0].message}</span>
          <details>
            <summary>{warnings.length - 1} more</summary>
            {warnings.slice(1).map((w) => <p key={w.code}>{w.message}</p>)}
          </details>
        </div>
      )}
      {!empty && loading && <p className="ws-banner" role="status">Loading requests. The figures below are from the last load.</p>}

      {empty ? (loading ? <Loading /> : jiraEmpty(r) && !r.error ? <JiraEmpty r={r} /> : <Empty r={r} />) : (
        <>
          {r.jiraFallback && (
            <div className="ws-banner ws-fallback" role="status" data-testid="jira-fallback">
              <span>0 matching purchase issues in Jira — showing 48 Q4 sample requests</span>
              <span className="ws-fallback-actions">
                {r.mode === 'forge' && (
                  <button type="button" className="ws-mini" onClick={() => window.dispatchEvent(new CustomEvent('rehearsal:seed'))}>Seed 12 Jira issues</button>
                )}
                <button type="button" className="ws-mini" onClick={() => r.loadFromJql(r.jiraFallback.jql ?? '')}>Retry Jira JQL</button>
              </span>
            </div>
          )}
          {r.overlayActive && (
            <p className="ws-sample-warning" role="alert">{SAMPLE_OVERLAY_WARNING} Publishing and receipts are off until you clear them.</p>
          )}
          <Preview
            r={r} ast={ast} result={result} status={status} decidingId={decidingId} openKey={openKey}
            onOpen={(key) => { onCommit(); setOpenKey(key); }} onPick={pick}
          />
          {/* Without a readable rule there are no result numbers anywhere. */}
          {status.canReplay && (<>
          <h3 className="ws-second">Then: weekly check, department packs and detail</h3>
          <div className="ws-toolbar">
            <PackBar r={r} />
          </div>
          <PlaybackDeck playback={playback} requests={r.requests} result={result} />
          <Instruments
            r={r} ast={ast} view={view} result={result} preview={Boolean(preview)} instant={Boolean(preview) || playback.playing}
            requests={r.requests} onShow={show} onSkip={() => playback.seek(playback.total)} onPublish={onPublish} onPrint={onPrint}
            onRehearseFix={rehearseFix}
          />

          <div className="ws-desk">
            <div className="ws-cell ws-rule">
              <h3 className="ws-title">Fixes and one request in full</h3>
              <SmallestFixPanel r={r} onPreviewAst={setPreview} open={fixesOpen} onOpenChange={setFixesOpen} />
              <label className="ws-graph">
                <span className="ws-switch">
                  <input type="checkbox" role="switch" checked={r.simulateEmpty} onChange={(e) => r.setSimulateEmpty(e.target.checked)} />
                  <i aria-hidden="true" />
                </span>
                Simulate empty Teamwork Graph
              </label>
              {graph === 'empty' && <p className="ws-small">The live Teamwork Graph query succeeded, but no Atlassian Teams are configured for these people on this site yet. Assign teams in Teams &amp; Graph; they are saved in Forge app storage.</p>}
              {graph === 'unavailable' && <p className="ws-small">The Teamwork Graph lookup failed, so teams are unknown.</p>}
              {graph === 'partial' && <p className="ws-small">Teamwork Graph returned teams for only some people.</p>}
              {note && <p className="ws-small" data-testid="team-note">{note}</p>}
              <Inspector
                heading={heading} first={r.firstReview} ast={ast} request={request} trace={trace} gap={result.audienceGap}
                pending={request ? view.pending.has(request.id) : false}
                ownerDecision={request ? r.ownerDecisions[request.id] : null}
              />
            </div>

            <div className="ws-cell ws-side">
              <div className="ws-head">
                <div className="ws-row-head">
                  <h3 className="ws-title">The score</h3>
                  <p className="ws-result" data-testid="headline">
                    {summary.flipped} of {plural(view.answered, 'answer')} {summary.flipped === 1 ? 'changes' : 'change'}{hasDollars(r.requests) && `, ${money(summary.flippedAmount)} affected`}
                  </p>
                </div>
                {currencyNote(summary) && <p className="ws-small">{currencyNote(summary)}</p>}
                {/* Announces settled results only, so dragging a slider or replaying stays quiet. */}
                <p className="ws-sr" aria-live="polite">
                  {summary.flipped} of {view.answered} answers change.{hasDollars(r.requests) && ` ${money(summary.flippedAmount)} affected.`}
                </p>
                <Score
                  firstReview={r.firstReview}
                  result={result} requests={r.requests} playhead={view.done ? undefined : answered}
                  selectedId={r.selectedId} onSelect={r.select} onInspect={setInspect}
                />
              </div>
              <div className="ws-requests">
                <h3 className="ws-title">Requests</h3>
                <RequestList r={r} result={result} view={view} teams={teams} />
              </div>
            </div>
          </div>

          <LowerTabs r={r} result={result} />
          </>)}
        </>
      )}

      {r.mode === 'demo' && (
        <p className="ws-small ws-rovo-line">Ask Rovo can rehearse a draft, check an issue against the published rule and show what Teamwork Graph contributes. These run inside Jira and Confluence, not on this page.</p>
      )}

      {editing && !empty && (
        <ValuePopover
          key={openKey} anchorKey={openKey} rootRef={rootRef} kind={token.type} value={token.value} teams={teams} currency={token.currency} per={token.per}
          sentence={clauseParts(clause).map((part) => (part.index === Number(tokenIndex)
            ? <strong key={part.at}>{part.text}</strong> : <span key={part.at}>{part.text}</span>))}
          onPreview={onPreview} onCommit={onCommit} onClose={() => setOpenKey(null)}
        />
      )}
    </div>
  );
}
