import { useEffect, useMemo, useRef, useState } from 'react';
import { patchClauseTeam, patchClauseThreshold } from '../../../src/engine/policy-compiler.js';
import { replay } from '../../../src/engine/replay-engine.js';
import Score from '../score/Score.jsx';
import PolicyEditor from './PolicyEditor.jsx';
import ValuePopover from './ValuePopover.jsx';
import RequestList from './RequestList.jsx';
import AudienceGap from './AudienceGap.jsx';
import JiraTools from './JiraTools.jsx';
import { clauseParts, money, plural, publishBlockers } from './model.js';
import './workspace.css';

const TEAMS = ['Engineering', 'Finance', 'HR', 'Marketing', 'Operations', 'Sales', 'Support'];

function Publish({ r, blocker, onGo, onPublish, onPrint }) {
  const [spaces, setSpaces] = useState(null);
  const [spaceId, setSpaceId] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const forge = r.mode === 'forge';

  const publish = async (event) => {
    const opener = event?.currentTarget;
    setBusy(true);
    setNote('');
    const response = await r.publish({ spaceId: forge ? spaceId : 'demo', title: r.title });
    setBusy(false);
    if (!response.ok) setNote(response.error.message);
    // The button was disabled while working; focus it again so the dialog can return there.
    else requestAnimationFrame(() => { opener?.focus(); onPublish?.(response.data); });
  };
  const start = async (event) => {
    if (!forge) return publish(event);
    setNote('');
    setBusy(true);
    const response = await r.listSpaces();
    setBusy(false);
    if (!response.ok) return setNote(response.error.message);
    setSpaces(response.data.spaces);
    setSpaceId(response.data.spaces[0]?.id ?? '');
  };
  const disabled = busy || Boolean(blocker) || r.status === 'loading';

  return (
    <div className="ws-publish">
      {spaces && spaces.length > 0 && (
        <label className="ws-field">
          Confluence space
          <select value={spaceId} onChange={(e) => setSpaceId(e.target.value)}>
            {spaces.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.key})</option>)}
          </select>
        </label>
      )}
      {spaces && !spaces.length && <p className="ws-small">There is no Confluence space you can publish to.</p>}
      <div className="ws-actions">
        <button type="button" className="ws-button is-primary" disabled={disabled || (spaces !== null && !spaceId)} onClick={spaces ? publish : start}>
          {busy ? 'Working' : 'Publish with proof'}
        </button>
        <button type="button" className="ws-button" onClick={onPrint}>Print receipt</button>
      </div>
      {blocker && (
        <p className="ws-small">
          {blocker.reason} <button type="button" className="ws-link" onClick={onGo}>Show the first one</button>
        </p>
      )}
      {!forge && <p className="ws-small">Publishing here is a simulation. Nothing is sent to Confluence.</p>}
      {note && <p className="ws-diag" role="alert">{note}</p>}
    </div>
  );
}

