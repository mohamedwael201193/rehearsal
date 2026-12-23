import { announcementWords, answerWords, FACT_WORDS, howToAdd, shapeOf, TEAM_SOURCE_WORDS } from './model.js';
import { approverOf, fxLine, periodLine } from './cw33.js';
import { fxNote } from '../../../src/engine/fx.js';
import { sourceLines } from '../../../src/engine/fact-sources.js';
import Value from './Value.jsx';
import { Shape } from './Instruments.jsx';


/* The sentence that settled a request, or the one that could not be checked. */
function sentence(ast, trace) {
  const clause = ast.clauses.find((c) => c.id === trace.matchedClauseId);
  if (trace.rehearsedOutcome !== 'UNDECIDED') return { lead: `Decided by sentence ${clause.index + 1}`, text: clause.rawText };
  const missing = trace.missingFacts.map((f) => FACT_WORDS[f]).join(', ');
  return { lead: `Missing ${missing}. ${howToAdd(trace.missingFacts)}`, text: clause ? clause.rawText : '' };
}

/* Region D, under the score: one request in full, in a box whose height never changes. */
export default function Inspector({ first, heading, ast, request, trace, gap, pending, ownerDecision }) {
  if (!request || !trace) {
    return (
      <div className="ws-inspector is-empty" data-testid="inspector">
        <p>Hover, focus or select a note to see the request, the sentence that decided it and who would hear about it.</p>
      </div>
    );
  }
  const answer = (verdict) => answerWords(verdict, null, first);
  const why = sentence(ast, trace);
  const teams = request.teams?.length ? request.teams.join(', ') : null;
  const sources = sourceLines(request);
  const person = (role, who) => (
    <div>
      <dt>{role}</dt>
      <dd>{who?.displayName ? `${who.displayName}: ` : ''}{pending ? 'not replayed yet' : announcementWords(who, gap, trace)}</dd>
    </div>
  );
  return (
    <div className={`ws-inspector${trace.periodSpend || trace.fx || sources.length ? ' has-extra' : ''}`} data-testid="inspector" data-request={request.id}>
      <p className="ws-inspect-label">{heading}</p>
      <p className="ws-inspect-head">
        <span className="ws-key">{request.key}</span>
        <span className="ws-inspect-summary" title={request.summary}>{request.summary}</span>
        <strong className="ws-inspect-value" data-testid="inspect-amount"><Value request={request} /></strong>
      </p>
      <p className="ws-inspect-answer" data-testid="inspect-answer">
        {pending ? (
          <><Shape kind="same" />{answer(trace.previousOutcome)}, not replayed yet</>
        ) : (
          <>
            <Shape kind={shapeOf(trace)} />
            {answer(trace.previousOutcome)} to <strong>{answerWords(trace.rehearsedOutcome, approverOf(trace), first)}</strong>
            {trace.rehearsedOutcome === 'UNDECIDED' && ownerDecision && `, you chose ${answer(ownerDecision)}`}
          </>
        )}
      </p>
      <p className="ws-inspect-why">{pending ? 'The draft has not reached this request.' : <>{why.lead}{why.text && <>: <q>{why.text}</q></>}</>}</p>
      {!pending && trace.periodSpend && <p className="ws-inspect-why" data-testid="period-line">{periodLine(trace.periodSpend)}</p>}
      {!pending && trace.fx && <p className="ws-inspect-why">{fxLine(trace.fx)}. {fxNote([trace.fx])}</p>}
      {sources.map((line) => <p key={line} className="ws-inspect-why" data-testid="fact-source">{line}</p>)}
      <dl>
        <div>
          <dt>Team</dt>
          <dd>{teams ? `${teams}, ${TEAM_SOURCE_WORDS[request.teamProvenance] ?? 'source unknown'}` : 'unknown'}</dd>
        </div>
        {person('Requester', request.requester)}
        {person('Approver', request.approver)}
      </dl>
    </div>
  );
}
