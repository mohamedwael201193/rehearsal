/* One request in full: the answer before and after, the sentence that decided it, and what that rests on. */
import { useRef, useState } from 'react';
import { Button, Chip, Drawer, Icon, Select, Verdict } from '../../ds/index.js';
import { announcementWords, FACT_WORDS, howToAdd, inKeyOrder, PROVENANCE_WORDS, valueWords, verdictWords } from '../../workspace/model.js';
import { approverOf, fxLine, periodLine } from '../../workspace/cw33.js';
import { fxNote } from '../../../../src/engine/fx.js';
import { sourceLines } from '../../../../src/engine/fact-sources.js';
import '../rehearse.css';

const TEAMS = ['Engineering', 'Finance', 'HR', 'Marketing', 'Operations', 'Sales', 'Support'];
const PROVENANCE = { ...PROVENANCE_WORDS, DEMO_GRAPH: 'Sample graph', TEAMWORK_GRAPH_LIVE: 'Teamwork Graph, live' };
const isSampleSource = (p) => p === 'DEMO_LEDGER' || p === 'DEMO_GRAPH';

function Source({ from }) {
  return (
    <span className="rh-from">
      {PROVENANCE[from] ?? 'Unknown source'}
      {isSampleSource(from) && <Chip tone="outline">Sample</Chip>}
    </span>
  );
}

function route(r, trace) {
  const verdict = trace.rehearsedOutcome;
  if (verdict === 'AUTO_APPROVED') return { steps: ['Approved by the rule, no person needed'] };
  if (verdict === 'REFUSED') return { steps: ['Refused by the rule'] };
  if (verdict === 'UNDECIDED') return { steps: ['No approver until the missing fact is added, or you record a decision'] };
  const names = trace.approvers?.length ? trace.approvers : [trace.approver ?? verdictWords(verdict, r.firstReview)];
  const how = trace.approvers?.length > 1 ? (trace.approversMode === 'any' ? 'Any one of them signs' : 'All of them sign') : null;
  return { steps: names, how, who: approverOf(trace) ?? names[0] };
}

