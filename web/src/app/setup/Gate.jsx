import { useEffect, useState } from 'react';
import { Button, Card, Chip, Icon, Select } from '../../ds/index.js';
import { FACT_WORDS } from '../../workspace/model.js';

const CODES = {
  NO_RULE: 'No rule is published', NO_ISSUE: 'Issue not identified', UNREADABLE: 'Issue could not be read', RULE_UNREAD: 'A sentence of the rule was not understood',
  MISSING_FACT: 'Missing fact', REFUSED: 'Refused by the rule', NO_APPROVAL_NEEDED: 'No approval needed', APPROVED: 'Signed approval',
  APPROVAL_INVALID: 'Approval does not count', APPROVAL_MISSING: 'Waiting for approval', CHECK_FAILED: 'Check failed',
};
const FROM = { live: 'graph read live', signed: 'graph facts signed earlier', none: 'no graph facts' };

const detail = (d) => [CODES[d.code] ?? d.code, d.missingFacts?.map((f) => FACT_WORDS[f] ?? f).join(', '), d.problems?.[0], FROM[d.factsFrom]].filter(Boolean).join(' · ');

/* A request tries to move, the gate reads the rule, and only one of two things happens. */
function Flow() {
  return (
    <ol className="su-flow" aria-label="How the gate decides">
      <li><span className="su-flow-title">A request is moved</span><span>For example with the Approve transition.</span></li>
      <li className="is-gate"><span className="su-flow-title">Rehearsal gate</span><span>Checks the published rule and the signatures.</span></li>
      <li className="su-flow-ends">
        <div className="is-pass"><span className="su-flow-title"><Icon name="tick" size={18} />Allowed</span><span>The rule approves it by itself, or everyone the rule names has signed.</span></div>
        <div className="is-stop"><span className="su-flow-title"><Icon name="cross" size={18} />Blocked</span><span>Refused, not signed, a missing fact, or a check that could not finish.</span></div>
      </li>
    </ol>
  );
}

/* The hosted page cannot run a gate, so it shows what was recorded on our own Jira test site. */
function Recorded() {
  return (
    <Card aria-labelledby="su-recorded-title" data-testid="gate-recorded">
      <header className="su-head">
        <h2 id="su-recorded-title">Seen on our own Jira test site</h2>
        <Chip tone="cobalt">Recorded 23 December 2026</Chip>
      </header>
      <ol className="su-seen">
        <li><b><Icon name="cross" size={18} />Blocked</b><span>A $900 request without a signature. Jira said: “Blocked by Rehearsal. Needs Finance approval: Purchases over $500 need Finance approval.”</span></li>
        <li><b><Icon name="user" size={18} />Signed</b><span>For a Finance team member, through a temporary test hook that called the app’s own signing code.</span></li>
        <li><b><Icon name="tick" size={18} />Allowed</b><span>A request signed that way was allowed to move.</span></li>
      </ol>
      <p className="su-muted">A person has not yet pressed Sign in Jira: the test site has one member, who made the requests.</p>
    </Card>
  );
}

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
    <div className="su-part" data-testid="gate-approvers">
      <h3>Who approves</h3>
      <p className="su-muted">Only current members of the chosen Atlassian team can sign for a role. Nobody can approve a request they made.</p>
      <div className="su-roles">
        {gate.roles.map((role) => (gate.canManage ? (
          <div key={role.key} className="su-field">
            <span>{role.name}</span>
            <Select ariaLabel={`Team that approves for ${role.name}`} value={teams[role.key] ?? ''} disabled={busy} placeholder="Choose a team"
              options={[{ value: '', label: 'No team' }, ...(role.teamId && !gate.teams?.some((t) => t.id === role.teamId) ? [{ value: role.teamId, label: role.teamName }] : []),
                ...(gate.teams ?? []).map((t) => ({ value: t.id, label: t.displayName }))]}
              onChange={(v) => { setTeams({ ...teams, [role.key]: v }); setNote(''); }} />
            {!teams[role.key] && <small data-testid="no-team-hint">Nobody can approve as {role.name} until you choose a team.</small>}
          </div>
        ) : <p key={role.key}><strong>{role.name}</strong>: {role.teamName ?? 'no team chosen, so nobody can sign'}</p>))}
      </div>
      {gate.canManage && <div className="su-actions"><Button variant="primary" disabled={busy || !changed} onClick={save}>Save approvers</Button></div>}
      {note && <p role="status">{note}</p>}
    </div>
  );
}

