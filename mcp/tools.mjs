// The four read-only tools. Every number comes from the deterministic engine in src/engine,
// called the same way the web model and the Forge handlers call it.
import { compilePolicy, toggleClause } from '../src/engine/policy-compiler.js';
import { replay, computeGraphImpact } from '../src/engine/replay-engine.js';
import { suggestFixes, FIX_GOALS } from '../src/engine/smallest-fix.js';
import { POLICY_PACKS, DEFAULT_PACK_ID, getPolicyPack, applyPackGoalLinks } from '../src/data/policy-packs.js';

export const LIMITS = { policyChars: 10000, requests: 500 };

/* A failure the caller can fix: returned as a tool result with isError. */
export class ToolError extends Error {}

const str = (maxLength, description) => ({ type: 'string', minLength: 1, maxLength, ...(description && { description }) });
const num = (description) => ({ type: ['number', 'null'], minimum: 0, maximum: 1e12, ...(description && { description }) });
const flag = { type: ['boolean', 'null'] };
const OUTCOMES = ['AUTO_APPROVED', 'NEEDS_FINANCE', 'NEEDS_VP', 'REFUSED'];

const REQUEST_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  properties: {
    id: str(100),
    key: str(100),
    summary: { type: 'string', maxLength: 500 },
    amount: num(),
    currency: str(3, 'Defaults to USD.'),
    percent: num(),
    days: num(),
    attendees: { type: ['integer', 'null'], minimum: 0, maximum: 1000000 },
    teams: { type: ['array', 'null'], maxItems: 20, items: str(100) },
    vendorStatus: { type: ['string', 'null'], maxLength: 100 },
    category: { type: ['string', 'null'], maxLength: 100 },
    recurring: flag,
    emergency: flag,
    goalLinked: flag,
    goals: {
      type: 'array',
      maxItems: 20,
      items: { type: 'object', additionalProperties: false, properties: { state: { type: ['string', 'null'], maxLength: 40 }, name: { type: 'string', maxLength: 200 } } },
    },
    previousOutcome: { type: ['string', 'null'], enum: [...OUTCOMES, null], description: 'What was decided at the time. Without it the request cannot count as changed.' },
  },
};

const PACK = { type: 'string', enum: POLICY_PACKS.map((p) => p.id), description: `Bundled sample pack. Defaults to ${DEFAULT_PACK_ID}.` };
const POLICY_PROPS = {
  policyText: str(LIMITS.policyChars, 'Policy in plain English. Give this or policyId.'),
  policyId: str(60, `Id of a draft bundled with the pack. Give this or policyText. Drafts: ${POLICY_PACKS.map((p) => `${p.id}: ${p.policies.map((d) => d.id).join(', ')}`).join('; ')}.`),
  pack: PACK,
};
const REPLAY_PROPS = {
  ...POLICY_PROPS,
  requests: { type: 'array', minItems: 1, maxItems: LIMITS.requests, items: REQUEST_SCHEMA, description: 'Your own requests. Without them the sample pack is used.' },
  announcementTeam: str(100),
  disabledClauseIds: { type: 'array', maxItems: 100, items: str(20), description: 'Sentences to switch off, such as c3.' },
};
const input = (properties) => ({ type: 'object', additionalProperties: false, properties });

/* Picks the pack, the policy and the requests, and compiles. */
function prepare(args) {
  const pack = getPolicyPack(args.pack ?? DEFAULT_PACK_ID);
  if ((args.policyText === undefined) === (args.policyId === undefined)) throw new ToolError('Give exactly one of policyText or policyId.');
  let draft = null;
  if (args.policyId !== undefined) {
    draft = pack.policies.find((p) => p.id === args.policyId);
    if (!draft) throw new ToolError(`The ${pack.id} pack has no policy "${args.policyId}". It has: ${pack.policies.map((p) => p.id).join(', ')}.`);
  }
  const own = args.requests ?? null;
  const requests = own
    ? own.map((r) => ({ ...r, amount: r.amount ?? null, currency: r.currency ?? 'USD' }))
    : applyPackGoalLinks(pack.requests, pack.id);
  if (new Set(requests.map((r) => r.id)).size !== requests.length) throw new ToolError('Request ids must be unique.');
  const knownTeams = [...new Set([
    ...getPolicyPack(DEFAULT_PACK_ID).requests.flatMap((r) => r.teams ?? []),
    ...pack.requests.flatMap((r) => r.teams ?? []),
    ...requests.flatMap((r) => r.teams ?? []),
  ])].sort();
  let ast = compilePolicy(args.policyText ?? draft.text, { knownTeams });
  for (const id of args.disabledClauseIds ?? []) {
    if (!ast.clauses.some((c) => c.id === id)) throw new ToolError(`The policy has no sentence "${id}".`);
    ast = toggleClause(ast, id, false);
  }
  return {
    pack, ast, requests, knownTeams,
    announcementTeam: args.announcementTeam ?? draft?.announcementTeam ?? null,
    spaceTeams: own ? null : pack.spaceTeams.teams,
    origin: {
      dataSource: own ? 'caller' : 'sample',
      ...(!own && { pack: pack.id }),
      ...(draft && { policyId: draft.id }),
    },
  };
}

const notUnderstood = (ast) => ast.clauses
  .filter((c) => c.enabled !== false && c.kind === 'unparsed')
  .map((c) => ({ id: c.id, sentence: c.rawText }));

