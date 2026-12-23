import { useEffect, useState } from 'react';
import { valueWords, FACT_WORDS } from './model.js';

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
  return (
    <section className="ws-approval" aria-labelledby="ws-approval-title" data-testid="approval-panel">
      <h3 id="ws-approval-title" className="ws-ic-title">Approval</h3>
      {!s && busy && <p className="ws-ic-sub">Reading approvals…</p>}
      {s && s.receipts.length > 0 && (
        <ul className="ws-ap-list">
          {s.receipts.map((x) => (
            <li key={x.id} className={x.valid ? 'is-valid' : 'is-void'}>
              <p><strong>{x.valid ? `Signed for ${x.role}` : `${x.role ?? 'Approval'}: no longer counts`}</strong></p>
              <p className="ws-ic-sub">{valueWords(x)} · {x.issuedAt ? when(x.issuedAt) : 'no date'} · <code>{x.id}</code></p>
              {!x.valid && <p className="ws-ic-sub">Reason: {x.failures.join('; ')}.</p>}
              {x.valid && x.expiresAt && <p className="ws-ic-sub">Valid until {when(x.expiresAt)}, while the request and the rule stay as they are.</p>}
              {x.mine && <button type="button" className="ws-ap-link" disabled={busy} onClick={() => send('withdrawApproval', { id: x.id })}>Withdraw</button>}
            </li>
          ))}
        </ul>
      )}
      {s && missing.length > 0 && <p className="ws-ic-sub">Still needed: {either(missing, s.needs.mode)}.</p>}
      {s?.assumed?.length > 0 && missing.length > 0 && <p className="ws-ic-sub">Someone who approves has to confirm that “{s.assumed[0]}” does not apply.</p>}
      {s?.verdict === 'UNDECIDED' && s.missingFacts.length > 0 && <p className="ws-ic-sub">Missing: {s.missingFacts.map((f) => FACT_WORDS[f] ?? f).join(', ')}.</p>}
      {s?.why && <p className="ws-ic-sub" data-testid="approval-why">{s.why}</p>}
      {s?.canSign && !asking && (
        <button type="button" className="ws-ap-button" disabled={busy} onClick={() => setAsking(true)}>Approve for {s.roles.join(' and ')}</button>
      )}
      {s?.canSign && asking && (
        <div className="ws-ap-confirm">
          <p>You approve {issueKey} at {valueWords(s.seen)}. If the amount, the description, a comment, another fact or the rule changes, this approval stops counting. That includes a new comment.</p>
          <button type="button" className="ws-ap-button" disabled={busy} onClick={() => send('approveRequest', { confirm: true, seen: s.seen })}>Sign approval</button>
          <button type="button" className="ws-ap-link" disabled={busy} onClick={() => setAsking(false)}>Cancel</button>
        </div>
      )}
      {problem && <p className="ws-ic-sub" role="alert">{problem}</p>}
    </section>
  );
}
