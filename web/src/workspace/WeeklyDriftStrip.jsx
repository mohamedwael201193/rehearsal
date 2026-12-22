import { money } from './model.js';
import { countedLine, digestRows } from './cw33.js';

function Digest({ digest, unlinked, drift }) {
  const rows = digestRows(digest);
  const goals = unlinked?.checked ? unlinked.unlinked ?? [] : null;
  const counted = countedLine(drift?.counted);
  return (
    <div className="ws-guard-details" data-testid="weekly-digest">
      <p className="ws-guard-week">
        <strong>{drift.total} {drift.total === 1 ? 'request' : 'requests'} this week</strong>
        {drift.differs > 0 ? `, ${drift.differs} drifted from your rule` : ', none drifted from your rule'}
      </p>
      {digest?.sample && <p className="ws-guard-note">Sample data: 48 invented requests.</p>}
      {!rows.length && digest?.message && <p className="ws-guard-note">{digest.message}</p>}
      <dl className="ws-guard-grid">
        {rows.map((row) => (
          <div key={row.id} className="ws-guard-item">
            <dt>{row.label}</dt>
            <dd><strong>{row.count}</strong>{row.detail && <span> · {row.detail}</span>}</dd>
          </div>
        ))}
        {goals && (
          <div className="ws-guard-item">
            <dt>Newly unlinked goals</dt>
            <dd><strong>{goals.length}</strong>{goals.length > 0 && <span> · {goals.slice(0, 3).map((g) => g.issueKey).join(', ')}</span>}</dd>
          </div>
        )}
        {drift.waitingForGraph > 0 && (
          <div className="ws-guard-item">
            <dt>Waiting for team or goal</dt>
            <dd><strong>{drift.waitingForGraph}</strong></dd>
          </div>
        )}
      </dl>
      {counted && <p className="ws-guard-note">{counted}</p>}
    </div>
  );
}

const isSample = (r) => Boolean(
  r.mode !== 'forge' || r.jiraFallback || r.weeklyDigest?.digest?.sample || r.weeklyDrift?.sample
  || r.run?.mode === 'ledger' || r.run?.source === 'DEMO_LEDGER',
);

function exceptionCount(r) {
  const exceptions = r.weeklyDigest?.digest?.exceptions;
  return Array.isArray(exceptions) ? exceptions.length : r.weeklyDrift.differs;
}

/* What the weekly guard tile says. Null when there is no weekly data. */
export function weekSummary(r) {
  const drift = r.weeklyDrift;
  if (!drift) return null;
  if (!drift.hasActiveRule) return { figure: 'No rule published yet', line: 'Publish a rule to watch it' };
  const count = exceptionCount(r);
  const cash = Number(drift.dollarsAtRisk) > 0 ? money(drift.dollarsAtRisk) : '';
  const when = isSample(r) ? 'Sample week' : 'Live, this week';
  return {
    figure: `${count} ${count === 1 ? 'exception' : 'exceptions'}`,
    line: cash ? `${cash}, ${when.toLowerCase()}` : when,
  };
}

/* The weekly guard's detail, under its summary tile. */
export default function WeeklyDriftPanel({ r, onRehearseFix }) {
  const drift = r.weeklyDrift;
  if (!drift) return null;

  if (!drift.hasActiveRule) {
    return (
      <div className="ws-guard" data-testid="weekly-drift">
        <p className="ws-guard-metric">No published policy yet</p>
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

  const count = exceptionCount(r);
  const exposure = Number(drift.dollarsAtRisk) > 0 ? ` (${money(drift.dollarsAtRisk)})` : '';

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
    <div className="ws-guard" data-testid="weekly-drift">
      <div className="ws-guard-head">
        <h3>Weekly guard{isSample(r) ? ', sample week' : ' · Live'}</h3>
        <p className="ws-guard-metric" data-testid="weekly-guard-metric">
          <strong>{count}</strong> {count === 1 ? 'exception' : 'exceptions'}{exposure}
        </p>
        {drift.total > 0 && (
          <button type="button" className="ws-drift-btn is-primary" onClick={rehearseThese} data-testid="rehearse-drift-btn">
            Rehearse fix
          </button>
        )}
      </div>
      <Digest digest={r.weeklyDigest} unlinked={r.unlinked} drift={drift} />
    </div>
  );
}
