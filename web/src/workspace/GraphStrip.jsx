/* What the Teamwork Graph decided: three curated edges, each with live status,
   exact answers settled, and a "Remove this edge" switch that replays immediately. */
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

  const spaceStatus = disabled.space
    ? 'Removed'
    : (serverEdges?.space?.status === 'live' ? 'Live' : r.spaceTeams?.length ? 'Sample' : 'Empty');

  const teamsDecided = impact?.teams?.answersDecided ?? 0;
  const goalsDecided = impact?.goals?.answersDecided ?? 0;
  // A draft with no goal sentence never reads the goal links, so "0 answers decided" would look broken.
  const draftUsesGoals = (r.ast?.clauses ?? []).some((c) => c.enabled !== false && c.conditions?.goalLinked != null);
  const missedTeams = impact?.space?.missedTeams ?? [];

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
          <p className="ws-gs-edge-id">jiraWorkItemGoals</p>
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
          <label className="ws-gs-toggle">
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
          </label>
        </article>

        {/* Edge 3: Space teams (announcement coverage) */}
        <article className={`ws-gs-card${disabled.space ? ' is-removed' : ''}`} data-testid="edge-space">
          <div className="ws-gs-top">
            <span className="ws-gs-name">Space audience</span>
            <span className={`ws-gs-badge is-${spaceStatus.toLowerCase()}`}>{spaceStatus}</span>
          </div>
          <p className="ws-gs-metric">
            {disabled.space
              ? 'Space team check removed'
              : missedTeams.length
                ? `${missedTeams.length} affected ${missedTeams.length === 1 ? 'team' : 'teams'} missed`
                : r.spaceTeams?.length
                  ? 'All affected teams linked'
                  : 'No space teams linked'}
          </p>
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
