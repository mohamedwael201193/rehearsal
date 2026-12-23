import { Button, Drawer, Notice } from '../../ds/index.js';
import { money } from '../../workspace/model.js';
import { digestRows } from '../../workspace/cw33.js';

const isSample = (r) => Boolean(
  r.mode !== 'forge' || r.jiraFallback || r.weeklyDigest?.digest?.sample || r.weeklyDrift?.sample
  || r.run?.mode === 'ledger' || r.run?.source === 'DEMO_LEDGER',
);

function Body({ r, onClose }) {
  const drift = r.weeklyDrift;
  if (!drift) return null;
  if (!drift.hasActiveRule) {
    return (
      <div data-testid="weekly-drift">
        <Notice title="No published policy yet">Publish a rule to watch it.</Notice>
        <p><Button onClick={onClose}>Rehearse a rule</Button></p>
      </div>
    );
  }
  const exceptions = r.weeklyDigest?.digest?.exceptions;
  const count = Array.isArray(exceptions) ? exceptions.length : drift.differs;
  const rows = digestRows(r.weeklyDigest);
  const goals = r.unlinked?.checked ? r.unlinked.unlinked ?? [] : null;
  const rehearseThese = () => {
    if (r.mode === 'forge' && drift.issueKeys?.length) r.loadFromJira(drift.issueKeys);
    else if (drift.records?.length) {
      const differs = drift.records.filter((x) => x.comparison === 'DIFFERS');
      const target = (differs.length ? differs : drift.records).slice().sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0))[0];
      const match = r.requests.find((q) => (q.key || q.id) === target.issueKey);
      if (match) { onClose(match.id); return; }
    }
    onClose();
  };
  return (
    <div data-testid="weekly-drift">
      <p className="rh-guard-metric" data-testid="weekly-guard-metric">
        <strong>{count}</strong> {count === 1 ? 'exception' : 'exceptions'}{Number(drift.dollarsAtRisk) > 0 && ` (${money(drift.dollarsAtRisk)})`}
      </p>
      <div data-testid="weekly-digest">
        <p><b>{drift.total} {drift.total === 1 ? 'request' : 'requests'} this week</b>{drift.differs > 0 ? `, ${drift.differs} drifted from your rule` : ', none drifted from your rule'}</p>
        {r.weeklyDigest?.digest?.sample && <p className="rh-small">Sample data: 48 invented requests.</p>}
        {!rows.length && r.weeklyDigest?.message && <p className="rh-small">{r.weeklyDigest.message}</p>}
        <dl className="rh-guard">
          {rows.map((row) => <div key={row.id}><dt>{row.label}</dt><dd><b>{row.count}</b>{row.detail && ` · ${row.detail}`}</dd></div>)}
          {goals && <div><dt>Newly unlinked goals</dt><dd><b>{goals.length}</b>{goals.length > 0 && ` · ${goals.slice(0, 3).map((g) => g.issueKey).join(', ')}`}</dd></div>}
          {drift.waitingForGraph > 0 && <div><dt>Waiting for team or goal</dt><dd><b>{drift.waitingForGraph}</b></dd></div>}
        </dl>
      </div>
      {drift.total > 0 && <Button variant="primary" onClick={rehearseThese} data-testid="rehearse-drift-btn">Rehearse a fix</Button>}
    </div>
  );
}

export default function GuardDrawer({ r, open, onClose }) {
  return (
    <Drawer open={open} onClose={() => onClose()} title="Weekly guard" subtitle={isSample(r) ? 'Sample week' : 'Live, this week'}>
      <Body r={r} onClose={onClose} />
    </Drawer>
  );
}
