import { useEffect, useState } from 'react';
import ApprovalPanel from './ApprovalPanel.jsx';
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
    return <div className="ws-issue-check"><p>Checking against published spending rule…</p></div>;
  }
  if (state.error) {
    return <div className="ws-issue-check" role="alert"><p>{state.error}</p></div>;
  }
  const d = state.data;
  if (!d?.hasActiveRule) {
    return (
      <div className="ws-issue-check">
        <p className="ws-ic-title">No spending rule published yet.</p>
        <p className="ws-ic-sub">Open Rehearsal from the Apps menu to rehearse and publish a policy receipt.</p>
      </div>
    );
  }

  return (
    <div className="ws-issue-check" data-testid="issue-rule-check">
      <div className="ws-ic-row">
        <span className={`ws-ic-verdict is-${(d.verdict || 'UNDECIDED').toLowerCase()}`}>
          {approverOf(d) ? `Needs ${approverOf(d)} approval` : VERDICT_LABELS[d.verdict] ?? d.verdict}
        </span>
        <span className={`ws-ic-status is-${(d.comparison || 'UNDECIDED').toLowerCase()}`}>
          {COMPARISON_LABELS[d.comparison] ?? d.comparison}
        </span>
      </div>
      {valueWords(d) !== 'No amount' && <p className="ws-ic-sub">Request: {valueWords(d)}</p>}
      {d.periodSpend && <p className="ws-ic-sub">{periodLine(d.periodSpend)}</p>}
      {d.fx && <p className="ws-ic-sub">{fxLine(d.fx)}. {fxNote([d.fx])}</p>}
      {d.decidingSentence && (
        <p className="ws-ic-clause">“{d.decidingSentence}”</p>
      )}
      {d.missingFacts?.length > 0 && (
        <p className="ws-ic-sub">Missing: {d.missingFacts.map((f) => FACT_WORDS[f] ?? f).join(', ')}. {howToAdd(d.missingFacts)}</p>
      )}
      {d.humanOutcome && (
        <p className="ws-ic-sub">Human decision: {VERDICT_LABELS[d.humanOutcome] ?? d.humanOutcome}</p>
      )}
      <ApprovalPanel bridge={bridge} issueKey={d.issueKey ?? issueKey} />
    </div>
  );
}
