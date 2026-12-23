import { useMemo } from 'react';
import { AnimatedNumber, Card } from '../../ds/index.js';
import { currencyNote, hasDollars, money, plural, teamNote, verdictWords } from '../../workspace/model.js';
import { graphDependence, notCoveredLine, openScopeLines, requirementLines, spaceState } from '../../workspace/previewModel.js';
import { laneView } from '../../workspace/cw33.js';
import { replay } from '../../../../src/engine/replay-engine.js';
import DeltaStrip from './DeltaStrip.jsx';
import { ANSWERS } from './draft.js';

/* Everything that qualifies the big figure, one click away so the card stays readable. */
function Notes({ r, ast, result }) {
  const { summary } = result;
  const graph = useMemo(() => graphDependence({ ast, requests: r.baseRequests, first: r.firstReview }), [ast, r.baseRequests, r.firstReview]);
  const base = useMemo(() => (r.simulateEmpty ? replay({ draft: ast, requests: r.baseRequests }).traces : null), [r.simulateEmpty, r.baseRequests, ast]);
  const space = r.run?.mode === 'jira' && r.forge ? spaceState({
    disabled: r.disabledEdges.space, isLedger: false, server: r.run?.graphEdges?.space,
    spaceTeams: r.spaceTeams, useSampleGraph: r.useSampleGraph, spaceId: r.spaceId,
  }) : null;
  const live = r.forge && r.run?.mode === 'jira' && !r.simulateEmpty ? r.run.graph?.status : null;
  const lanes = laneView(result.routing);
  const lines = [notCoveredLine(summary), ...openScopeLines(summary), ...requirementLines(summary, ast),
    teamNote(result.traces, base ?? result.traces, r.simulateEmpty)].filter(Boolean);
  return (
    <details className="rh-notes">
      <summary>What these figures rest on</summary>
      <p data-testid="graph-sentence"><b>Teamwork Graph.</b> {graph.text}
        {space && <> Announcement space: {space.words.charAt(0).toLowerCase() + space.words.slice(1)}.</>}</p>
      {live === 'empty' && <p>The live Teamwork Graph query succeeded, but no Atlassian Teams are configured for these people on this site yet.</p>}
      {live === 'unavailable' && <p>The Teamwork Graph lookup failed, so teams are unknown.</p>}
      {live === 'partial' && <p>Teamwork Graph returned teams for only some people.</p>}
      {lines.map((line) => <p key={line}>{line}</p>)}
      {lanes && (
        <>
          <p><b>Approval lanes</b></p>
          <ul>{lanes.lanes.map((l) => <li key={l.lane}>{l.lane}: {l.before} before, {l.after} after</li>)}</ul>
          {lanes.rerouted > 0 && <p>{lanes.rerouted} rerouted: same level of approval, different people.</p>}
        </>
      )}
    </details>
  );
}

export default function ResultCard({ r, ast, result, status, rows, onPick }) {
  if (!status.canReplay) {
    return (
      <Card dark className="rh-result">
        <div role="alert" data-testid="needs-wording">
          <p className="rh-nores">No result yet</p>
          <p>{status.message}</p>
          <ul className="rh-lost-list">{status.notUnderstood.map((n) => <li key={n.id}><q>{n.sentence}</q></li>)}</ul>
        </div>
      </Card>
    );
  }
  const { summary } = result;
  const dollars = hasDollars(r.requests);
  const count = (pick) => Object.fromEntries(ANSWERS.map(([id]) => [id, result.traces.filter((t) => t[pick] === id).length]));
  const before = count('previousOutcome');
  const after = count('rehearsedOutcome');
  const currency = currencyNote(summary);

  return (
    <Card dark className="rh-result" aria-label="What this draft would change">
      <p className="rh-headline" data-testid="preview-headline">
        <span className="rh-headline-part">
          <span className="rh-big"><AnimatedNumber value={summary.flipped} /><span className="rh-of">{` of ${summary.total}`}</span></span>
          <span className="rh-cap">{` past ${summary.total === 1 ? 'request' : 'requests'} would change`}</span>
        </span>
        {dollars && (
          <span className="rh-headline-part is-money">
            <span className="visually-hidden">, </span>
            <span className="rh-big"><AnimatedNumber value={summary.flippedAmount} format={money} /></span>
            <span className="rh-cap" aria-hidden="true" data-words="in changed requests" />
          </span>
        )}
      </p>
      {currency && <p className="rh-dim">{currency}</p>}
      {!status.complete && (
        <div className="rh-partial" role="status" data-testid="partial">
          <p><b>{status.message}</b></p>
          <p>Not included in these numbers: {status.notUnderstood.map((n) => <q key={n.id}>{n.sentence}</q>)}</p>
        </div>
      )}
      <DeltaStrip key={r.packId} rows={rows} first={r.firstReview} onPick={onPick} />
      <dl className="rh-split" aria-label="Requests by answer, before and with this draft">
        {ANSWERS.map(([id]) => (
          <div key={id}>
            <dt>{id === 'NEEDS_FINANCE' || id === 'NEEDS_VP' ? `To ${verdictWords(id, r.firstReview)}` : verdictWords(id, r.firstReview)}</dt>
            <dd><AnimatedNumber value={after[id]} /><span>{`was ${before[id]}`}</span></dd>
          </div>
        ))}
      </dl>
      {summary.undecided === 0 && <p className="rh-dim">Every request has an answer.</p>}
      <Notes r={r} ast={ast} result={result} />
      <p className="visually-hidden">{plural(summary.undecided, 'request')} cannot be decided.</p>
    </Card>
  );
}
