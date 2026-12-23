import { useEffect, useState } from 'react';
import Select from '../ui/Select.jsx';
import { FACT_WORDS } from '../workspace/model.js';

const CODES = {
  NO_RULE: 'No rule is published', NO_ISSUE: 'Issue not identified', UNREADABLE: 'Issue could not be read', RULE_UNREAD: 'A sentence of the rule was not understood',
  MISSING_FACT: 'Missing fact', REFUSED: 'Refused by the rule', NO_APPROVAL_NEEDED: 'No approval needed', APPROVED: 'Signed approval',
  APPROVAL_INVALID: 'Approval does not count', APPROVAL_MISSING: 'Waiting for approval', CHECK_FAILED: 'Check failed',
};
const FROM = { live: 'graph read live', signed: 'graph facts signed earlier', none: 'no graph facts' };

const detail = (d) => [CODES[d.code] ?? d.code, d.missingFacts?.map((f) => FACT_WORDS[f] ?? f).join(', '), d.problems?.[0], FROM[d.factsFrom]].filter(Boolean).join(' · ');

/* Who approves for each role the rule names: one Atlassian team each, chosen by an administrator. */
function Approvers({ r, gate }) {
  const saved = Object.fromEntries(gate.roles.map((x) => [x.key, x.teamId ?? '']));
  const [teams, setTeams] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => { setTeams(saved); }, [JSON.stringify(saved)]);
  const changed = JSON.stringify(teams) !== JSON.stringify(saved);
  const save = async () => {
    setBusy(true);
    const response = await r.bridge.saveApprovers({ teams });
    setNote(response.ok ? 'Saved. Approvals signed for another team no longer count.' : response.error.message);
    if (response.ok) await r.refreshGate();
    setBusy(false);
  };
  return (
    <div className="fs-gate-part ws" data-testid="gate-approvers">
      <h3>Who approves</h3>
      <p className="fs-note">Only current members of the chosen Atlassian team can sign for a role. Nobody can approve a request they made.</p>
      <div className="fs-gate-roles">
        {gate.roles.map((role) => (gate.canManage ? (
          <label key={role.key} className="ws-field">
            {role.name}
            <Select ariaLabel={`Team that approves for ${role.name}`} value={teams[role.key] ?? ''} disabled={busy} placeholder="Choose a team"
              options={[{ value: '', label: 'No team' }, ...(role.teamId && !gate.teams?.some((t) => t.id === role.teamId) ? [{ value: role.teamId, label: role.teamName }] : []),
                ...(gate.teams ?? []).map((t) => ({ value: t.id, label: t.displayName }))]}
              onChange={(v) => { setTeams({ ...teams, [role.key]: v }); setNote(''); }} />
            {!teams[role.key] && <span className="fs-gate-hint" data-testid="no-team-hint">Nobody can approve as {role.name} until you choose a team.</span>}
          </label>
        ) : <p key={role.key} className="fs-note"><strong>{role.name}</strong>: {role.teamName ?? 'no team chosen, so nobody can sign'}</p>))}
      </div>
      {gate.canManage && <button type="button" className="ws-button" disabled={busy || !changed} onClick={save}>Save approvers</button>}
      {note && <p className="fs-note" role="status">{note}</p>}
    </div>
  );
}

/* Jira workflow gate: how an administrator adds it, who approves, and what it decided lately. */
export default function WorkflowGate({ r }) {
  const gate = r.workflowGate;
  const rule = gate?.activeRule;
  const published = Boolean(gate?.hasActiveRule);
  return (
    <section className="fs-card fs-gate" aria-labelledby="fs-gate-title" data-testid="workflow-gate">
      <header className="fs-card-head">
        <h2 id="fs-gate-title">Approval gate</h2>
        <span className={'fs-chip fs-gate-chip ' + (published ? 'is-armed' : 'is-idle')} data-testid="workflow-gate-status">
          {published ? 'Rule published' : 'Waiting for a published rule'}
        </span>
      </header>
      <p className="fs-gate-lead">
        A Jira administrator can add <strong>Rehearsal spending policy gate</strong> as a validator on a company-managed workflow
        transition, such as <em>Approve</em>. The transition then goes through only when the published rule allows it.
      </p>
      <div className="fs-gate-rule" data-testid="workflow-gate-rule">
        <span className="fs-gate-label">Enforces</span>
        {published ? (
          <span>
            The active published rule{rule?.firstSentence ? <> starting <q>{rule.firstSentence}</q></> : null}
            {rule?.projectKey ? <> in project <code>{rule.projectKey}</code></> : null}
            {rule?.sampleBacked ? <> · rehearsed on invented requests only</> : null}
            {rule?.digest ? <> · digest <code>{String(rule.digest).slice(0, 10)}</code></> : null}
          </span>
        ) : (
          <span>No rule is published yet. A gated transition stays blocked until a rule is published to Confluence.</span>
        )}
      </div>
      <dl className="fs-gate-rules">
        <div><dt>Lets through</dt><dd>Requests the rule approves by itself, and requests with a signed approval from everyone the rule names.</dd></div>
        <div><dt>Blocks</dt><dd>Everything else: refused requests, missing approvals, missing facts, and any check that could not finish.</dd></div>
        <div><dt>What counts as approval</dt><dd>A signature given in Rule check on the issue. It covers one issue, its amount, description and comments, and one rule. Labels and comments do not count.</dd></div>
      </dl>
      {published && gate.roles?.length > 0 && <Approvers r={r} gate={gate} />}
      {gate?.decisions?.length > 0 && (
        <div className="fs-gate-part" data-testid="gate-decisions">
          <h3>Latest decisions</h3>
          <table className="fs-table fs-gate-log">
            <thead><tr><th scope="col">Issue</th><th scope="col">Answer</th><th scope="col">Why</th><th scope="col">When</th></tr></thead>
            <tbody>
              {gate.decisions.map((d) => (
                <tr key={`${d.issueKey}-${d.at}`}>
                  <th scope="row">{d.issueKey}</th><td>{d.allowed ? 'Let through' : 'Blocked'}</td><td>{detail(d)}</td><td>{d.at ? new Date(d.at).toLocaleString() : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <details className="fs-gate-how">
        <summary>How to add the gate</summary>
        <ol className="fs-gate-steps">
          <li>Open <strong>Project settings → Workflows</strong> and edit the workflow (company-managed projects).</li>
          <li>Select the transition to guard, for example <strong>Approve</strong>, and open <strong>Validators</strong>.</li>
          <li>Choose <strong>Add validator → Rehearsal spending policy gate</strong>, then update the workflow.</li>
        </ol>
      </details>
      <p className="fs-note">Team and goal facts come from Teamwork Graph, read as the person moving the issue. The gate calls no language model and no outside service.</p>
    </section>
  );
}
