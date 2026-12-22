// What the drafts would change for each business team, computed by the engine on the sample ledger.
import { compilePolicy } from '../../../src/engine/policy-compiler.js';
import { replay } from '../../../src/engine/replay-engine.js';
import { Q4_FINANCE_LEDGER, SAMPLE_POLICIES } from '../../../src/data/q4-finance-ledger.js';
import { shapeOf, VERDICT_WORDS } from '../workspace/model.js';

export const SHOWN = 4;

const inTeam = (team) => (request) => (request.teams ?? []).includes(team);
const outsideVendor = (request) => request.vendorStatus === 'new' || request.vendorStatus === 'unverified';

const ROLES = [
  {
    id: 'finance', name: 'Finance', policyId: 'q1-2027',
    list: 'requests that leave the Finance queue',
    scope: () => true,
    picks: (trace) => trace.flipped && trace.previousOutcome === 'NEEDS_FINANCE',
    headline: ({ result }) => ({
      figure: `${result.finance.before} to ${result.finance.after}`,
      caption: 'Finance reviews under the whole draft, for the same quarter of requests',
      note: `${result.finance.undecided} more cannot be decided yet and are not counted.`,
    }),
  },
  {
    id: 'marketing', name: 'Marketing', policyId: 'q1-2027',
    list: 'Marketing requests that change',
    scope: inTeam('Marketing'),
    picks: (trace) => trace.flipped,
    headline: ({ picked, scoped }) => ({
      figure: `${picked.length} of ${scoped.length}`,
      caption: 'Marketing requests get a different answer under the whole draft',
    }),
  },
  {
    id: 'support', name: 'Support operations', policyId: 'fast-track',
    list: 'Support requests that change',
    scope: inTeam('Support'),
    picks: (trace) => trace.flipped,
    headline: ({ picked, scoped }) => ({
      figure: `${picked.length} of ${scoped.length}`,
      caption: 'Support requests get a different answer under the whole fast track draft',
    }),
  },
  {
    id: 'legal', name: 'Legal and procurement', policyId: 'q1-2027',
    list: 'requests that are newly refused',
    scope: outsideVendor,
    picks: (trace) => trace.rehearsedOutcome === 'REFUSED' && trace.previousOutcome !== 'REFUSED',
    headline: ({ picked, scoped }) => ({
      figure: `${picked.length} of ${scoped.length}`,
      caption: 'Requests from new or unverified vendors are newly refused under the whole draft',
    }),
  },
];

/* The sentence behind most of the picked requests. */
function leadingClause(ast, picked) {
  const tally = new Map();
  for (const { trace } of picked) tally.set(trace.matchedClauseId, (tally.get(trace.matchedClauseId) ?? 0) + 1);
  const rank = (clause) => tally.get(clause.id) ?? 0;
  return ast.clauses.filter((c) => rank(c) && c.kind === 'rule').sort((a, b) => rank(b) - rank(a) || a.index - b.index)[0]
    ?? ast.clauses.find((c) => rank(c)) ?? null;
}

export function rolesModel({ requests = Q4_FINANCE_LEDGER, policies = SAMPLE_POLICIES } = {}) {
  const knownTeams = [...new Set(requests.flatMap((r) => r.teams ?? []))].sort();
  const runs = new Map();
  const run = (policyId) => {
    if (!runs.has(policyId)) {
      const policy = policies.find((p) => p.id === policyId);
      if (!policy) return null;
      const ast = compilePolicy(policy.text, { knownTeams });
      runs.set(policyId, { policy, ast, result: replay({ draft: ast, requests, announcementTeam: policy.announcementTeam }) });
    }
    return runs.get(policyId);
  };

  return ROLES.flatMap((role) => {
    const found = run(role.policyId);
    if (!found) return [];
    const byId = new Map(found.result.traces.map((t) => [t.requestId, t]));
    const scoped = requests.filter(role.scope);
    const picked = scoped
      .map((request) => ({ request, trace: byId.get(request.id) }))
      .filter(({ trace }) => role.picks(trace))
      .sort((a, b) => a.request.id.localeCompare(b.request.id));
    const clause = leadingClause(found.ast, picked);
    // Lead with the requests that the quoted sentence itself decided.
    const ordered = [...picked].sort((a, b) => (b.trace.matchedClauseId === clause?.id) - (a.trace.matchedClauseId === clause?.id));
    return [{
      id: role.id,
      name: role.name,
      policyId: role.policyId,
      policyTitle: found.policy.title,
      sentence: clause?.rawText ?? '',
      sentenceLabel: `One of ${found.ast.clauses.filter((c) => c.enabled).length} sentences in this draft`,
      listLabel: picked.length > SHOWN ? `${SHOWN} of ${picked.length} ${role.list}` : `The ${picked.length} ${role.list}`,
      ...role.headline({ result: found.result, picked, scoped }),
      count: picked.length,
      scopeCount: scoped.length,
      rows: ordered.slice(0, SHOWN).map(({ request, trace }) => ({
        id: request.id,
        key: request.key,
        summary: request.summary,
        amount: request.amount,
        before: VERDICT_WORDS[trace.previousOutcome] ?? 'No record',
        after: VERDICT_WORDS[trace.rehearsedOutcome],
        kind: shapeOf(trace),
      })),
      requestId: ordered[0]?.request.id ?? null,
    }];
  });
}
