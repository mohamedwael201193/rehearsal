import { useEffect, useState } from 'react';
import { money } from '../../workspace/model.js';

export default function Replay() {
  const [run, setRun] = useState(null);
  const [failed, setFailed] = useState(false);
  const [only, setOnly] = useState(false);
  const [at, setAt] = useState(null);
  useEffect(() => {
    let live = true;
    // The records are only fetched when somebody opens this view.
    import('./publicReplay.js').then((m) => { if (live) setRun(m.runPublicReplay()); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, []);
  if (failed) return <p className="pf-muted">The public records could not be loaded. Run npm run replay:public.</p>;
  if (!run) return <p className="pf-muted" role="status">Replaying the public records.</p>;
  const whole = Math.round(run.amount).toLocaleString('en-US');
  return (
    <div className="pf-split">
      <div className="pf-story">
        <p className="pf-big">{run.agree} <span>of {run.records}</span></p>
        <p className="pf-claim">A separate calculation agrees on {run.agree} of {run.records} public purchase-order records.</p>
        <dl className="pf-pairs">
          <div><dt>Answers that change</dt><dd>{run.changed}</dd></div>
          <div><dt>Amount they cover</dt><dd>${whole}</dd></div>
          <div><dt>Undecided</dt><dd>{run.undecided}</dd></div>
        </dl>
        <p>The what-if: raise the automatic limit from $10,000 to $25,000. The limit change is ours, not the District's.</p>
        <p className="pf-muted">Public records, not a customer. {run.publisher}, {run.licence}. <a href={run.source} target="_blank" rel="noreferrer">Open the source</a>. Computed in this browser just now.</p>
      </div>
      <figure className="pf-field-wrap">
        <button type="button" className="pf-chip-button" aria-pressed={only} onClick={() => setOnly(!only)}>Show only the {run.changed} that change</button>
        <div className="pf-field" data-only={only || undefined} role="img" aria-label={`${run.records} squares, one per record. ${run.changed} change their answer. All ${run.agree} agree with the separate calculation.`}
          onPointerLeave={() => setAt(null)}>
          {run.cells.map((c) => <i key={c.id} data-changed={c.changed || undefined} data-off={!c.agrees || undefined} onPointerEnter={() => setAt(c)} />)}
        </div>
        <figcaption>
          <span><i data-changed /> Answer changes</span><span><i /> Same answer</span>
          <span className="pf-muted">{at ? `${at.id}: ${money(at.amount)}, ${at.changed ? 'changes' : 'same answer'}` : 'Point at a square to read its order.'}</span>
        </figcaption>
      </figure>
    </div>
  );
}
