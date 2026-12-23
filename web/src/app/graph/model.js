// Pure facts for the link map. Every count comes from the requests on screen or the engine.
import { spaceState } from '../../workspace/previewModel.js';
import { plural } from '../../workspace/model.js';

export const GOAL_WORDS = {
  ON_TRACK: 'On track', AT_RISK: 'At risk', OFF_TRACK: 'Off track', PENDING: 'Pending',
  DONE: 'Done', PAUSED: 'Paused', CANCELLED: 'Cancelled', ARCHIVED: 'Archived',
};
export const isSampleRun = (r) => r.run?.mode === 'ledger' || r.run?.source === 'DEMO_LEDGER';

export function linkModel(r) {
  const sample = isSampleRun(r);
  const off = r.disabledEdges ?? {};
  const base = r.baseRequests ?? [];
  const impact = r.graphImpact;
  const clauses = (r.ast?.clauses ?? []).filter((c) => c.enabled !== false);
  const sets = (c) => [c.conditions, ...(c.exceptions ?? []).map((x) => x.conditions)].filter(Boolean);
  const usesGoals = clauses.some((c) => sets(c).some((s) => s.goalLinked != null || s.goalHealth?.length || s.cap?.scope === 'goal'));
  const usesHealth = Boolean(impact?.health);
  const hasLiveGoals = base.some((q) => q.goalProvenance === 'TEAMWORK_GRAPH_LIVE');
  const goalsSample = sample || (r.useSampleGraph && !hasLiveGoals);
  const goalsEmptyOnSite = !sample && !hasLiveGoals && !r.useSampleGraph;
  const serverTeams = r.run?.graphEdges?.teams?.status;
  const manual = base.filter((q) => q.teamProvenance === 'MANUAL_OVERRIDE').length;
  const teamsWord = sample ? 'Sample' : serverTeams === 'ok' ? 'Live' : serverTeams === 'partial' ? 'Partial' : 'Empty';
  const goalsWord = goalsSample ? 'Sample' : hasLiveGoals ? 'Live' : 'Empty';
  const space = spaceState({ disabled: off.space, isLedger: sample, server: r.run?.graphEdges?.space, spaceTeams: r.spaceTeams ?? [], useSampleGraph: r.useSampleGraph, spaceId: r.spaceId });

  const goals = new Map();
  for (const q of base) for (const g of q.goals ?? []) if (g?.id && !goals.has(g.id)) goals.set(g.id, g);
  const states = {};
  for (const g of goals.values()) { const w = GOAL_WORDS[g.state] ?? 'No update'; states[w] = (states[w] ?? 0) + 1; }
  const people = new Set(base.map((q) => q.requester?.accountId).filter(Boolean));
  const teams = new Set(base.flatMap((q) => q.teams ?? []));
  const missed = impact?.space?.missedTeams ?? [];
  const answers = (n) => plural(n, 'answer');

  const links = {
    teams: {
      id: 'teams', name: 'Team membership', broken: Boolean(off.teams), used: true,
      source: off.teams ? 'Removed' : manual ? `${teamsWord} and set by hand` : teamsWord,
      line: off.teams
        ? `Without it, ${answers(impact?.teams?.answersDecided ?? 0)} can no longer be decided.`
        : `This link settles ${answers(impact?.teams?.answersDecided ?? 0)}.`,
      note: 'Teams of each requester settle answers. The team roster is shown for reference and decides nothing.',
      api: 'atlassianUserInTeams · atlassianTeamMembers',
    },
    goals: {
      id: 'goals', name: 'Goal links', broken: Boolean(off.goals), used: usesGoals,
      source: off.goals ? 'Removed' : goalsWord,
      line: !usesGoals ? 'Not used in this draft'
        : goalsEmptyOnSite && !off.goals ? 'No goals found on this site'
          : off.goals ? `Without it, ${answers(impact?.goals?.answersDecided ?? 0)} can no longer be decided.`
            : `This link settles ${answers(impact?.goals?.answersDecided ?? 0)}.`,
      note: 'Goals on work items settle answers for drafts that name a goal.',
      api: 'jiraWorkItemGoals',
    },
    health: {
      id: 'health', name: 'Goal health', broken: Boolean(off.health || off.goals), used: usesHealth, locked: Boolean(off.goals),
      source: off.health || off.goals ? 'Removed' : goalsWord,
      line: !usesHealth ? 'Not used in this draft'
        : off.goals ? 'Goal health is removed with the goal links.'
          : off.health ? `Without it, ${answers(impact.health.answersDecided)} can no longer be decided.`
            : `This link settles ${answers(impact.health.answersDecided)}.`,
      note: 'The latest goal update says whether the goal is on track.',
      api: 'atlassianGoalUpdates',
    },
    space: {
      id: 'space', name: 'Space audience', broken: Boolean(off.space), used: true,
      source: space.label,
      line: !['sample', 'live', 'partial'].includes(space.id) ? space.words
        : missed.length ? `The announcement would miss ${plural(missed.length, 'affected team')}: ${missed.join(', ')}.`
          : 'Every affected team is linked to the space.',
      note: 'Decides who the announcement would miss. It changes no answer.',
      api: 'atlassianTeamsBySpace',
    },
  };

  const nodes = {
    requester: { title: 'Requester', sub: plural(people.size, 'person', 'people') },
    team: { title: 'Team', sub: off.teams ? 'Unknown' : plural(teams.size, 'team') },
    request: { title: 'Request', sub: plural(base.length, 'request') },
    goal: { title: 'Goal', sub: off.goals ? 'Unknown' : plural(goals.size, 'goal') },
    health: { title: 'Goal health', sub: off.health || off.goals ? 'Unknown' : Object.entries(states).map(([w, n]) => `${n} ${w.toLowerCase()}`).join(', ') || 'No update' },
    space: { title: 'Space', sub: space.id === 'sample' ? 'Sample space' : r.spaces?.find((s) => s.id === r.spaceId)?.name ?? (r.spaceId ? 'Current space' : 'Not chosen') },
    audience: { title: 'Its teams', sub: off.space ? 'Unknown' : plural((r.spaceTeams ?? []).length, 'team') },
  };

  return { sample, links, nodes, usesGoals, usesHealth, goalsEmptyOnSite, space, ladder: impact?.undecided };
}
