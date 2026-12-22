/* Weekly drift strip above the draft bar: shows how many requests this week
   were decided differently from the published rule, with one-click rehearsal. */
export default function WeeklyDriftStrip({ r }) {
  const drift = r.weeklyDrift;
  if (!drift) return null;

  if (!drift.hasActiveRule) {
    return (
      <div className="ws-drift" data-testid="weekly-drift">
        <div className="ws-drift-copy">
          <span className="ws-drift-tag">This week</span>
          <span>No published spending rule yet. Publish a receipt to track live request drift automatically.</span>
        </div>
        <button
          type="button"
          className="ws-drift-btn"
          onClick={() => document.querySelector('.ws-rule')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
        >
          Rehearse a rule
        </button>
      </div>
    );
  }

  const label = drift.demoLabel || 'This week';
  const reqWord = drift.total === 1 ? 'request' : 'requests';
  const diffText = drift.differs === 0
    ? 'none decided differently from your rule'
    : `${drift.differs} decided differently from your rule`;

  const rehearseThese = () => {
    if (r.mode === 'forge' && drift.issueKeys?.length) {
      r.loadFromJira(drift.issueKeys);
    } else if (drift.records?.length) {
      const firstDiff = drift.records.find((x) => x.comparison === 'DIFFERS') ?? drift.records[0];
      const match = r.requests.find((q) => (q.key || q.id) === firstDiff.issueKey);
      if (match) r.select(match.id);
    }
  };

  return (
    <div className={`ws-drift${drift.differs > 0 ? ' has-drift' : ''}`} data-testid="weekly-drift">
      <div className="ws-drift-copy">
        <span className="ws-drift-tag">{label}</span>
        <strong>
          {drift.total} {reqWord} this week, {diffText}.
        </strong>
        {drift.waitingForGraph > 0 && (
          <span className="ws-drift-note">
            {drift.waitingForGraph} waiting for team or goal when opened.
          </span>
        )}
      </div>
      {drift.total > 0 && (
        <button type="button" className="ws-drift-btn" onClick={rehearseThese}>
          Rehearse these requests
        </button>
      )}
    </div>
  );
}
