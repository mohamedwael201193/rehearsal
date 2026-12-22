import { useEffect, useState } from 'react';
import { changeWords, FACT_WORDS, money, PROVENANCE_WORDS, shapeOf, VERDICT_WORDS } from './model.js';

function Shape({ kind }) {
  return (
    <svg className={`ws-shape is-${kind}`} viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
      {kind === 'loosened' && <circle cx="6" cy="6" r="5" />}
      {kind === 'tightened' && <path d="M6 0L12 6L6 12L0 6Z" />}
      {kind === 'refused' && <rect x="1" y="1" width="10" height="10" />}
      {kind === 'undecided' && <><circle cx="6" cy="6" r="5.25" /><text x="6" y="9">?</text></>}
      {kind === 'same' && <circle cx="6" cy="6" r="2.5" />}
    </svg>
  );
}

function Detail({ r, request, trace, teams }) {
  const id = request.requester?.accountId;
  const undecided = trace.rehearsedOutcome === 'UNDECIDED';
  const needsTeam = undecided && trace.missingFacts.includes('team_membership');
  const canAssign = r.mode === 'demo' || r.context?.canEditTeams;
  return (
    <div className="ws-detail">
      <p>
        {undecided
          ? `Missing: ${trace.missingFacts.map((f) => FACT_WORDS[f]).join(', ')}.`
          : trace.explanation.replace(/^Clause c(\d+) gives \w+:/, `Sentence $1 gives ${VERDICT_WORDS[trace.rehearsedOutcome]}:`)}
      </p>
      <p className="ws-small">
        {request.requester?.displayName ?? 'Unknown requester'}. Team: {request.teams?.join(', ') || 'unknown'}.
        {' '}Source: {PROVENANCE_WORDS[request.teams?.length ? request.teamProvenance : 'UNKNOWN']}.
      </p>
      {needsTeam && id && (canAssign ? (
        <label className="ws-field">
          Team for {request.requester.displayName}
          <select value="" onChange={(e) => { if (e.target.value) r.assignTeam(id, [e.target.value]); }}>
            <option value="">Team unknown</option>
            {teams.map((t) => <option key={t}>{t}</option>)}
          </select>
        </label>
      ) : <p className="ws-small">A Jira admin can set this person’s team.</p>)}
      {undecided && (
        <label className="ws-field">
          Your decision
          <select value={r.ownerDecisions[request.id] ?? ''} onChange={(e) => r.setOwnerDecision(request.id, e.target.value || null)}>
            <option value="">Not decided</option>
            {['AUTO_APPROVED', 'NEEDS_FINANCE', 'NEEDS_VP', 'REFUSED'].map((v) => <option key={v} value={v}>{VERDICT_WORDS[v]}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}

export default function RequestList({ r, result, teams }) {
  const [view, setView] = useState('changed');
  const byId = new Map(r.requests.map((q) => [q.id, q]));
  const lists = {
    changed: result.traces.filter((t) => t.flipped),
    undecided: result.traces.filter((t) => t.rehearsedOutcome === 'UNDECIDED'),
    all: result.traces,
  };

  // A request picked on the score may not be in the current view: show all of them then.
  useEffect(() => {
    if (r.selectedId && !lists[view].some((t) => t.requestId === r.selectedId)) setView('all');
  }, [r.selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="ws-list">
      <div className="ws-tabs" role="group" aria-label="Requests shown">
        {[['changed', 'Changed'], ['undecided', 'Undecided'], ['all', 'All']].map(([id, label]) => (
          <button type="button" key={id} aria-pressed={view === id} onClick={() => setView(id)}>
            {label} <span className="ws-num">{lists[id].length}</span>
          </button>
        ))}
      </div>
      {!lists[view].length && (
        <p className="ws-small">
          {view === 'changed' ? 'This draft changes no answers on these requests.'
            : view === 'undecided' ? 'Every request has an answer.' : 'There are no requests to show.'}
        </p>
      )}
      <ul>
        {lists[view].map((trace) => {
          const request = byId.get(trace.requestId);
          if (!request) return null;
          const open = r.selectedId === request.id;
          return (
            <li key={request.id} data-row={request.id} className={open ? 'is-open' : undefined}>
              <button type="button" className="ws-row" aria-expanded={open} onClick={() => r.select(open ? null : request.id)}>
                <span className="ws-key">{request.key}</span>
                <span className="ws-summary">{request.summary}</span>
                <span className="ws-amount">
                  {request.currency === 'USD' || request.amount === null ? money(request.amount) : `${request.amount} ${request.currency}`}
                </span>
                <span className="ws-team">{request.teams?.join(', ') || 'Team unknown'}</span>
                <span className="ws-change">
                  <Shape kind={shapeOf(trace)} />
                  {changeWords(trace)}
                  {trace.rehearsedOutcome === 'UNDECIDED' && r.ownerDecisions[request.id] && `, you chose ${VERDICT_WORDS[r.ownerDecisions[request.id]]}`}
                </span>
              </button>
              {open && <Detail r={r} request={request} trace={trace} teams={teams} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
