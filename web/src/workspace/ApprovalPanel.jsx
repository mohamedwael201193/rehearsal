import { useEffect, useState } from 'react';
import { valueWords, FACT_WORDS } from './model.js';
import { Button, Icon } from '../ds/index.js';
import '../app/setup/issue.css';

const when = (at) => new Date(at).toLocaleString();
const either = (names, mode) => names.join(mode === 'any' ? ' or ' : ' and ');

/* Signed approvals of one issue. The server decides who may sign; this panel only shows its answer. */
export default function ApprovalPanel({ bridge, issueKey }) {
  const [state, setState] = useState(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(true);
  const [problem, setProblem] = useState('');

  const send = async (name, input = {}) => {
    setBusy(true);
    setProblem('');
    const response = await bridge[name]({ issueKey, ...input });
    setBusy(false);
    setAsking(false);
    if (response.ok) setState(response.data);
    else setProblem(response.error?.message || 'The approval could not be read.');
    // What was on screen is out of date, so read it again before anything is signed.
    if (response.error?.code === 'CONFLICT') bridge.getApprovalState({ issueKey }).then((next) => next.ok && setState(next.data));
  };
  useEffect(() => { send('getApprovalState'); }, [bridge, issueKey]);

  const s = state;
  const missing = s?.needs?.missing ?? [];
  const names = s?.needs?.names ?? [];
  const signed = (name) => s.receipts.some((x) => x.valid && x.role === name);
  return (
    <section className="ip-approval" aria-labelledby="ip-approval-title" data-testid="approval-panel">
      <h3 id="ip-approval-title" className="ip-title">Approval</h3>
      {!s && busy && <p className="ip-muted" role="status">Reading approvals…</p>}
      {names.length > 0 && (
        <ul className="ip-route" aria-label="Approvers">
          {names.map((name) => (
            <li key={name} className={signed(name) ? 'is-signed' : undefined}>
              <Icon name={signed(name) ? 'tick' : 'user'} size={18} />
              <b>{name}</b>
              <span>{signed(name) ? 'Signed' : missing.includes(name) ? 'Not signed' : 'Not needed'}</span>
            </li>
          ))}
        </ul>
      )}
      {s && s.receipts.length > 0 && (
        <ul className="ip-receipts">
          {s.receipts.map((x) => (
            <li key={x.id} className={x.valid ? 'is-valid' : 'is-void'}>
              <p><strong>{x.valid ? `Signed for ${x.role}` : `${x.role ?? 'Approval'}: no longer counts`}</strong></p>
              <p className="ip-muted">{valueWords(x)} · {x.issuedAt ? when(x.issuedAt) : 'no date'} · <code>{x.id}</code></p>
              {!x.valid && <p>Reason: {x.failures.join('; ')}.</p>}
              {x.valid && x.expiresAt && <p className="ip-muted">Valid until {when(x.expiresAt)}, while the request and the rule stay as they are.</p>}
              {x.mine && <Button size="sm" disabled={busy} onClick={() => send('withdrawApproval', { id: x.id })}>Withdraw</Button>}
            </li>
          ))}
        </ul>
      )}
      <div className="ip-facts" aria-live="polite">
        {s && missing.length > 0 && <p className="ip-strong">Still needed: {either(missing, s.needs.mode)}.</p>}
        {s?.assumed?.length > 0 && missing.length > 0 && <p>Someone who approves has to confirm that “{s.assumed[0]}” does not apply.</p>}
        {s?.verdict === 'UNDECIDED' && s.missingFacts.length > 0 && <p>Missing: {s.missingFacts.map((f) => FACT_WORDS[f] ?? f).join(', ')}.</p>}
        {s?.why && <p data-testid="approval-why">{s.why}</p>}
      </div>
      {s?.canSign && !asking && (
        <Button variant="primary" className="ip-sign" disabled={busy} onClick={() => setAsking(true)}>Approve for {s.roles.join(' and ')}</Button>
      )}
      {s?.canSign && asking && (
        <div className="ip-confirm">
          <p>You approve {issueKey} at {valueWords(s.seen)}. If the amount, the description, a comment, another fact or the rule changes, this approval stops counting. That includes a new comment.</p>
          <Button variant="primary" className="ip-sign" disabled={busy} onClick={() => send('approveRequest', { confirm: true, seen: s.seen })}>Sign approval</Button>
          <Button variant="ghost" disabled={busy} onClick={() => setAsking(false)}>Cancel</Button>
        </div>
      )}
      {problem && <p className="ip-strong" role="alert">{problem}</p>}
    </section>
  );
}
