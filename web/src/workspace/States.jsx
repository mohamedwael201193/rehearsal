import { Press } from '../motion/index.js';

/* Five empty lines of a score: what every waiting state is drawn on. */
function Staff({ marked = false }) {
  return (
    <svg className="ws-staff" viewBox="0 0 240 72" width="240" height="72" aria-hidden="true">
      {[6, 21, 36, 51, 66].map((y) => <line key={y} x1="0" x2="240" y1={y} y2={y} />)}
      {marked && <path d="M112 28L128 44M128 28L112 44" />}
    </svg>
  );
}

export function Loading() {
  return (
    <div className="ws-state" role="status">
      <Staff />
      <p className="ws-state-title">Loading requests</p>
      <p className="ws-small">Reading past purchase requests and replaying the draft against them.</p>
      <span className="ws-progress" aria-hidden="true"><i /></span>
    </div>
  );
}

export function Empty({ r }) {
  const failed = Boolean(r.error);
  return (
    <div className={`ws-state${failed ? ' is-error' : ''}`} role={failed ? 'alert' : undefined}>
      <Staff marked={failed} />
      <p className="ws-state-title">{failed ? 'The requests could not be loaded' : 'No requests to rehearse against'}</p>
      <p className="ws-small">
        {failed ? r.error.message : 'Change the filter, create sample requests in Jira, or look at the sample data.'}
      </p>
      <div className="ws-actions">
        {r.mode === 'forge' && <Press className="ws-button is-primary" onClick={() => r.loadFromJira()}>Try Jira again</Press>}
        <Press className="ws-button" onClick={() => r.useSample()}>Use sample data</Press>
      </div>
    </div>
  );
}
