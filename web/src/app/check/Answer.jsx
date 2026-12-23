import { motion } from 'framer-motion';
import { Button, Icon } from '../../ds/index.js';
import { SPRING_UI } from '../../motion/tokens.js';
import { approverOf } from '../../workspace/cw33.js';
import { FACT_WORDS } from '../../workspace/model.js';
import { cash } from './model.js';
import { useApp } from '../context.js';

export default function Answer({ r, request, outcome }) {
  const app = useApp();
  const v = outcome.verdict;
  const who = approverOf(outcome) ?? (v === 'NEEDS_FINANCE' ? r.firstReview : v === 'NEEDS_VP' ? 'VP' : null);
  const missing = outcome.missingFacts.map((f) => (f === 'team_membership' ? 'the team' : FACT_WORDS[f] ?? f)).join(', ');
  const title = v === 'AUTO_APPROVED' ? 'Approved' : v === 'REFUSED' ? 'Refused' : v === 'UNDECIDED' ? 'Undecided' : who;
  const sub = v === 'UNDECIDED' ? `Missing ${missing}` : v === 'AUTO_APPROVED' ? 'Nobody has to sign.' : v === 'REFUSED' ? 'The draft does not allow it.'
    : `${outcome.approversMode === 'any' ? 'Either one' : outcome.approvers?.length > 1 ? 'All of them' : 'They'} must sign before it moves on.`;
  const signers = outcome.approvers ?? (who ? [who] : []);
  const steps = [
    { label: request.requester?.displayName ?? 'Requester', note: cash(request), kind: 'from' },
    ...(v === 'UNDECIDED' ? [{ label: 'A person decides', note: 'a fact is missing', kind: 'open' }] : []),
    ...signers.map((s) => ({ label: s, note: 'signs', kind: 'sign' })),
    { label: v === 'REFUSED' ? 'Stops' : v === 'UNDECIDED' ? 'Waits' : 'Goes ahead', note: '', kind: v === 'REFUSED' ? 'stop' : v === 'UNDECIDED' ? 'open' : 'go' },
  ];
  return (
    <section className="rc-answer" data-dark data-verdict={v} aria-label="Answer">
      <div aria-live="polite">
        <motion.p key={title} className="rc-big" data-testid="rc-answer" initial={{ y: 10 }} animate={{ y: 0 }} transition={SPRING_UI}>{title}</motion.p>
        <p className="rc-sub">{sub}</p>
      </div>
      <ol className="rc-route" aria-label="Approver chain">
        {steps.map((s, i) => (
          <li key={`${i}${s.label}`} data-kind={s.kind}>
            <span><b>{s.kind === 'go' && <Icon name="tick" size={16} />}{s.kind === 'stop' && <Icon name="cross" size={16} />}{s.label}</b>{s.note && <small>{s.note}</small>}</span>
          </li>
        ))}
      </ol>
      {r.requests.some((q) => q.id === request.id) && <Button variant="glass" size="sm" className="rc-explain" onClick={() => app.explain(request.id)}>Explain {request.key}</Button>}
    </section>
  );
}
