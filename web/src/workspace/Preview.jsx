import { useMemo, useState } from 'react';
import Select from '../ui/Select.jsx';
import DraftBar, { History } from './DraftBar.jsx';
import PolicyEditor from './PolicyEditor.jsx';
import { currencyNote, plural } from './model.js';
import { graphDependence, headline, notCoveredLine, openScopeLines, requirementLines, spaceState, undecidedGroups } from './previewModel.js';
import './preview.css';

const SHOWN = 4;

function SourceLine({ r }) {
  const [asked, setAsked] = useState(false);
  const live = r.run?.mode === 'jira';
  const n = r.requests.length;
  const write = (event) => {
    if (r.policyId !== 'custom') {
      if (r.hasCustom) r.selectPolicy('custom');
      else r.setCustomText(r.ast.source);
    }
    const root = event.currentTarget.closest('.pv');
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const box = root?.querySelector('.ws-custom textarea');
      box?.focus();
      box?.setSelectionRange(box.value.length, box.value.length);
    }));
  };
  return (
    <div className="pv-source">
      <p className="pv-label" data-testid="source-label">
        {live ? <><b>Live Jira</b> {plural(n, 'purchase request')}</> : <><b>Sample data</b> {plural(n, 'invented request')}, already rehearsed</>}
      </p>
      {live && r.projects?.length > 1 && (
        <div className="pv-project">
          <Select
            variant="compact" prefix="Project" ariaLabel="Project" testId="project-filter"
            value={r.projectFilter} onChange={r.chooseProject}
            options={[{ value: '', label: 'All projects' }, ...r.projects.map((key) => ({ value: key, label: key }))]}
          />
        </div>
      )}
      <div className="pv-actions">
        <button type="button" className="pv-button is-primary" data-testid="write-own" onClick={write}>Write your own rule</button>
        {live
          ? <button type="button" className="pv-button" onClick={() => r.useSample()}>Show sample data</button>
          : <button type="button" className="pv-button" data-testid="use-jira" onClick={() => (r.mode === 'forge' ? r.loadFromJira() : setAsked(!asked))}>Use your Jira issues</button>}
      </div>
      {asked && <p className="pv-note" role="status">This web page has no Jira connection. Install Rehearsal on your Jira site and it reads your own purchase requests first.</p>}
    </div>
  );
}

/* The first screen: the rule, what it would change, and what it cannot decide. */
export default function Preview({ r, ast, result, status, decidingId, openKey, onOpen, onPick }) {
  const groups = useMemo(() => undecidedGroups(r.requests, result.traces), [r.requests, result]);
  const graph = useMemo(
    () => (status.canReplay ? graphDependence({ ast, requests: r.baseRequests, first: r.firstReview }) : null),
    [ast, r.baseRequests, r.firstReview, status.canReplay],
  );
  const { summary } = result;
  const live = r.run?.mode === 'jira';
  const space = live && r.forge ? spaceState({
    disabled: r.disabledEdges.space, isLedger: false, server: r.run?.graphEdges?.space,
    spaceTeams: r.spaceTeams, useSampleGraph: r.useSampleGraph, spaceId: r.spaceId,
  }) : null;
  const open = summary.undecided;
  const extra = status.canReplay
    ? [notCoveredLine(summary), ...openScopeLines(summary), ...requirementLines(summary, ast), currencyNote(summary)].filter(Boolean) : [];

  return (
    <section className="pv" aria-label="Preview of this rule" data-status={status.canReplay ? (status.complete ? 'COMPLETE' : 'PARTIAL') : 'NEEDS_WORDING'}>
      <SourceLine r={r} />

      <div className="pv-rule">
        <div className="pv-rule-head">
          <h3 className="ws-title">Your draft rule</h3>
          <DraftBar r={r} />
          <History r={r} />
        </div>
        <PolicyEditor r={r} ast={ast} status={status} decidingId={decidingId} openKey={openKey} onOpen={onOpen} />
      </div>

      {!status.canReplay ? (
        <div className="pv-blocked" role="alert" data-testid="needs-wording">
          <p className="pv-headline">No result yet</p>
          <p>{status.message}</p>
        </div>
      ) : (
        <>
          <p className="pv-headline" data-testid="preview-headline">{headline(summary, r.requests)}</p>
          {!status.complete && (
            <div className="pv-partial" role="status" data-testid="partial">
              <p><strong>{status.message}</strong></p>
              <p>
                Not included in these numbers: {status.notUnderstood.map((n) => <q key={n.id}>{n.sentence}</q>)}
              </p>
            </div>
          )}
          {extra.map((line) => <p key={line} className="pv-line">{line}</p>)}
          <p className="pv-line" data-testid="graph-sentence">
            <b>Teamwork Graph.</b> {graph.text}
            {space && <> Announcement space: {space.words.charAt(0).toLowerCase() + space.words.slice(1)}.</>}
          </p>
          <div className="pv-open" data-testid="undecided">
            <p className="pv-open-head">
              {open ? `${plural(open, 'request')} cannot be decided` : 'Every request has an answer'}
            </p>
            {groups.length > 0 && (
              <ul>
                {groups.map((g) => (
                  <li key={g.id}>
                    <span className="pv-missing">Missing {g.words}:</span>
                    {g.items.slice(0, SHOWN).map((q) => (
                      <button key={q.id} type="button" className="pv-key" title={q.summary} aria-label={`Answer ${q.key}, ${q.summary}`} onClick={() => onPick(q.id)}>{q.key}</button>
                    ))}
                    {g.items.length > SHOWN && <span>and {g.items.length - SHOWN} more.</span>}
                    <details className="pv-how"><summary>How to fix</summary>{g.how} Or choose a request and record your decision.</details>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
