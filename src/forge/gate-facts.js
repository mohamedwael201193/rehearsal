// Teamwork Graph facts for one request, shared by the issue panel, the signing step and the workflow gate.
// A fact is known only from a read that finished. Everything else stays null, and the gate blocks on it.
import { usesGoalHealth } from '../engine/replay-engine.js';
import { attachGoalStates, goalFacts } from './goal-health.js';
import { capNeeds } from './history.js';
import { needsConsent } from './http.js';
import { FACTS_SCHEMA, signatureValid } from './approval-receipt.js';

export const NO_GRAPH_FACTS = Object.freeze({ teams: null, goalLinked: null, goals: [] });

const active = (ast) => (ast?.clauses ?? []).filter((c) => c.enabled !== false);
const conditionsOf = (ast) => active(ast).flatMap((c) => [c.conditions, ...(c.exceptions ?? []).map((x) => x.conditions)]).filter(Boolean);

/* Which graph facts the published sentences depend on. */
export function graphNeeds(ast) {
  const all = conditionsOf(ast);
  const caps = capNeeds(ast);
  const health = usesGoalHealth(ast);
  return {
    teams: caps.teams || all.some((c) => c.teams?.length),
    goals: caps.goals || health || all.some((c) => c.goalLinked !== null && c.goalLinked !== undefined),
    health,
  };
}

/* Reads the facts this rule needs with the given graph client. Never throws: a failed read is an unknown fact. */
export async function readGraphFacts({ twg, ast, request, cloudId, viewerId = null, overrides = {}, timeLimitMs = 5000 }) {
  const need = graphNeeds(ast);
  const out = { ...NO_GRAPH_FACTS };
  const requester = request.requester?.accountId;
  const started = Date.now();
  const left = () => Math.max(1, timeLimitMs - (Date.now() - started));
  await Promise.all([
    (async () => {
      if (!need.teams || !requester) return;
      try {
        const found = await twg.resolveTeams([requester], { viewerId, overrides, timeLimitMs: left() });
        out.teams = found.byAccount[requester]?.teams ?? null;
      } catch { /* unknown */ }
    })(),
    (async () => {
      if (!need.goals) return;
      try {
        const found = goalFacts(await twg.requestGoals([request.id], { cloudId, timeLimitMs: left() }), request.id);
        let goals = found.goals;
        if (need.health && goals.length) {
          [{ goals }] = (await attachGoalStates([{ id: request.id, ...found }], { twg, limit: Infinity, timeLimitMs: left() })).requests;
        }
        Object.assign(out, { goalLinked: found.goalLinked, goals });
      } catch { /* unknown */ }
    })(),
  ]);
  return out;
}

/* Team and goal facts for earlier requests, with this client's access, only when a cap counts by them. */
export async function historyFacts(ast, history, { twg, viewerId = null, cloudId }) {
  const needs = capNeeds(ast);
  let out = history;
  if (needs.teams) {
    const res = await twg.resolveTeams(out.map((r) => r.requester?.accountId), { viewerId, timeLimitMs: 3000 });
    out = out.map((r) => ({ ...r, teams: res.byAccount[r.requester?.accountId]?.teams ?? null }));
  }
  if (needs.goals) {
    const res = await twg.requestGoals(out.map((r) => r.id), { cloudId, timeLimitMs: 3000 });
    out = out.map((r) => ({ ...r, ...goalFacts(res, r.id) }));
    if (usesGoalHealth(ast)) {
      out = (await attachGoalStates(out, { twg, needsConsent, limit: Infinity, timeLimitMs: 2000 })).requests;
    }
  }
  return out;
}

/* Only what a sentence reads: goal names never leave the graph read. */
export const compactFacts = (facts) => ({
  teams: facts.teams ? [...facts.teams].sort() : null,
  goalLinked: facts.goalLinked ?? null,
  goals: (facts.goals ?? []).map((g) => ({ id: String(g.id), state: g.state ?? null })),
});

/* Facts a signed-in person's session read earlier, if the app signed them for this issue and rule and they are fresh. */
export function signedFacts(record, { secret, issueKey, rule, requesterId, now }) {
  if (!signatureValid(secret, record)) return null;
  const b = record.body;
  if (b.schema !== FACTS_SCHEMA || b.issueKey !== issueKey || b.policyDigest !== rule.digest || b.requester !== requesterId) return null;
  if (!(Date.parse(b.expiresAt) > now)) return null;
  return b.facts;
}

/* A live fact wins. A signed one fills only what the live read left unknown. */
export function mergeFacts(live, signed) {
  const goals = live.goalLinked === null ? signed : live;
  // Health that the live read could not see may come from the signed read of the same goal.
  const known = new Map((signed?.goals ?? []).map((g) => [g.id, g.state]));
  return {
    teams: live.teams ?? signed?.teams ?? null,
    goalLinked: goals?.goalLinked ?? null,
    goals: (goals?.goals ?? []).map((g) => ({ ...g, state: g.state ?? known.get(String(g.id)) ?? null })),
  };
}
