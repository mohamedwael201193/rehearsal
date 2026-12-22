// Goal health (atlassianGoalUpdates) as a fact the published wording can depend on.
// A goal whose latest update cannot be read keeps state null: unknown, never "not on track".

// Goals looked up only to show their state on screen.
export const DISPLAY_GOAL_LIMIT = 12;
// Goals looked up when a sentence depends on health. Any beyond this stay null (unknown).
export const POLICY_GOAL_LIMIT = 40;

/* Returns the requests with goals[].state filled from the graph. Sample goals keep their sample states
   and are never looked up. Only a consent request is thrown. */
export async function attachGoalStates(requests, { twg, limit = DISPLAY_GOAL_LIMIT, timeLimitMs, needsConsent }) {
  const live = (r) => r.goalProvenance !== 'DEMO_GRAPH';
  const ids = [...new Set(requests.filter(live).flatMap((r) => (r.goals ?? []).map((g) => g.id)).filter(Boolean))];
  if (!ids.length || typeof twg?.fetchGoalUpdates !== 'function') return { requests, goalUpdates: null };
  let goalUpdates;
  try {
    goalUpdates = await twg.fetchGoalUpdates(ids.slice(0, limit), { timeLimitMs });
  } catch (err) {
    if (needsConsent?.(err)) throw err;
    goalUpdates = { status: 'unavailable', rows: {} };
  }
  return {
    goalUpdates,
    requests: requests.map((r) => (live(r)
      ? { ...r, goals: (r.goals ?? []).map((g) => ({ ...g, state: goalUpdates.rows?.[g.id]?.state ?? null })) }
      : r)),
  };
}
