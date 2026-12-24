/* What stands between this draft and publishing, and the publish itself. */
import { useEffect, useState } from 'react';
import { Button, Drawer, Notice, Select, Toggle } from '../../ds/index.js';
import { publishNote, readiness, verdictWords } from '../../workspace/model.js';
import { onlyInvented } from '../../../../src/forge/sample-data.js';
import { SAMPLE_OVERLAY_WARNING } from '../../../../src/forge/notices.js';
import { useApp } from '../context.js';
import '../rehearse.css';

const ANSWERS = [['AUTO_APPROVED', 'Approve'], ['NEEDS_FINANCE', 'Finance'], ['NEEDS_VP', 'VP'], ['REFUSED', 'Refuse']];

export default function PublishDrawer({ r, open, onClose, onPublished }) {
  const app = useApp();
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  // A publish that went out with something the publisher has to read first.
  const [done, setDone] = useState(null);
  const [projects, setProjects] = useState([]);
  const [projectKey, setProjectKey] = useState(r.projectFilter ?? '');
  const [shared, setShared] = useState(false);
  const [sampleOk, setSampleOk] = useState(false);
  // A rule previewed on one project is meant for that project, until the publisher says otherwise.
  useEffect(() => { setProjectKey(r.projectFilter ?? ''); }, [r.projectFilter]);
  // Every opening starts with nothing ticked.
  useEffect(() => {
    if (open) return;
    setAsked(false); setShared(false); setSampleOk(false);
    if (!busy) { setNote(''); setDone(null); }
  }, [open]);

  const forge = r.mode === 'forge';
  const spaces = asked ? r.spaces : null;
  const spaceId = r.spaceId;
  const invented = onlyInvented(r.run?.mode, r.requests);
  const whole = readiness(r.ast, r.result.traces, r.ownerDecisions);
  const byId = new Map(r.requests.map((q) => [q.id, q]));
  const readable = r.policy?.canReplay !== false && r.requests.length > 0;
  const unlocked = readable && whole.ready && r.status !== 'loading';

  const publish = async () => {
    setBusy(true);
    setNote('');
    const shortDigest = String(r.receipt?.contentHash ?? '').slice(0, 8);
    const pageTitle = r.policyId === 'custom' && shortDigest ? `${r.title} · ${projectKey || 'All'} · ${shortDigest}` : r.title;
    const response = await r.publish({ spaceId: forge ? spaceId : 'demo', title: pageTitle, projectKey: projectKey || undefined, graphAudience: shared ? 'SITE' : undefined, allowSampleRehearsal: invented && sampleOk });
    setBusy(false);
    if (!response.ok) { setNote(response.error.message); return; }
    const said = publishNote(response.data, shared);
    if (said) { setNote(said); setDone(response.data); } else onPublished?.(response.data);
  };
  const start = async () => {
    if (!forge) return publish();
    setNote('');
    setBusy(true);
    const [response, found] = await Promise.all([r.ensureSpaces(), r.listProjects()]);
    setBusy(false);
    if (!response.ok) return setNote(response.error.message);
    // Without the list the rule still applies to the whole site, as the choice says.
    setProjects(found?.ok ? found.data.projects ?? [] : []);
    setAsked(true);
    return undefined;
  };
  const sendAll = () => whole.open
    .filter((t) => !r.ownerDecisions[t.requestId])
    .forEach((t) => r.setOwnerDecision(t.requestId, 'NEEDS_FINANCE'));
  const show = (clauseId) => {
    onClose();
    app.go('rehearse');
    setTimeout(() => {
      const el = document.querySelector(`[data-clause="${clauseId}"]`);
      el?.scrollIntoView({ block: 'center' });
      el?.querySelector('input, button')?.focus({ preventScroll: true });
    }, 450);
  };

  const state = !readable ? 'Blocked' : whole.blocked ? 'Blocked' : whole.total ? `${whole.resolved} of ${whole.total} resolved` : 'Ready';

  return (
    <Drawer
      open={open} onClose={onClose} width={560} testId="publish-drawer" title="Publish with proof"
      subtitle="Puts the rule and its receipt on a Confluence page, and in force at the Jira gate."
      footer={(
        <>
          <Button onClick={() => { onClose(); app.openPrinter(); }}>Print receipt</Button>
          {done
            ? <Button variant="primary" onClick={() => onPublished?.(done)}>Continue to the receipt</Button>
            : (
              <Button variant="primary" data-locked={!unlocked} disabled={!unlocked || busy || (spaces !== null && !spaceId)} onClick={spaces ? publish : start}>
                {busy ? 'Working' : 'Publish with proof'}
              </Button>
            )}
        </>
      )}
    >
      {note && <p className="rh-pub-note" role="alert">{note}</p>}
      {r.overlayActive && <Notice tone="ink">{SAMPLE_OVERLAY_WARNING} Publishing and receipts are off until you clear them.</Notice>}
      {!forge && <Notice tone="cobalt">Publishing is simulated here. Nothing is sent to Confluence.</Notice>}

      <p className="rh-pub-state" data-testid="ready-state" aria-live="polite">{state}</p>
      <p className="rh-small">
        {!readable ? (r.policy?.message ?? 'Load requests before publishing.') : whole.blocked ? 'Fix what is listed below first.'
          : whole.total ? (whole.resolved === whole.total ? 'Every request has an owner decision.' : 'Choose an answer for each undecided request.')
            : 'No request is undecided.'}
      </p>
      {whole.unparsed.map((clause) => (
        <div key={clause.id} className="rh-blocker">
          <p><b>Not understood:</b> <q>{clause.rawText}</q> This blocks publishing.</p>
          <Button size="sm" onClick={() => show(clause.id)}>Show sentence</Button>
        </div>
      ))}
      {whole.invalid.map((d) => (
        <div key={d.message} className="rh-blocker">
          <p><b>{d.code === 'INVALID_RANGE' ? 'Impossible range:' : 'Exchange rate:'}</b> this blocks publishing.</p>
          <Button size="sm" onClick={() => show(d.clauseIds[0])}>Show sentence</Button>
        </div>
      ))}
      {whole.total > 0 && (
        <>
          <ul className="rh-open">
            {whole.open.map((trace) => {
              const request = byId.get(trace.requestId);
              const chosen = r.ownerDecisions[trace.requestId];
              return (
                <li key={trace.requestId} data-open={trace.requestId}>
                  <button type="button" className="rh-link" aria-label={`Inspect ${request?.key}, ${request?.summary}`} onClick={() => app.explain(trace.requestId)}>
                    <span className="rh-key">{request?.key}</span> {request?.summary}
                  </button>
                  <div className="rh-answers" role="group" aria-label={`Your decision for ${request?.key}`}>
                    {ANSWERS.map(([verdict, plain]) => (
                      <Button key={verdict} size="sm" variant={chosen === verdict ? 'primary' : 'secondary'} aria-pressed={chosen === verdict}
                        aria-label={`${request?.key}: ${verdictWords(verdict, r.firstReview)}`}
                        onClick={() => r.setOwnerDecision(trace.requestId, chosen === verdict ? null : verdict)}
                      >{verdict === 'NEEDS_FINANCE' ? r.firstReview : plain}</Button>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
          <Button disabled={whole.resolved === whole.total} onClick={sendAll}>Send all to {r.firstReview}</Button>
        </>
      )}

      {spaces && spaces.length > 0 && (
        <div className="rh-publish-choices">
          <div className="rh-field">
            <span aria-hidden="true">Announcement space</span>
            <Select ariaLabel="Announcement space" value={spaceId} placeholder="Choose a space" onChange={(id) => r.chooseSpace(id)}
              options={spaces.map((s) => ({ value: s.id, label: `${s.name} (${s.key})` }))} />
          </div>
          <div className="rh-field" data-testid="gate-scope">
            <span aria-hidden="true">The gate checks</span>
            <Select ariaLabel="The gate checks" value={projectKey} onChange={setProjectKey}
              options={[{ value: '', label: 'Every project on this site' }, ...(projectKey && !projects.some((p) => p.key === projectKey) ? [{ value: projectKey, label: `${projectKey} only` }] : []),
                ...projects.map((p) => ({ value: p.key, label: `${p.name} (${p.key}) only` }))]} />
            <p className="rh-small">One rule is in force at a time. This one replaces it.</p>
          </div>
          <div data-testid="graph-audience">
            <Toggle checked={shared} onChange={setShared} label="Everyone on this site may read the rule in Teamwork Graph. Otherwise only you can. A page with a view restriction is never shared." />
          </div>
          {invented && (
            <div data-testid="allow-sample">
              <Toggle checked={sampleOk} onChange={setSampleOk} label="Put this rule in force although it was rehearsed on invented requests only. A Jira administrator has to confirm this." />
            </div>
          )}
        </div>
      )}
      {spaces && !spaces.length && <p className="rh-small">There is no Confluence space you can publish to.</p>}
    </Drawer>
  );
}
