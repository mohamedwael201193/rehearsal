// Earlier requests for cap (period total) rules. Bounded; unreadable or truncated history is no history,
// so the cap stays undecided and nothing is blocked on it.
import { needsConsent } from './http.js';

export const HISTORY_LIMIT = 300;

const capsOf = (ast) => (ast?.clauses ?? []).filter((c) => c.enabled !== false && c.conditions?.cap);
export const hasCap = (ast) => capsOf(ast).length > 0;
export const capNeeds = (ast) => ({
  teams: capsOf(ast).some((c) => c.conditions.cap.scope === 'team' || c.conditions.teams),
  goals: capsOf(ast).some((c) => c.conditions.cap.scope === 'goal' || c.conditions.goalLinked !== undefined || c.conditions.goalHealth)
});

/* The evaluate options: {} when the rule has no cap or the history cannot be trusted. */
export async function historyFor(ast, request, { jira, projectKey = null }) {
  if (!hasCap(ast)) return {};
  try {
    const found = await jira.fetchRequests({ ...(projectKey ? { projectKey } : {}), maxResults: HISTORY_LIMIT });
    if (found.truncated) return {};
    return { history: found.requests.filter((r) => r.id !== request.id) };
  } catch (err) {
    if (needsConsent(err)) throw err;
    return {};
  }
}