function compile(args) {
  const { ast, pack } = prepare(args);
  return {
    dataSource: args.policyId === undefined ? 'caller' : 'sample',
    ...(args.policyId !== undefined && { pack: pack.id, policyId: args.policyId }),
    clauses: ast.clauses.filter((c) => c.kind !== 'unparsed').map((c) => ({
      id: c.id, sentence: c.rawText, kind: c.kind, verdict: c.verdict, ...(c.approver && { approver: c.approver }),
      conditions: c.conditions, exceptions: c.exceptions.map((x) => ({ sentence: x.rawText, conditions: x.conditions })),
    })),
    notUnderstood: notUnderstood(ast),
    diagnostics: ast.diagnostics.map(({ code, severity, message, clauseIds }) => ({ code, severity, message, clauseIds })),
  };
}

function replayPolicy(args) {
  const { ast, requests, announcementTeam, spaceTeams, origin } = prepare(args);
  const { traces, summary } = replay({ draft: ast, requests, announcementTeam, spaceTeams });
  const byId = new Map(requests.map((r) => [r.id, r]));
  const sentences = new Map(ast.clauses.map((c) => [c.id, c.rawText]));
  return {
    ...origin,
    total: summary.total,
    changed: summary.flipped,
    amountAffectedUSD: summary.flippedAmount,
    undecided: summary.undecided,
    undecidedAmountUSD: summary.undecidedAmount,
    outcomes: summary.byOutcome,
    changesByDirection: summary.byDirection,
    ...(summary.otherCurrencies && { otherCurrencies: summary.otherCurrencies }),
    requests: traces.map((t) => {
      const r = byId.get(t.requestId);
      return {
        id: t.requestId,
        summary: r.summary ?? null,
        amount: t.amount,
        currency: r.currency,
        before: t.previousOutcome,
        after: t.rehearsedOutcome,
        changed: t.flipped,
        decidingSentenceId: t.matchedClauseId,
        // For an undecided request this is the first sentence that could not be checked.
        decidingSentence: sentences.get(t.matchedClauseId) ?? null,
        missingFacts: t.missingFacts,
        ...(t.approver && { approver: t.approver }),
      };
    }),
    notUnderstood: notUnderstood(ast),
  };
}

function findSmallestFix(args) {
  const { ast, requests, announcementTeam, knownTeams, origin } = prepare(args);
  const goal = args.goal ?? 'fewer_finance';
  const found = suggestFixes({ ast, requests, goal, announcementTeam, knownTeams, limit: args.limit ?? 3 });
  return {
    ...origin,
    goal,
    testedCount: found.testedCount,
    before: found.baseMetric,
    suggestions: found.suggestions.map((s) => ({
      kind: s.kind, sentenceId: s.clauseId, change: s.label, before: s.goalBefore, after: s.goalAfter,
      otherAnswersMoved: s.otherAnswersMoved, changed: s.summary.flipped, undecided: s.summary.undecided,
      policyText: s.nextText, disabledClauseIds: s.disabledClauseIds,
    })),
    basis: found.honestNote,
    message: found.message,
  };
}

function measureGraphImpact(args) {
  const { ast, requests, announcementTeam, spaceTeams, origin } = prepare(args);
  const impact = computeGraphImpact({ draft: ast, requests, announcementTeam, spaceTeams });
  const u = impact.undecided;
  const step = (name, undecided) => ({ step: name, undecided, answersLost: undecided - u.full });
  return {
    ...origin,
    total: requests.length,
    steps: [
      step('with_graph', u.full),
      step('without_teams', u.withoutTeams),
      step('without_goals', u.withoutGoals),
      step('without_graph', u.withoutGraph),
      ...(u.withoutHealth !== undefined ? [step('without_goal_health', u.withoutHealth)] : []),
    ],
  };
}

const NOTE = 'Read-only. Makes no network call and reads no Jira site: it works on bundled invented sample data or on requests you supply.';
const obj = { type: 'object' };
const list = { type: 'array', items: obj };
const int = { type: 'integer' };
const output = (properties, required = Object.keys(properties)) => ({
  type: 'object',
  properties: { dataSource: { type: 'string', enum: ['sample', 'caller'] }, ...properties },
  required: ['dataSource', ...required],
});

const tool = (name, title, description, inputSchema, outputSchema, run) => ({
  definition: {
    name, title, description: `${description} ${NOTE}`, inputSchema, outputSchema,
    annotations: { title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  run,
});

export const TOOLS = [
  tool('rehearsal_compile_policy', 'Compile a spending policy',
    'Turns policy text into structured sentences and lists the sentences it did not understand.',
    input(POLICY_PROPS),
    output({ clauses: list, notUnderstood: list, diagnostics: list }),
    compile),
  tool('rehearsal_replay_policy', 'Replay a policy against past requests',
    'Says how many past requests would be answered differently, the amount affected, what is undecided, and for each request the answer before and after with the deciding sentence.',
    input(REPLAY_PROPS),
    output({ total: int, changed: int, amountAffectedUSD: { type: 'number' }, undecided: int, undecidedAmountUSD: { type: 'number' }, outcomes: obj, changesByDirection: obj, requests: list, notUnderstood: list }),
    replayPolicy),
  tool('rehearsal_find_smallest_fix', 'Find the smallest fix',
    'Tests single edits to the policy and returns the ones that best reach the goal while moving the fewest other answers.',
    input({ ...REPLAY_PROPS, goal: { type: 'string', enum: Object.keys(FIX_GOALS), description: 'Defaults to fewer_finance.' }, limit: { type: 'integer', minimum: 1, maximum: 5 } }),
    output({ goal: { type: 'string' }, testedCount: int, before: int, suggestions: list, basis: { type: 'string' }, message: { type: ['string', 'null'] } }),
    findSmallestFix),
  tool('rehearsal_measure_graph_impact', 'Measure what the graph settles',
    'Replays with team and goal links, without teams, without goals and without both, and counts the undecided requests at each step.',
    input(REPLAY_PROPS),
    output({ total: int, steps: list }),
    measureGraphImpact),
];
