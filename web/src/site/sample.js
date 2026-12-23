// Replays of the built-in sample packs, computed here so the page never writes to the visitor's own draft.
import { compilePolicy } from '../../../src/engine/policy-compiler.js';
import { usesGoalHealth } from '../../../src/engine/replay-engine.js';
import { getPolicyPack } from '../../../src/data/policy-packs.js';
import { activeSpaceTeamsFor, applyGraphEdges, localGraphImpact, localReplay, withoutGoalHealth } from '../rehearsalModel.js';

export const NO_EDGES = { teams: false, goals: false, health: false, space: false };

export function loadSample(packId, policyId) {
  const pack = getPolicyPack(packId);
  const policy = pack.policies.find((p) => p.id === policyId);
  const knownTeams = [...new Set(pack.requests.flatMap((q) => q.teams ?? []))].sort();
  const ast = compilePolicy(policy.text, { knownTeams });
  return { pack, policy, ast };
}

const clauseSets = (ast) => ast.clauses.filter((c) => c.enabled !== false)
  .flatMap((c) => [c.conditions, ...(c.exceptions ?? []).map((x) => x.conditions)]);

/* Which graph links the draft's sentences actually read. */
export function reads(ast) {
  const sets = clauseSets(ast);
  return {
    teams: sets.some((s) => s?.teams?.length),
    goals: sets.some((s) => s?.goalLinked != null || s?.goalHealth?.length),
    health: usesGoalHealth(ast),
  };
}

export function replayWithEdges({ pack, policy, ast }, off) {
  const requests = withoutGoalHealth(
    applyGraphEdges(pack.requests, { disabledEdges: off, isLedger: true, packId: pack.id }),
    Boolean(off.health),
  );
  const spaceTeams = activeSpaceTeamsFor({ disabledEdges: off, isLedger: true, packId: pack.id });
  const result = localReplay({
    ast, requests, announcementTeam: policy.announcementTeam, simulateEmpty: off.teams, spaceTeams,
  });
  return { requests, result, spaceTeams };
}

export function graphImpactOf({ pack, policy, ast }) {
  const requests = applyGraphEdges(pack.requests, { isLedger: true, packId: pack.id });
  return localGraphImpact({ ast, baseRequests: requests, announcementTeam: policy.announcementTeam, spaceTeams: pack.spaceTeams.teams });
}