export default function Workspace({ r, onPublish, onPrint }) {
  const rootRef = useRef(null);
  const [openKey, setOpenKey] = useState(null);
  const [preview, setPreview] = useState(null);
  const pending = useRef(null);
  const latest = useRef(r);
  latest.current = r;

  const ast = preview ?? r.ast;
  const result = useMemo(
    () => (preview ? replay({ draft: preview, requests: r.requests, announcementTeam: r.announcementTeam }) : r.result),
    [preview, r.requests, r.result, r.announcementTeam],
  );
  const teams = useMemo(
    () => [...new Set([...TEAMS, ...(r.knownTeams ?? [])])].sort(),
    [r.knownTeams],
  );

  const [clauseId, tokenIndex] = openKey?.split(':') ?? [];
  const clause = ast.clauses.find((c) => c.id === clauseId);
  const token = clause?.tokens[Number(tokenIndex)];
  const editing = token && (token.type === 'amount' || token.type === 'team') && clause.enabled;
  useEffect(() => { if (openKey && !editing) setOpenKey(null); }, [openKey, editing]);

  const onPreview = (value) => {
    const base = latest.current.ast;
    const from = base.clauses.find((c) => c.id === clauseId)?.tokens[Number(tokenIndex)];
    if (!from) return;
    try {
      const next = from.type === 'amount'
        ? patchClauseThreshold(base, clauseId, from.field, value)
        : patchClauseTeam(base, clauseId, from.value, value);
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

  const trace = result.traces.find((t) => t.requestId === r.selectedId);
  const blocker = publishBlockers(ast, result, r.ownerDecisions);
  const go = () => {
    if (blocker.requestId) r.select(blocker.requestId);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const el = rootRef.current?.querySelector(blocker.requestId ? `[data-row="${blocker.requestId}"] button` : `[data-clause="${blocker.clauseId}"]`);
      el?.scrollIntoView({ block: 'center' });
      el?.focus({ preventScroll: true });
    }));
  };

  const { summary, finance } = result;
  const unknownTeams = result.traces.filter((t) => t.missingFacts.includes('team_membership')).length;
  const graph = r.mode === 'forge' && r.run?.mode === 'jira' && !r.simulateEmpty ? r.run.graph?.status : null;
  const empty = !r.requests.length;

  return (
    <div ref={rootRef} className={`ws${openKey ? ' is-editing' : ''}`}>
      {r.mode === 'forge' && <JiraTools r={r} />}
      {r.error && <p className="ws-diag" role="alert">{r.error.message}</p>}
      {r.run?.warnings?.map((w) => <p key={w.code} className="ws-small">{w.message}</p>)}

      <div className="ws-columns">
        <div className="ws-left">
          <PolicyEditor r={r} ast={ast} decidingId={trace?.matchedClauseId} openKey={openKey} onOpen={(key) => { onCommit(); setOpenKey(key); }} />
          <label className="ws-graph">
            <input type="checkbox" role="switch" checked={r.simulateEmpty} onChange={(e) => r.setSimulateEmpty(e.target.checked)} />
            Simulate empty Teamwork Graph
          </label>
          {graph === 'empty' && <p className="ws-small">Teamwork Graph returned no teams for these people.</p>}
          {graph === 'unavailable' && <p className="ws-small">The Teamwork Graph lookup failed, so teams are unknown.</p>}
          {graph === 'partial' && <p className="ws-small">Teamwork Graph returned teams for only some people.</p>}
          {(r.simulateEmpty || unknownTeams > 0) && (
            <p className="ws-small">
              {unknownTeams
                ? `${plural(unknownTeams, 'request')} can no longer be decided because the team is unknown.`
                : 'Teams are unknown. No answer in this draft depends on them.'}
            </p>
          )}
        </div>

        <div className="ws-right">
          {empty ? (
            <p>{r.status === 'loading' ? 'Loading requests.' : 'No requests are loaded. Choose a source to rehearse against.'}</p>
          ) : (
            <>
              <div className="ws-head">
                <p className="ws-result">
                  {summary.flipped} of {plural(summary.total, 'answer')} {summary.flipped === 1 ? 'changes' : 'change'}. {money(summary.flippedAmount)} affected.
                </p>
                {/* Announces settled results only, so dragging a slider stays quiet. */}
                <p className="ws-sr" aria-live="polite">
                  {r.result.summary.flipped} of {r.result.summary.total} answers change. {money(r.result.summary.flippedAmount)} affected.
                </p>
                <Score result={result} requests={r.requests} selectedId={r.selectedId} onSelect={r.select} />
              </div>
              <p className="ws-finance">
                Finance reviews {plural(finance.after, 'request')} {finance.after === finance.before ? 'as before' : `instead of ${finance.before}`}.
                {finance.undecided > 0 && ` ${finance.undecided} undecided ${finance.undecided === 1 ? 'is' : 'are'} not counted.`}
              </p>
              <Publish r={r} blocker={blocker} onGo={go} onPublish={onPublish} onPrint={onPrint} />
              <RequestList r={r} result={result} teams={teams} />
            </>
          )}
        </div>
      </div>

      {!empty && <AudienceGap r={r} />}

      {editing && (
        <ValuePopover
          key={openKey} anchorKey={openKey} rootRef={rootRef} kind={token.type} value={token.value} teams={teams}
          sentence={clauseParts(clause).map((part) => (part.index === Number(tokenIndex)
            ? <strong key={part.at}>{part.text}</strong> : <span key={part.at}>{part.text}</span>))}
          onPreview={onPreview} onCommit={onCommit} onClose={() => setOpenKey(null)}
        />
      )}
    </div>
  );
}
