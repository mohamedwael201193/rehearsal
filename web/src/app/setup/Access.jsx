import { useMemo, useState } from 'react';
import { Button, Card, Chip, Select, Toggle } from '../../ds/index.js';
import { affectedCounts, plural } from '../../workspace/model.js';

const WHO = [
  ['Set a person’s team by hand', 'Jira administrators', 'It counts in every project and replaces what Teamwork Graph says. Each change is recorded with who and when.'],
  ['Put a rule in force', 'Jira administrators, or a project’s administrator for that project when no other rule is in force', 'Others can publish the page, and the gate does not change.'],
  ['Put in force a rule rehearsed on invented requests only', 'Jira administrators, after ticking a box for it', 'Recorded before the rule takes effect.'],
  ['Choose the team that approves for a role', 'Jira administrators, or the administrator of the project the rule covers', 'Signatures given for the earlier team stop counting.'],
  ['Turn the weekly digest on or off', 'Jira administrators, or the administrator of the project the rule covers', ''],
  ['Sign', 'Current members of that team, never the requester or creator', ''],
  ['Remove the gate', 'Anyone who can edit the workflow', 'The app cannot prevent this.'],
];
const FIRST = 6;

function Unknown({ r }) {
  const { requests, result } = r;
  const [all, setAll] = useState(false);
  const counts = result?.traces ? affectedCounts(requests, result.traces) : {};
  const people = useMemo(() => {
    const seen = new Map();
    for (const q of requests) {
      const id = q.requester?.accountId;
      if (!id || q.teams?.length || seen.has(id)) continue;
      seen.set(id, { accountId: id, displayName: q.requester?.displayName ?? 'Unknown requester', requests: 0 });
    }
    for (const q of requests) {
      const row = seen.get(q.requester?.accountId);
      if (row && !q.teams?.length) row.requests += 1;
    }
    return [...seen.values()];
  }, [requests]);
  const canAssign = r.mode === 'demo' || r.context?.canEditTeams !== false;
  const graph = r.run?.mode === 'jira' ? r.run.graph?.status : null;
  const choices = [...new Set([...(r.knownTeams ?? [])])].sort();
  const shown = all ? people : people.slice(0, FIRST);

  return (
    <Card aria-labelledby="su-unknown-title">
      <header className="su-head">
        <h2 id="su-unknown-title">Requesters without a team</h2>
        <Chip tone="outline">{plural(people.length, 'person', 'people')}</Chip>
      </header>
      <p aria-live="polite">
        {graph === 'empty' && 'The live Teamwork Graph query succeeded: 0 teams configured on this site yet. '}
        {graph === 'unavailable' && 'The Teamwork Graph lookup failed, so teams are unknown. '}
        {graph === 'partial' && 'Teamwork Graph returned teams for only some people. '}
        {people.length
          ? (graph === 'empty'
            ? 'Assign a team to each requester with the pickers below. Assignments are saved in Forge app storage.'
            : 'Set a team so their requests can be judged by the team rules.')
          : 'Every requester is placed in a team.'}
      </p>
      {people.length > 0 && (
        <ul className="su-list">
          {shown.map((p) => (
            <li key={p.accountId}>
              <span className="su-grow">
                <b>{p.displayName}</b>
                <small>{plural(p.requests, 'request')}{counts[p.accountId] ? ' · ' + counts[p.accountId] + ' affected' : ''}</small>
              </span>
              {canAssign ? (
                <Select ariaLabel={'Team for ' + p.displayName} value="" placeholder="Set team"
                  options={choices.map((t) => ({ value: t, label: t }))}
                  onChange={(v) => { if (v) r.assignTeam(p.accountId, [v]); }} />
              ) : <span className="su-muted">A Jira admin can set this team.</span>}
            </li>
          ))}
        </ul>
      )}
      {people.length > FIRST && <div className="su-actions"><Button size="sm" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${people.length}`}</Button></div>}
      <div className="su-part">
        <Toggle checked={r.simulateEmpty} onChange={r.setSimulateEmpty} label="Simulate empty Teamwork Graph" hint="See which answers depend on team membership." />
      </div>
    </Card>
  );
}

export default function Access({ r }) {
  const names = r.liveTeams?.teams ?? [];
  return (
    <div className="su-cols">
      <div className="su-stack">
        <Unknown r={r} />
        {r.mode === 'forge' && names.length > 0 && (
          <Card aria-labelledby="su-live-title" data-testid="live-teams">
            <header className="su-head">
              <h2 id="su-live-title">Your Atlassian Teams on this site</h2>
              <Chip tone="emerald" dot data-testid="live-twg-badge">Live Teamwork Graph</Chip>
            </header>
            <p>{plural(names.length, 'team')} read live with <code>atlassianUserInTeams</code>.</p>
            <ul className="su-chips">{names.map((name) => <li key={name}><Chip>{name}</Chip></li>)}</ul>
          </Card>
        )}
      </div>
      <Card aria-labelledby="su-who-title">
        <header className="su-head"><h2 id="su-who-title">Who can change what</h2></header>
        <dl className="su-who">
          {WHO.map(([action, who, note]) => <div key={action}><dt>{action}</dt><dd>{who}{note && <small>{note}</small>}</dd></div>)}
        </dl>
      </Card>
    </div>
  );
}
