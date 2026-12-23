import { Card, Chip } from '../../ds/index.js';
import { plural } from '../../workspace/model.js';

const GRAPH = {
  ok: 'Teams resolved', complete: 'Teams resolved', partial: 'Some teams resolved', empty: 'No teams configured yet',
  unavailable: 'Lookup failed', not_used: 'Not used for sample data',
};
const ACTIONS = [
  'Rehearse a policy draft',
  'Check an issue against the published rule',
  'Show what Teamwork Graph teams, goals and goal health contribute',
  'Check weekly drift',
];

export default function Health({ r }) {
  const graph = r.run?.graph?.status;
  const stored = r.context?.storageAvailable === false ? 'Kept for this session' : 'Forge app storage';
  return (
    <div className="su-cols">
      <Card aria-labelledby="su-health-title">
        <header className="su-head"><h2 id="su-health-title">Connections</h2></header>
        <dl className="su-health">
          <div>
            <dt>Teamwork Graph</dt>
            <dd><b>{GRAPH[graph] ?? (graph ? String(graph) : 'Waiting')}</b>
              <span>{graph === 'empty' && r.run?.mode === 'jira'
                ? 'The live Atlassian Teamwork Graph GraphQL query succeeded: 0 teams configured on this site yet. Set teams in Teams & access; they are saved in Forge app storage.'
                : `${plural(r.knownTeams?.length ?? 0, 'known team')} · read with the app’s own graph scopes.`}</span>
            </dd>
          </div>
          <div><dt>Forge runtime</dt><dd><b>0 external hosts</b><span>Runs on Atlassian. Requests, teams and receipts stay inside Atlassian.</span></dd></div>
          <div><dt>Storage</dt><dd><b>{stored}</b><span>Team overrides and receipts are kept in Forge storage.</span></dd></div>
        </dl>
        {r.mode !== 'forge' && <p className="su-muted">This web page runs in your browser on sample data. The lines above describe the app in Jira.</p>}
      </Card>
      <Card aria-labelledby="su-rovo-title" data-testid="ask-rovo">
        <header className="su-head">
          <h2 id="su-rovo-title">Ask Rovo</h2>
          <Chip tone="outline">Actions only read</Chip>
        </header>
        <p>The Rehearsal agent in Rovo has four actions:</p>
        <ul className="su-bullets">{ACTIONS.map((a) => <li key={a}>{a}</li>)}</ul>
        <p className="su-prompt">Rehearse: Requests over $5,000 need VP approval. Everything else goes to Finance.</p>
        <p className="su-muted">Not seen in chat yet: Rovo chat is not available on our test site. Tests cover the four actions with mocked replies.</p>
      </Card>
    </div>
  );
}
