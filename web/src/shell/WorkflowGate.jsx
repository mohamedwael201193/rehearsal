/* Optional Jira workflow gate: how an admin attaches "Rehearsal spending policy gate" to a transition. */
export default function WorkflowGate({ r }) {
  const gate = r.workflowGate;
  const rule = gate?.activeRule;
  const published = Boolean(gate?.hasActiveRule);
  return (
    <section className="fs-card fs-gate" aria-labelledby="fs-gate-title" data-testid="workflow-gate">
      <header className="fs-card-head">
        <h2 id="fs-gate-title">Workflow Gate (Optional)</h2>
        <span className={'fs-chip fs-gate-chip ' + (published ? 'is-armed' : 'is-idle')} data-testid="workflow-gate-status">
          {published ? 'Rule published' : 'Waiting for a published rule'}
        </span>
      </header>
      <p className="fs-gate-lead">
        Turn the rehearsed rule into an enforcement point. A Jira administrator can add
        <strong> Rehearsal spending policy gate</strong> as a validator on any company-managed workflow transition,
        such as <em>Approve</em>. Nothing changes until an administrator adds it.
      </p>
      <div className="fs-gate-rule" data-testid="workflow-gate-rule">
        <span className="fs-gate-label">Enforces</span>
        {published ? (
          <span>
            The active published rule{rule?.firstSentence ? <> starting <q>{rule.firstSentence}</q></> : null}
            {rule?.projectKey ? <> in project <code>{rule.projectKey}</code></> : null}
            {rule?.digest ? <> · receipt <code>{String(rule.digest).slice(0, 10)}</code></> : null}
          </span>
        ) : (
          <span>No rule is published yet. Until a rule is published to Confluence, the gate lets every transition through.</span>
        )}
      </div>
      <ol className="fs-gate-steps">
        <li>Open <strong>Project settings → Workflows</strong> and edit the workflow (company-managed projects).</li>
        <li>Select the transition to guard, for example <strong>Approve</strong>, and open <strong>Validators</strong>.</li>
        <li>Choose <strong>Add validator → Rehearsal spending policy gate</strong>, then update the workflow.</li>
      </ol>
      <dl className="fs-gate-rules">
        <div><dt>Blocks</dt><dd>Requests the published rule refuses, sends to VP approval, or sends to Finance review.</dd></div>
        <div><dt>Lets through</dt><dd>Auto-approved requests, and requests whose answer depends on team or goal data, which the gate does not read.</dd></div>
        <div><dt>Bypass</dt><dd>Add the label <code>rehearsal-approved</code> (or <code>finance-approved</code>) after a person approves the request.</dd></div>
      </dl>
      <p className="fs-note">The gate runs as the app inside Atlassian, never reads Teamwork Graph, and uses no external service. A blocked transition shows the matched sentence and a short receipt.</p>
    </section>
  );
}
