// Goals that were linked when this viewer last looked and are not linked now. Read with the viewer's own
// access and compared only with their own snapshot. A failed or incomplete goal read reports nothing
// and leaves the snapshot as it was.
import { needsConsent } from './http.js';
import { goalFacts } from './goal-health.js';

export const SNAPSHOT_ISSUES = 200;
const SNAPSHOT_GOALS = 10;

export async function findUnlinkedGoals({ jira, twg, storage, viewerId, projectKey = null, cloudId }) {
  const skipped = (reason) => ({ checked: false, reason, unlinked: [] });
  let requests;
  let goals;
  try {
    ({ requests } = await jira.fetchRequests({ ...(projectKey ? { projectKey } : {}), maxResults: SNAPSHOT_ISSUES }));
    if (!requests.length) return skipped('NO_REQUESTS');
    goals = await twg.requestGoals(requests.map((r) => r.id), { cloudId, timeLimitMs: 8000 });
  } catch (err) {
    if (needsConsent(err)) throw err;
    return skipped('READ_FAILED');
  }
  // No goal anywhere can also mean goals cannot be seen at all, so it never reports every link as lost.
  if (goals.status === 'empty') return skipped('GOALS_INCOMPLETE');
  const read = requests.map((r) => ({ key: r.key, ...goalFacts(goals, r.id) }));
  if (read.some((r) => r.goalLinked === null)) return skipped('GOALS_INCOMPLETE');

  const current = Object.fromEntries(read.map((r) => [r.key, r.goals.map((g) => g.key || g.id)]));
  const previous = (await storage.getGoalSnapshot(viewerId))?.links ?? null;
  const unlinked = [];
  for (const [issueKey, now] of Object.entries(current)) {
    const gone = (previous?.[issueKey] ?? []).filter((k) => !now.includes(k));
    if (gone.length) unlinked.push({ issueKey, goalKeys: gone });
  }
  // Issues not read this time keep their earlier entry, newest first within the bound.
  const merged = Object.entries(current).map(([k, v]) => [k, v.slice(0, SNAPSHOT_GOALS)]);
  merged.push(...Object.entries(previous ?? {}).filter(([k]) => !Object.hasOwn(current, k)));
  await storage.saveGoalSnapshot(viewerId, Object.fromEntries(merged.slice(0, SNAPSHOT_ISSUES)));
  return { checked: true, firstLook: previous === null, unlinked };
}
