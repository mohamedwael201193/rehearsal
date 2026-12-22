import { money } from './model.js';

/* First-class weekly operating loop strip: shows how Business Teams use Rehearsal
   every week via Jira triggers, issue rule checks, and the optional workflow gate. */
export default function WeeklyDriftStrip({ r, onRehearseFix }) {
  const drift = r.weeklyDrift;
  if (!drift) return null;

  if (!drift.hasActiveRule) {
    return (
      <div className="ws-drift" data-testid="weekly-drift">
        <div className="ws-drift-copy">
          <span className="ws-drift-tag">Weekly loop</span>
          <span>No published policy yet. Publish a receipt, then each week use the drift check, issue check, workflow gate and Rovo agent.</span>
        </div>
        <div className="ws-drift-right">
          <div className="ws-drift-loop" aria-label="Active Forge loop">
            <span>Drift check</span>
            <span>Issue check</span>
            <span>Workflow gate</span>
            <span>Rovo agent</span>
          </div>
          <button
            type="button"
            className="ws-drift-btn"
            onClick={() => document.querySelector('.ws-rule')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
          >
            Rehearse a rule
          </button>
        </div>
      </div>
    );
  }

  const label = drift.demoLabel || 'Weekly loop · Live';
  const reqWord = drift.total === 1 ? 'request' : 'requests';
  const exposure = Number(drift.dollarsAtRisk) > 0 ? ` (${money(drift.dollarsAtRisk)} exposure)` : '';
  const diffText = drift.differs === 0
    ? '0 drifted from your published rule'
    : `${drift.differs} drifted from your rule${exposure}`;

  const rehearseThese = () => {
    if (r.mode === 'forge' && drift.issueKeys?.length) {
      r.loadFromJira(drift.issueKeys);
    } else if (drift.records?.length) {
      const drifted = drift.records.filter((x) => x.comparison === 'DIFFERS');
      const target = (drifted.length ? drifted : drift.records)
        .slice()
        .sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0))[0];
      const match = r.requests.find((q) => (q.key || q.id) === target.issueKey);
      if (match) r.select(match.id);
    }
    onRehearseFix?.();
  };

  return (
    <div className={`ws-drift${drift.differs > 0 ? ' has-drift' : ''}`} data-testid="weekly-drift">
      <div className="ws-drift-copy">
        <span className="ws-drift-tag">{label}</span>
        <strong>
          {drift.total} {reqWord} this week · {diffText}.
        </strong>
        {drift.waitingForGraph > 0 && (
          <span className="ws-drift-note">
            {drift.waitingForGraph} waiting for team or goal when opened.
          </span>
        )}
      </div>
      <div className="ws-drift-right">
        <div className="ws-drift-loop" aria-label="Weekly Forge operating loop">
          <span>Drift check</span>
          <span>Issue check</span>
          <span>Workflow gate</span>
          <span>Rovo agent</span>
        </div>
        {drift.total > 0 && (
          <button type="button" className="ws-drift-btn" onClick={rehearseThese} data-testid="rehearse-drift-btn">
            Rehearse a fix for this week&apos;s drift
          </button>
        )}
      </div>
    </div>
  );
}
