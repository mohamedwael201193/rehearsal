import { useEffect, useRef, useState } from 'react';
import { changeWords, FACT_WORDS, money, PROVENANCE_WORDS, shapeOf, VERDICT_WORDS } from './model.js';
import { Shape } from './Instruments.jsx';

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

const TABS = [['changed', 'Changed'], ['undecided', 'Undecided'], ['all', 'All']];

export default function RequestList({ r, result, view, teams }) {
  const [tab, setTab] = useState('changed');
  const scroller = useRef(null);
  const byId = new Map(r.requests.map((q) => [q.id, q]));
  // Follows the replay: only answered requests count as changed or undecided.
  const answered = result.traces.filter((t) => !view.pending.has(t.requestId));
  const lists = {
    changed: answered.filter((t) => t.flipped),
    undecided: answered.filter((t) => t.rehearsedOutcome === 'UNDECIDED'),
    all: result.traces,
  };

  // A request picked elsewhere may not be in this view: show all of them then, and bring its row
  // into the list's own scroll area without moving the page.
  useEffect(() => {
    if (!r.selectedId) return undefined;
    if (!lists[tab].some((t) => t.requestId === r.selectedId)) setTab('all');
    const frame = requestAnimationFrame(() => {
      const box = scroller.current;
      const row = box?.querySelector(`[data-row="${r.selectedId}"]`);
      if (!row) return;
      const top = row.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
      if (top < box.scrollTop || top + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = Math.max(0, top - 8);
    });
    return () => cancelAnimationFrame(frame);
  }, [r.selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="ws-list">
      <div className="ws-tabs" role="group" aria-label="Requests shown">
        {TABS.map(([id, label]) => (
          <button type="button" key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>
            {label} <span className="ws-num">{lists[id].length}</span>
          </button>
        ))}
      </div>
      <div className="ws-rows" ref={scroller}>
        {!lists[tab].length && (
          <p className="ws-small ws-none">
            {!view.done ? 'None so far in this replay.' : tab === 'changed' ? 'This draft changes no answers on these requests.'
              : tab === 'undecided' ? 'Every request has an answer.' : 'There are no requests to show.'}
          </p>
        )}
        <ul>
          {lists[tab].map((trace) => {
            const request = byId.get(trace.requestId);
            if (!request) return null;
            const open = r.selectedId === request.id;
            const waiting = view.pending.has(request.id);
            return (
              <li key={request.id} data-row={request.id} className={`${open ? 'is-open' : ''}${waiting ? ' is-waiting' : ''}`}>
                <button type="button" className="ws-row" aria-expanded={open} onClick={() => r.select(open ? null : request.id)}>
                  <span className="ws-key">{request.key}</span>
                  <span className="ws-summary">{request.summary}</span>
                  <span className="ws-amount">
                    {request.currency === 'USD' || request.amount === null ? money(request.amount) : `${request.amount} ${request.currency}`}
                  </span>
                  <span className="ws-team">{request.teams?.join(', ') || 'Team unknown'}</span>
                  <span className="ws-change">
                    <Shape kind={waiting ? 'same' : shapeOf(trace)} />
                    {waiting ? `${VERDICT_WORDS[trace.previousOutcome] ?? 'No record'}, not replayed yet` : changeWords(trace)}
                    {!waiting && trace.rehearsedOutcome === 'UNDECIDED' && r.ownerDecisions[request.id] && `, you chose ${VERDICT_WORDS[r.ownerDecisions[request.id]]}`}
                  </span>
                </button>
                {open && <Detail r={r} request={request} trace={trace} teams={teams} />}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
