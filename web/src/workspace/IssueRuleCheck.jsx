import { useEffect, useState } from 'react';
import ApprovalPanel from './ApprovalPanel.jsx';
import { Icon } from '../ds/index.js';
import '../app/setup/issue.css';
import { approverOf, fxLine, periodLine } from './cw33.js';
import { fxNote } from '../../../src/engine/fx.js';
import { FACT_WORDS, howToAdd, valueWords } from './model.js';

const VERDICT_LABELS = {
  AUTO_APPROVED: 'Auto-approved',
  NEEDS_FINANCE: 'Needs Finance approval',
  NEEDS_VP: 'Needs VP approval',
  REFUSED: 'Refused',
  UNDECIDED: 'Undecided',
};

const COMPARISON_LABELS = {
  MATCHES: 'Matches the rule',
  DIFFERS: 'Decided differently',
  PENDING_HUMAN: 'Waiting for decision',
  UNDECIDED: 'Missing facts',
};

/* Icon and shape for each answer, so it never rests on colour. */
const LOOK = {
  AUTO_APPROVED: ['tick', 'ok'], NEEDS_FINANCE: ['user', 'person'], NEEDS_VP: ['user', 'person'],
  REFUSED: ['cross', 'no'], UNDECIDED: ['question', 'open'],
};

export default function IssueRuleCheck({ bridge, issueKey }) {
  const [state, setState] = useState({ loading: true, data: null, error: null });

  useEffect(() => {
    let live = true;
    bridge.getIssueCheck({ issueKey }).then((res) => {
      if (!live) return;
      if (res.ok) setState({ loading: false, data: res.data, error: null });
      else setState({ loading: false, data: null, error: res.error?.message || 'Could not check this issue.' });
    });
    return () => { live = false; };
  }, [bridge, issueKey]);

  if (state.loading) {
    return <div className="ip"><p role="status">Checking against published spending rule…</p></div>;
  }
  if (state.error) {
    return <div className="ip" role="alert"><p>{state.error}</p></div>;
  }
  const d = state.data;
  if (!d?.hasActiveRule) {
    return (
      <div className="ip">
        <p className="ip-title">No spending rule published yet.</p>
        <p className="ip-muted">Open Rehearsal from the Apps menu to rehearse and publish a policy receipt.</p>
      </div>
    );
  }

  const [icon, kind] = LOOK[d.verdict] ?? LOOK.UNDECIDED;
  return (
    <div className="ip" data-testid="issue-rule-check">
      <div className={`ip-answer is-${kind}`}>
        <Icon name={icon} size={24} />
        <div>
          <h2>{approverOf(d) ? `Needs ${approverOf(d)} approval` : VERDICT_LABELS[d.verdict] ?? d.verdict}</h2>
          <p>{COMPARISON_LABELS[d.comparison] ?? d.comparison}</p>
        </div>
      </div>
      {d.decidingSentence && (
        <blockquote className="ip-clause">“{d.decidingSentence}”</blockquote>
      )}
      <div className="ip-facts">
        {valueWords(d) !== 'No amount' && <p className="ip-value">Request: {valueWords(d)}</p>}
        {d.periodSpend && <p>{periodLine(d.periodSpend)}</p>}
        {d.fx && <p>{fxLine(d.fx)}. {fxNote([d.fx])}</p>}
        {d.missingFacts?.length > 0 && (
          <p className="ip-strong">Missing: {d.missingFacts.map((f) => FACT_WORDS[f] ?? f).join(', ')}. {howToAdd(d.missingFacts)}</p>
        )}
        {d.humanOutcome && (
          <p>Human decision: {VERDICT_LABELS[d.humanOutcome] ?? d.humanOutcome}</p>
        )}
      </div>
      <ApprovalPanel bridge={bridge} issueKey={d.issueKey ?? issueKey} />
    </div>
  );
}
