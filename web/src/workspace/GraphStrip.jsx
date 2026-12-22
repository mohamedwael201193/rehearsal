import { SAMPLE_OVERLAY_WARNING } from '../../../src/forge/notices.js';
import Select from '../ui/Select.jsx';

/* What the Teamwork Graph decided: curated edges, each with live status,
   exact answers settled, and a "Remove this edge" switch that replays immediately. */
const GOAL_STATE_WORDS = {
  ON_TRACK: 'On track', AT_RISK: 'At risk', OFF_TRACK: 'Off track', PENDING: 'Pending',
  DONE: 'Done', PAUSED: 'Paused', CANCELLED: 'Cancelled', ARCHIVED: 'Archived',
};

export default function GraphStrip({ r }) {
  const isLedger = r.run?.mode === 'ledger' || r.run?.source === 'DEMO_LEDGER';
  const serverEdges = r.run?.graphEdges;
  const impact = r.graphImpact;
  const disabled = r.disabledEdges ?? {};

  const hasLiveGoals = r.baseRequests.some((q) => q.goalProvenance === 'TEAMWORK_GRAPH_LIVE');
  const goalsSample = isLedger || (r.useSampleGraph && !hasLiveGoals);
  const goalsEmptyOnSite = !isLedger && !hasLiveGoals && !r.useSampleGraph;

  const teamsStatus = disabled.teams
    ? 'Removed'
    : isLedger ? 'Sample' : (serverEdges?.teams?.status === 'ok' ? 'Live' : serverEdges?.teams?.status === 'partial' ? 'Partial' : 'Empty');

  const goalsStatus = disabled.goals
    ? 'Removed'
    : goalsSample ? 'Sample' : hasLiveGoals ? 'Live' : 'Empty';

  const live = serverEdges?.space?.sample ? null : serverEdges?.space?.status;
  // Only live Jira data offers a choice; sample data has its own invented space.
  const choosing = r.forge && !isLedger;
  let spaceState = 'empty';
  if (disabled.space) spaceState = 'removed';
  else if (isLedger) spaceState = r.spaceTeams?.length ? 'sample' : 'empty';
  else if (live === 'live' || live === 'partial') spaceState = live;
  else if (r.useSampleGraph && r.spaceTeams?.length) spaceState = 'sample';
  else if (!r.spaceId || live === 'not_chosen') spaceState = 'not-chosen';
  else if (live === 'unavailable') spaceState = 'unavailable';
  const spaceStatus = {
    removed: 'Removed', sample: 'Sample', live: 'Live', partial: 'Partial', empty: 'Empty', 'not-chosen': 'Not chosen', unavailable: 'Unavailable',
  }[spaceState];
  const spaceMetric = () => {
    if (disabled.space) return 'Space team check removed';
    if (spaceState === 'not-chosen') return 'No announcement space chosen';
    if (spaceState === 'unavailable') return 'Lookup failed, so space teams are unknown';
    if (!r.spaceTeams?.length) return 'No teams linked to this space';
    if (missedTeams.length) return `${missedTeams.length} affected ${missedTeams.length === 1 ? 'team' : 'teams'} missed`;
    return 'All affected teams linked';
  };
  const health = impact?.health;

  const teamsDecided = impact?.teams?.answersDecided ?? 0;
  const goalsDecided = impact?.goals?.answersDecided ?? 0;
  // A draft with no goal sentence never reads the goal links, so "0 answers decided" would look broken.
  const draftUsesGoals = (r.ast?.clauses ?? []).some((c) => c.enabled !== false && c.conditions?.goalLinked != null);
  const missedTeams = impact?.space?.missedTeams ?? [];
  const goalHealth = [];
  {
    const seen = new Set();
    for (const q of r.baseRequests ?? []) {
      for (const g of q.goals ?? []) {
        if (!g?.id || seen.has(g.id)) continue;
        seen.add(g.id);
        goalHealth.push(g);
      }
    }
  }
  const ladder = impact?.undecided;

  return (
    <section className="ws-graph-strip" aria-label="What the graph decided" data-testid="graph-strip">
      <div className="ws-gs-head">
        <div>
          <h3 className="ws-title">What the graph decided</h3>
          <p className="ws-gs-sub">
            Switch any Teamwork Graph edge off to replay without it and see how many answers become undecided.
          </p>
        </div>
        {goalsEmptyOnSite && (
          <button
            type="button"
            className="ws-gs-sample-btn"
            onClick={() => r.setUseSampleGraph(true)}
            data-testid="use-sample-graph"
          >
            Use sample graph
          </button>
        )}
        {!isLedger && r.useSampleGraph && (
          <button
            type="button"
            className="ws-gs-sample-btn is-active"
            onClick={() => r.setUseSampleGraph(false)}
          >
            Sample graph active · Clear
          </button>
        )}
      </div>

      {r.overlayActive && (
        <p className="ws-sample-warning" role="alert" data-testid="sample-overlay-warning">{SAMPLE_OVERLAY_WARNING}</p>
      )}

      {ladder && (
        <p className="ws-gs-impact" data-testid="graph-impact">
          <span className="ws-gs-impact-label">Measured graph impact</span>
          <span>
            Undecided: <b>{ladder.full}</b> with the graph → <b>{ladder.withoutTeams}</b> without team edges → <b>{ladder.withoutGoals}</b> without goal links → <b>{ladder.withoutGraph}</b> without the graph
            {ladder.withoutHealth !== undefined && <>. <b>{ladder.withoutHealth}</b> without goal health only</>}
          </span>
        </p>
      )}

      <div className="ws-gs-grid">
        {/* Edge 1: Team membership & roster */}
        <article className={`ws-gs-card${disabled.teams ? ' is-removed' : ''}`} data-testid="edge-teams">
          <div className="ws-gs-top">
            <span className="ws-gs-name">Team membership</span>
            <span className={`ws-gs-badge is-${teamsStatus.toLowerCase()}`}>{teamsStatus}</span>
          </div>
          <p className="ws-gs-metric">
            {disabled.teams
              ? `${teamsDecided} ${teamsDecided === 1 ? 'answer becomes' : 'answers become'} undecided`
              : `${teamsDecided} ${teamsDecided === 1 ? 'answer' : 'answers'} decided`}
          </p>
          <p className="ws-gs-role">User teams settle answers. The team roster confirms membership.</p>
          <p className="ws-gs-edge-id">atlassianUserInTeams · atlassianTeamMembers</p>
          <label className="ws-gs-toggle">
            <span className="ws-switch">
              <input
                type="checkbox"
                role="switch"
                checked={Boolean(disabled.teams)}
                onChange={() => r.toggleEdge('teams')}
                data-testid="remove-edge-teams"
              />
              <i aria-hidden="true" />
            </span>
            <span>Remove this edge</span>
          </label>
        </article>

        {/* Edge 2: Goal links */}
        <article className={`ws-gs-card${disabled.goals ? ' is-removed' : ''}`} data-testid="edge-goals">
          <div className="ws-gs-top">
            <span className="ws-gs-name">Goal links</span>
            <span className={`ws-gs-badge is-${goalsStatus.toLowerCase()}`}>{goalsStatus}</span>
          </div>
          <p className="ws-gs-metric" data-testid="goals-metric">
            {!draftUsesGoals
              ? 'Not used in this draft'
              : goalsEmptyOnSite && !disabled.goals
              ? 'No goals found on this site'
              : disabled.goals
                ? `${goalsDecided} ${goalsDecided === 1 ? 'answer becomes' : 'answers become'} undecided`
                : `${goalsDecided} ${goalsDecided === 1 ? 'answer' : 'answers'} decided`}
          </p>
          {health && (
            <p className="ws-gs-role" data-testid="health-metric">
              {disabled.goals ? 'Goal health is removed with the goal links.'
                : `Goal health settles ${health.answersDecided} ${health.answersDecided === 1 ? 'answer' : 'answers'}.`}
            </p>
          )}
          <p className="ws-gs-role">Goals on work items and goal updates settle answers.</p>
          <p className="ws-gs-edge-id">jiraWorkItemGoals · atlassianGoalUpdates</p>
          {draftUsesGoals && goalHealth.length > 0 && (
            <ul className="ws-gs-health" data-testid="goal-health" aria-label="Goal health from the latest goal updates">
              {goalHealth.map((g) => (
                <li key={g.id} className={'is-' + String(g.state || 'unknown').toLowerCase()}>
                  <span>{g.key || g.name}</span>
                  <b>{GOAL_STATE_WORDS[g.state] ?? 'No update'}</b>
                </li>
              ))}
            </ul>
          )}
          {!draftUsesGoals && r.policies?.some((p) => p.id === 'goal-backed') && (
            <button
              type="button"
              className="ws-gs-sample-btn"
              onClick={() => r.selectPolicy('goal-backed')}
              data-testid="try-goal-draft"
            >
              Try Goal-backed draft
            </button>
          )}
          {draftUsesGoals && <label className="ws-gs-toggle">
            <span className="ws-switch">
              <input
                type="checkbox"
                role="switch"
                checked={Boolean(disabled.goals)}
                onChange={() => r.toggleEdge('goals')}
                data-testid="remove-edge-goals"
              />
              <i aria-hidden="true" />
            </span>
            <span>Remove this edge</span>
          </label>}
        </article>

        {/* Edge 3: Space teams (announcement coverage) */}
        <article className={`ws-gs-card${disabled.space ? ' is-removed' : ''}`} data-testid="edge-space">
          <div className="ws-gs-top">
            <span className="ws-gs-name">Space audience</span>
            <span className={`ws-gs-badge is-${spaceStatus.toLowerCase()}`}>{spaceStatus}</span>
          </div>
          <p className="ws-gs-metric" data-testid="space-metric">{spaceMetric()}</p>
          {choosing && r.spaces?.length > 0 && (
            <label className="ws-field">
              Announcement space
              <Select ariaLabel="Announcement space" value={r.spaceId} placeholder="Not chosen" testId="space-select"
                onChange={(v) => r.chooseSpace(v)}
                options={[
                  { value: '', label: 'Not chosen' },
                  ...(r.spaceId && !r.spaces.some((s) => s.id === r.spaceId) ? [{ value: r.spaceId, label: 'Current space' }] : []),
                  ...r.spaces.map((s) => ({ value: s.id, label: `${s.name} (${s.key})` })),
                ]} />
            </label>
          )}
          {choosing && r.spacesError && <p className="ws-small">Spaces could not be listed. {r.spacesError}</p>}
          {choosing && r.spaces && !r.spaces.length && <p className="ws-small">No Confluence space is visible to you.</p>}
          <p className="ws-gs-role">Decides who the announcement would miss. It changes no answer.</p>
          <p className="ws-gs-edge-id">atlassianTeamsBySpace</p>
          <label className="ws-gs-toggle">
            <span className="ws-switch">
              <input
                type="checkbox"
                role="switch"
                checked={Boolean(disabled.space)}
                onChange={() => r.toggleEdge('space')}
                data-testid="remove-edge-space"
              />
              <i aria-hidden="true" />
            </span>
            <span>Remove this edge</span>
          </label>
        </article>
      </div>
    </section>
  );
}
