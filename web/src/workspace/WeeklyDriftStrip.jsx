import { money } from './model.js';
import { countedLine, digestRows } from './cw33.js';

const LOOP = ['Jira trigger', 'Issue check', 'Workflow gate', 'Weekly digest', 'Rovo agent', 'MCP server'];
const Loop = () => (
  <div className="ws-drift-loop" aria-label="Weekly operating loop">{LOOP.map((s) => <span key={s}>{s}</span>)}</div>
);

function Digest({ digest, unlinked }) {
  const rows = digestRows(digest);
  const goals = unlinked?.checked ? unlinked.unlinked ?? [] : null;
  if (!rows.length && !goals && !digest?.message) return null;
  return (
    <div className="ws-digest" data-testid="weekly-digest">
      {digest?.sample && <p><strong>Sample data</strong>: 48 invented requests.</p>}
      {digest?.sample && <p>Sending this digest to a Confluence page works in Jira only.</p>}
      {!rows.length && digest?.message && <p>{digest.message}</p>}
      <ul>
        {rows.map((row) => <li key={row.id}>{row.label}: <strong>{row.count}</strong>{row.detail && ` (${row.detail})`}</li>)}
        {goals && <li>Newly unlinked goals: <strong>{goals.length}</strong>{goals.length > 0 && ` (${goals.slice(0, 3).map((g) => g.issueKey).join(', ')})`}</li>}
      </ul>
    </div>
  );
}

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
          <Loop />
          <button
            type="button"
            className="ws-drift-btn"
            onClick={() => document.querySelector('.ws-rule')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
          >
            Rehearse a rule
          </button>
        </div>
        <Digest digest={r.weeklyDigest} unlinked={r.unlinked} />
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
        {countedLine(drift.counted) && <span className="ws-drift-note">{countedLine(drift.counted)}</span>}
        {drift.waitingForGraph > 0 && (
          <span className="ws-drift-note">
            {drift.waitingForGraph} waiting for team or goal when opened.
          </span>
        )}
      </div>
      <div className="ws-drift-right">
        <Loop />
        {drift.total > 0 && (
          <button type="button" className="ws-drift-btn" onClick={rehearseThese} data-testid="rehearse-drift-btn">
            Rehearse a fix for this week&apos;s drift
          </button>
        )}
      </div>
      <Digest digest={r.weeklyDigest} unlinked={r.unlinked} />
    </div>
  );
}
