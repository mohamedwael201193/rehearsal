import { useEffect, useMemo, useRef, useState } from 'react';
import { replay } from '../../../../src/engine/replay-engine.js';
import { Button, Card, Notice, PageHead } from '../../ds/index.js';
import { hasDollars, inKeyOrder, money, plural } from '../../workspace/model.js';
import { policyStatus } from '../../workspace/previewModel.js';
import { jiraEmpty, publishAction } from '../../workspace/jiraNoticeModel.js';
import { JiraEmpty } from '../../workspace/JiraNotice.jsx';
import '../../workspace/jira-notice.css';
import { useApp } from '../context.js';
import RulePanel from '../rehearse/RulePanel.jsx';
import ResultCard from '../rehearse/ResultCard.jsx';
import Changed from '../rehearse/Changed.jsx';
import WriteDrawer from '../drawers/WriteDrawer.jsx';
import FixDrawer from '../drawers/FixDrawer.jsx';
import GuardDrawer from '../drawers/GuardDrawer.jsx';
import { patched, startWriting } from '../rehearse/draft.js';
import '../rehearse.css';

function Empty({ r }) {
  const failed = Boolean(r.error);
  const loading = r.status === 'loading';
  return (
    <Card className="rh-empty" role={failed ? 'alert' : 'status'}>
      <h2>{loading ? 'Loading requests' : failed ? 'The requests could not be loaded' : 'No requests to rehearse against'}</h2>
      <p>{loading ? 'Reading past purchase requests and replaying the draft against them.'
        : failed ? r.error.message : 'Change the filter, create sample requests in Jira, or look at the sample data.'}</p>
      {!loading && (
        <div className="rh-empty-actions">
          {r.mode === 'forge' && <Button variant="primary" onClick={() => r.loadFromJira()}>Try Jira again</Button>}
          <Button onClick={() => r.useSample()}>Use sample data</Button>
        </div>
      )}
    </Card>
  );
}

export default function Rehearse({ r }) {
  const app = useApp();
  const [preview, setPreview] = useState(null);
  const [drawer, setDrawer] = useState(null);
  const pending = useRef(null);
  const latest = useRef(r);
  latest.current = r;
  useEffect(() => { pending.current = null; setPreview(null); }, [r.policyId, r.packId]);

  const ast = preview ?? r.ast;
  // While a slider moves the replay is local; releasing it commits, and the whole app recounts.
  const result = useMemo(
    () => (preview ? replay({ draft: preview, requests: r.requests, announcementTeam: r.announcementTeam, spaceTeams: r.spaceTeams }) : r.result),
    [preview, r.requests, r.result, r.announcementTeam, r.spaceTeams],
  );
  const status = useMemo(() => policyStatus(ast), [ast]);
  const rows = useMemo(() => {
    const traces = new Map(result.traces.map((t) => [t.requestId, t]));
    return inKeyOrder(r.requests).filter((q) => traces.has(q.id)).map((request) => ({ request, trace: traces.get(request.id) }));
  }, [r.requests, result]);

  const onPreview = (clauseId, index, value) => {
    const next = patched(pending.current ?? latest.current.ast, clauseId, index, value);
    if (!next) return;
    pending.current = next;
    setPreview(next);
  };
  const onCommit = () => {
    const next = pending.current;
    pending.current = null;
    if (next && next.source !== latest.current.ast.source) latest.current.setAst(next);
    setPreview(null);
  };

  const write = () => { onCommit(); startWriting(r); setDrawer('write'); };
  const action = publishAction(r);
  const live = r.run?.mode === 'jira';
  const empty = !r.requests.length;
  const { summary } = result;

  return (
    <div className="rh" data-status={status.canReplay ? (status.complete ? 'COMPLETE' : 'PARTIAL') : 'NEEDS_WORDING'}>
      <PageHead
        title="Rehearse"
        lead={<span data-testid="source-label">{live
          ? <><b>Live Jira</b> {plural(r.requests.length, 'purchase request')}</>
          : <><b>Sample data</b> {plural(r.requests.length, 'invented request')}, already rehearsed</>}</span>}
        actions={empty ? null : (
          <>
            <Button data-testid="write-own" onClick={write}>Write your own</Button>
            <Button onClick={() => setDrawer('fix')} disabled={!status.canReplay}>Suggest a smaller fix</Button>
            {r.weeklyDrift && <Button onClick={() => setDrawer('guard')}>Weekly guard</Button>}
            <Button variant="primary" disabled={action.disabled} title={action.title}
              onClick={action.kind === 'blocked' ? write : app.openPublish}>{action.label}</Button>
          </>
        )}
      />
      {empty ? (jiraEmpty(r) && !r.error ? <JiraEmpty r={r} /> : <Empty r={r} />) : (
        <>
          {r.status === 'loading' && <Notice className="rh-loading">Loading requests. The figures below are from the last load.</Notice>}
          <div className="rh-grid">
            <RulePanel r={r} ast={ast} status={status} onPreview={onPreview} onCommit={onCommit} onWrite={write} />
            <div className="rh-side">
              <ResultCard r={r} ast={ast} result={result} status={status} rows={rows} onPick={app.explain} />
              {status.canReplay && <Changed r={r} result={result} rows={rows} onPick={app.explain} />}
            </div>
          </div>
          {/* Announces settled results only, so dragging a slider stays quiet. */}
          <p className="visually-hidden" aria-live="polite">
            {!preview && status.canReplay
              ? `${summary.flipped} of ${summary.total} past requests would change${hasDollars(r.requests) ? `, ${money(summary.flippedAmount)}` : ''}.`
              : ''}
          </p>
        </>
      )}
      <WriteDrawer r={r} status={status} open={drawer === 'write'} onClose={() => setDrawer(null)} />
      <FixDrawer r={r} open={drawer === 'fix'} onClose={() => setDrawer(null)} />
      <GuardDrawer r={r} open={drawer === 'guard'} onClose={(id) => { setDrawer(null); if (id) app.explain(id); }} />
    </div>
  );
}