function Body({ r, request, trace }) {
  const { ast } = r;
  const clause = ast.clauses.find((c) => c.id === trace.matchedClauseId);
  const undecided = trace.rehearsedOutcome === 'UNDECIDED';
  const id = request.requester?.accountId;
  const needsTeam = undecided && trace.missingFacts.includes('team_membership');
  const canAssign = r.mode === 'demo' || r.context?.canEditTeams;
  const path = route(r, trace);
  const goals = request.goals ?? [];
  const facts = sourceLines(request);
  const gap = r.result.audienceGap;
  const teams = [...new Set([...TEAMS, ...(r.knownTeams ?? [])])].sort();
  const choice = r.ownerDecisions[request.id];
  return (
    <>
      <p className="rh-x-figure">{valueWords(request)}</p>
      <p className="rh-x-by">Asked by {request.requester?.displayName ?? 'an unknown requester'}</p>
      <div className="rh-x-move" data-testid="inspect-answer">
        <div>
          <span>Before</span>
          {trace.previousOutcome ? <Verdict size="lg" verdict={trace.previousOutcome} first={r.firstReview} /> : <b>No record</b>}
        </div>
        <Icon name="arrow" size={28} />
        <div><span>With this draft</span><Verdict size="lg" verdict={trace.rehearsedOutcome} first={r.firstReview} /></div>
      </div>
      {undecided && choice && <p>Your decision: <b>{verdictWords(choice, r.firstReview)}</b></p>}

      <h3>{clause ? `Sentence ${clause.index + 1} ${undecided ? 'could not be checked' : 'decided it'}` : 'No sentence decided it'}</h3>
      {clause && <blockquote className="rh-x-quote">{clause.rawText}</blockquote>}
      {undecided && (
        <div className="rh-x-missing">
          <p><b>Missing {trace.missingFacts.map((f) => FACT_WORDS[f] ?? f).join(' and ')}.</b> {howToAdd(trace.missingFacts)}</p>
          {needsTeam && id && (canAssign ? (
            <div className="rh-field">
              <span aria-hidden="true">Team for {request.requester.displayName}</span>
              <Select ariaLabel={`Team for ${request.requester.displayName}`} value="" placeholder="Team unknown"
                options={teams.map((t) => ({ value: t, label: t }))} onChange={(v) => { if (v) r.assignTeam(id, [v]); }} />
            </div>
          ) : <p>A Jira admin can set this person’s team.</p>)}
          <div className="rh-field">
            <span aria-hidden="true">Your decision</span>
            <Select ariaLabel="Your decision" value={choice ?? ''} placeholder="Not decided"
              options={[{ value: '', label: 'Not decided' }, ...['AUTO_APPROVED', 'NEEDS_FINANCE', 'NEEDS_VP', 'REFUSED'].map((v) => ({ value: v, label: verdictWords(v, r.firstReview) }))]}
              onChange={(v) => r.setOwnerDecision(request.id, v || null)} />
          </div>
        </div>
      )}
      {trace.periodSpend && <p data-testid="period-line">{periodLine(trace.periodSpend)}</p>}
      {trace.fx && <p>{fxLine(trace.fx)}. {fxNote([trace.fx])}</p>}

      <h3>Who signs</h3>
      <ol className="rh-route">{path.steps.map((s) => <li key={s}>{s}</li>)}</ol>
      {path.how && <p className="rh-small">{path.how}.</p>}

      <h3>Facts on this request</h3>
      <dl className="rh-facts">
        <div>
          <dt>Team</dt>
          <dd>{request.teams?.length ? <>{request.teams.join(', ')} <Source from={request.teamProvenance} /></> : 'Unknown'}</dd>
        </div>
        <div>
          <dt>Goal</dt>
          <dd>
            {request.goalLinked == null ? 'Unknown whether it is linked to a goal' : !request.goalLinked ? <>Not linked to a goal <Source from={request.goalProvenance} /></> : (
              <>
                {goals.length ? goals.map((g) => `${g.name ?? g.title ?? g.key ?? g.id}${g.state ? `, ${String(g.state).replace(/_/g, ' ').toLowerCase()}` : ''}`).join('; ') : 'Linked'}
                {' '}<Source from={request.goalProvenance} />
              </>
            )}
          </dd>
        </div>
        <div><dt>Vendor</dt><dd>{[request.vendor, request.vendorStatus].filter(Boolean).join(', ') || 'Not stated'}</dd></div>
        <div><dt>Category</dt><dd>{request.category ?? 'Not stated'}</dd></div>
      </dl>
      {facts.map((line) => <p key={line} className="rh-small" data-testid="fact-source">{line}</p>)}

      <h3>Who hears about it</h3>
      <dl className="rh-facts">
        {[['Requester', request.requester], ['Approver', request.approver]].map(([role, who]) => (
          <div key={role}>
            <dt>{role}</dt>
            <dd>{who?.displayName ? `${who.displayName}: ` : ''}{announcementWords(who, gap, trace)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

export default function ExplainDrawer({ r, requestId, onClose }) {
  const [moved, setMoved] = useState(null);
  const opened = useRef(null);
  // Previous and next walk away from the request that was asked for; a new ask starts again.
  if (opened.current !== requestId) {
    opened.current = requestId;
    if (moved) setMoved(null);
  }
  const id = requestId ? moved ?? requestId : null;
  const request = id ? r.requests.find((q) => q.id === id) : null;
  const trace = request ? r.result.traces.find((t) => t.requestId === id) : null;
  const flipped = new Set(r.result.traces.filter((t) => t.flipped).map((t) => t.requestId));
  const list = inKeyOrder(r.requests).filter((q) => flipped.has(q.id) || q.id === id);
  const at = list.findIndex((q) => q.id === id);
  const step = (d) => setMoved(list[(at + d + list.length) % list.length].id);
  return (
    <Drawer
      open={Boolean(request && trace)} onClose={onClose} width={520} testId="explain-drawer"
      title={request ? `${request.key}: ${request.summary}` : 'Request'}
      footer={list.length > 1 && (
        <div className="rh-x-nav">
          <Button onClick={() => step(-1)}><Icon name="back" size={18} />Previous</Button>
          <span>{flipped.has(id) ? `${list.filter((q, i) => flipped.has(q.id) && i <= at).length} of ${flipped.size} changed` : `${flipped.size} changed`}</span>
          <Button onClick={() => step(1)}>Next<Icon name="arrow" size={18} /></Button>
        </div>
      )}
    >
      {request && trace && <Body key={id} r={r} request={request} trace={trace} />}
    </Drawer>
  );
}
