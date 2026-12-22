// Goal health (atlassianGoalUpdates) as a fact the published wording can depend on.
// A goal whose latest update cannot be read keeps state null: unknown, never "not on track".

// Goals looked up only to show their state on screen.
export const DISPLAY_GOAL_LIMIT = 12;
// Goals are looked up in chunks of this size. When a sentence depends on health every goal is asked for,
// within the time budget; one that was not read stays null (unknown).
export const POLICY_GOAL_CHUNK = 40;

/* The one rule for goal links. `read` is a requestGoals answer, which has a row only for a read that
   finished without errors or hidden goals. So an empty row means no goal, and no row means unknown.
   The answer for a request never depends on what else was read with it. */
export function goalFacts(read, id) {
  const goals = read?.rows && Object.hasOwn(read.rows, id) ? read.rows[id] : null;
  return goals
    ? { goalLinked: goals.length > 0, goals, goalProvenance: 'TEAMWORK_GRAPH_LIVE' }
    : { goalLinked: null, goals: [], goalProvenance: 'UNKNOWN' };
}

/* Returns the requests with goals[].state filled from the graph. Sample goals keep their sample states
   and are never looked up. Only a consent request is thrown. */
export async function attachGoalStates(requests, { twg, limit = DISPLAY_GOAL_LIMIT, timeLimitMs, needsConsent }) {
  const live = (r) => r.goalProvenance !== 'DEMO_GRAPH';
  const ids = [...new Set(requests.filter(live).flatMap((r) => (r.goals ?? []).map((g) => g.id)).filter(Boolean))];
  if (!ids.length || typeof twg?.fetchGoalUpdates !== 'function') return { requests, goalUpdates: null };
  const wanted = ids.slice(0, limit);
  const started = Date.now();
  let goalUpdates = null;
  for (let at = 0; at < wanted.length; at += POLICY_GOAL_CHUNK) {
    const left = timeLimitMs === undefined ? undefined : timeLimitMs - (Date.now() - started);
    if (at && left <= 0) break;
    let part;
    try {
      part = await twg.fetchGoalUpdates(wanted.slice(at, at + POLICY_GOAL_CHUNK), { timeLimitMs: left });
    } catch (err) {
      if (needsConsent?.(err)) throw err;
      part = { status: 'unavailable', rows: {} };
    }
    goalUpdates = goalUpdates ? {
      status: goalUpdates.status === part.status ? part.status : 'partial',
      rows: { ...goalUpdates.rows, ...part.rows },
      errors: [...(goalUpdates.errors ?? []), ...(part.errors ?? [])],
    } : part;
  }
  return {
    goalUpdates,
    requests: requests.map((r) => (live(r)
      ? { ...r, goals: (r.goals ?? []).map((g) => ({ ...g, state: goalUpdates.rows?.[g.id]?.state ?? null })) }
      : r)),
  };
}
