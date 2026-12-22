// Sample Teamwork Graph facts kept separate from the Q4 ledger so the default 21/48 replay stays unchanged.
// Used only on the demo ledger or when a user explicitly enables "Use sample graph" on an empty site.
import { Q4_FINANCE_LEDGER } from './q4-finance-ledger.js';

export const SAMPLE_GOALS = [
  { id: 'ari:cloud:townsquare:demo:goal/g-enterprise', key: 'GOAL-12', name: 'Launch Enterprise Tier' },
  { id: 'ari:cloud:townsquare:demo:goal/g-support', key: 'GOAL-18', name: 'Cut Support Resolution Time 30%' },
  { id: 'ari:cloud:townsquare:demo:goal/g-soc2', key: 'GOAL-24', name: 'SOC 2 Type II Readiness' },
  { id: 'ari:cloud:townsquare:demo:goal/g-pipeline', key: 'GOAL-31', name: 'Q1 Pipeline Growth' },
];

// Deterministic goal links for the 48 Q4 ledger requests:
// 29 linked to a company goal, 19 not linked to a goal.
export const SAMPLE_GOAL_LINKS = Object.fromEntries(
  Q4_FINANCE_LEDGER.map((req, index) => {
    const linked = index % 5 !== 1 && index % 5 !== 3;
    return [
      req.id,
      linked
        ? { goalLinked: true, goals: [SAMPLE_GOALS[index % SAMPLE_GOALS.length]] }
        : { goalLinked: false, goals: [] },
    ];
  }),
);

export const SAMPLE_SPACE_TEAMS = {
  spaceName: 'Finance & Operations Policies',
  teams: ['Finance', 'Operations'],
};

export function applySampleGoalLinks(requests, { enabled = true } = {}) {
  return requests.map((r, idx) => {
    if (!enabled) return { ...r, goalLinked: null, goals: [], goalProvenance: 'UNKNOWN' };
    const entry = SAMPLE_GOAL_LINKS[r.id];
    if (entry) {
      return { ...r, goalLinked: entry.goalLinked, goals: entry.goals, goalProvenance: 'DEMO_GRAPH' };
    }
    // For live Jira issues when the user clicks "Use sample graph" on an empty site:
    const linked = idx % 5 !== 1 && idx % 5 !== 3;
    return {
      ...r,
      goalLinked: linked,
      goals: linked ? [SAMPLE_GOALS[idx % SAMPLE_GOALS.length]] : [],
      goalProvenance: 'DEMO_GRAPH',
    };
  });
}
