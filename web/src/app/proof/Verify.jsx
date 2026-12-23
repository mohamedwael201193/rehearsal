import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Button, Icon } from '../../ds/index.js';
import { SPRING_UI } from '../../motion/tokens.js';
import { compilePolicy } from '../../../../src/engine/policy-compiler.js';
import { verifyReceipt } from '../../../../src/engine/receipt.js';
import { digestLines } from '../../printer/receiptModel.js';
import { money, plural } from '../../workspace/model.js';

/* Each edit changes exactly one thing, either in the receipt or in the data it claims to describe. */
function edits(receipt, r) {
  const s = receipt.summaryCounts;
  const first = [...r.requests].filter((q) => Number.isFinite(q.amount)).sort((a, b) => String(a.id).localeCompare(String(b.id)))[0];
  const person = r.requests.find((q) => q.teams?.length);
  return [
    { id: 'changed', label: 'Change the count of changed answers', was: String(s.flipped), now: String(s.flipped + 1),
      receipt: { ...receipt, summaryCounts: { ...s, flipped: s.flipped + 1 } } },
    first && { id: 'amount', label: `Raise the amount of ${first.key} by $1`, was: money(first.amount), now: money(first.amount + 1),
      requests: r.requests.map((q) => (q === first ? { ...q, amount: q.amount + 1 } : q)) },
    person && { id: 'team', label: `Move ${person.requester?.displayName ?? 'one requester'} to another team`, was: person.teams.join(', '), now: 'Another team',
      requests: r.requests.map((q) => (q === person ? { ...q, teams: ['Another team'] } : q)) },
    { id: 'rule', label: 'Add a sentence to the rule', was: 'Rule as printed', now: 'Gift cards are refused.',
      receipt: { ...receipt, policyDraft: `${receipt.policyDraft}\nGift cards are refused.` } },
  ].filter(Boolean);
}

function Result({ ok, title, failures }) {
  return (
    <motion.div key={ok ? 'ok' : 'bad'} className="pf-result" data-ok={ok} initial={{ scale: 0.98 }} animate={{ scale: 1 }} transition={SPRING_UI}>
      <span className="pf-seal" aria-hidden="true"><Icon name={ok ? 'tick' : 'cross'} size={28} /></span>
      <div>
        <strong>{title}</strong>
        {failures?.length > 0 && <ul>{failures.map((f) => <li key={f}><code>{f}</code></li>)}</ul>}
      </div>
    </motion.div>
  );
}

export default function Verify({ r }) {
  const ready = !r.overlayActive && r.result.summary.total > 0;
  const receipt = ready ? r.receipt : null;
  const [edit, setEdit] = useState(null);
  const [pasted, setPasted] = useState('');
  const list = useMemo(() => (receipt ? edits(receipt, r) : []), [receipt, r.requests]);
  const chosen = list.find((e) => e.id === edit);
  const check = (candidate, requests = r.requests) => verifyReceipt(candidate, { ast: r.ast, requests, announcementTeam: r.announcementTeam });
  const outcome = useMemo(() => (receipt ? check(chosen?.receipt ?? receipt, chosen?.requests ?? r.requests) : null), [receipt, chosen, r.ast, r.requests]);

  const pastedResult = useMemo(() => {
    const text = pasted.trim();
    if (!text || !receipt) return null;
    const digest = text.replace(/\s+/g, '').toLowerCase();
    if (/^[0-9a-f]{64}$/.test(digest)) {
      const same = digest === receipt.contentHash;
      return { ok: same, title: same ? 'This digest matches the draft and requests on screen' : 'This digest does not match the draft and requests on screen' };
    }
    try {
      const value = JSON.parse(text);
      const found = check(value?.receipt ?? value);
      return { ok: found.valid, title: found.valid ? 'The pasted receipt holds' : 'The pasted receipt fails the check', failures: found.failures };
    } catch {
      return { ok: false, title: 'This is not a receipt or a 64 character digest' };
    }
  }, [pasted, receipt, r.ast, r.requests]);

  if (!receipt) return <p className="pf-muted">{r.overlayActive ? 'Turn off the sample goal links first. A receipt is never checked against them.' : 'There are no requests to check yet.'}</p>;

  return (
    <div className="pf-verify">
      <section className="pf-panel" aria-labelledby="pf-verify-title">
        <h2 id="pf-verify-title">Check this receipt</h2>
        <p className="pf-muted">The check runs the replay again in this browser over {plural(r.requests.length, 'request')} and compares every part.</p>
        <div aria-live="polite">
          <Result ok={outcome.valid} title={outcome.valid ? 'The receipt holds' : `The check fails: ${plural(outcome.failures.length, 'part')} no longer ${outcome.failures.length === 1 ? 'matches' : 'match'}`} failures={outcome.failures} />
        </div>
        <code className="pf-digest">{digestLines(receipt.contentHash).map((line) => <span key={line}>{line}</span>)}</code>
      </section>

      <section className="pf-panel" aria-labelledby="pf-tamper-title">
        <h2 id="pf-tamper-title">Try to cheat it</h2>
        <div className="pf-edits" role="group" aria-label="Change one thing">
          {list.map((e) => (
            <button key={e.id} type="button" aria-pressed={edit === e.id} onClick={() => setEdit(edit === e.id ? null : e.id)}>
              <b>{e.label}</b><span>{edit === e.id ? <><s>{e.was}</s> {e.now}</> : e.was}</span>
            </button>
          ))}
        </div>
        <Button onClick={() => setEdit(null)} disabled={!edit}>Restore the receipt</Button>
      </section>

      <section className="pf-panel pf-paste" aria-labelledby="pf-paste-title">
        <h2 id="pf-paste-title">Compare one you kept</h2>
        <label>
          <span className="pf-muted">Paste a receipt file (JSON) or its digest.</span>
          <textarea rows={3} value={pasted} onChange={(e) => setPasted(e.target.value)} spellCheck={false} />
        </label>
        <div aria-live="polite">{pastedResult && <Result {...pastedResult} />}</div>
      </section>
    </div>
  );
}