/* Jira workflow gate: how an administrator adds it, who approves, and what it decided lately. */
export default function Gate({ r }) {
  const gate = r.workflowGate;
  const rule = gate?.activeRule;
  const published = Boolean(gate?.hasActiveRule);
  const [checking, setChecking] = useState(false);
  const live = r.mode === 'forge';
  const refresh = async () => { setChecking(true); await r.refreshGate(); setChecking(false); };
  return (
    <>
      <Card aria-labelledby="su-gate-title" data-testid="workflow-gate">
        <header className="su-head">
          <h2 id="su-gate-title">Approval gate</h2>
          {live && (
            <span className="su-head-side">
              <Chip tone={published ? 'emerald' : 'outline'} dot={published} data-testid="workflow-gate-status">{!gate ? 'Status not read' : published ? 'Rule published' : 'Waiting for a published rule'}</Chip>
              <Button size="sm" disabled={checking} onClick={refresh}>{checking ? 'Checking' : 'Check again'}</Button>
            </span>
          )}
        </header>
        <p>A Jira administrator adds <strong>Rehearsal spending policy gate</strong> as a validator on a company-managed workflow step. The request then moves only when the published rule allows it.</p>
        <Flow />
        {live && gate && (
          <div className="su-rule" data-testid="workflow-gate-rule">
            <b>Rule in force</b>
            {published ? (
              <span>
                The active published rule{rule?.firstSentence ? <> starting <q>{rule.firstSentence}</q></> : null}
                {rule?.projectKey ? <> in project <code>{rule.projectKey}</code></> : null}
                {rule?.sampleBacked ? <> · rehearsed on invented requests only</> : null}
                {rule?.digest ? <> · digest <code>{String(rule.digest).slice(0, 10)}</code></> : null}
              </span>
            ) : <span>No rule is published yet. A gated transition stays blocked until a rule is published to Confluence.</span>}
          </div>
        )}
        {live && published && gate.roles?.length > 0 && <Approvers r={r} gate={gate} />}
        <details className="su-details">
          <summary>How to add the gate</summary>
          <ol>
            <li>Open <strong>Project settings → Workflows</strong> and edit the workflow (company-managed projects).</li>
            <li>Select the transition to guard, for example <strong>Approve</strong>, and open <strong>Validators</strong>.</li>
            <li>Choose <strong>Add validator → Rehearsal spending policy gate</strong>, then update the workflow.</li>
          </ol>
          <p>An approval is a signature given in Rule check on the issue. It covers one issue, its amount, description and comments, and one rule. Labels and comments do not count.</p>
          <p>Team and goal facts come from Teamwork Graph, read as the person moving the issue. The gate calls no language model and no outside service.</p>
        </details>
      </Card>
      {!live && <Recorded />}
      {live && gate?.decisions?.length > 0 && (
        <Card aria-labelledby="su-decisions-title" data-testid="gate-decisions">
          <header className="su-head"><h2 id="su-decisions-title">Latest decisions</h2></header>
          <ul className="su-list">
            {gate.decisions.map((d) => (
              <li key={`${d.issueKey}-${d.at}`}>
                <span className="su-mono">{d.issueKey}</span>
                <Chip tone={d.allowed ? 'emerald' : 'ink'}>{d.allowed ? 'Let through' : 'Blocked'}</Chip>
                <span className="su-grow">{detail(d)}</span>
                <span className="su-muted">{d.at ? new Date(d.at).toLocaleString() : ''}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
