// How much of a draft was understood. Every surface reads this before it shows an outcome.
import { suggestWording } from './suggest-wording.js';

const enabled = (ast) => (ast?.clauses ?? []).filter((c) => c.enabled !== false);
const decides = (clause) => clause.kind === 'rule' || clause.kind === 'fallback';

export const hasDecisionRule = (ast) => enabled(ast).some(decides);

export function policyStatus(ast) {
  const clauses = enabled(ast);
  const decisionRules = clauses.filter(decides).length;
  const notUnderstood = clauses.filter((c) => c.kind === 'unparsed').map((c) => ({
    id: c.id,
    sentence: c.rawText,
    reason: (ast.diagnostics ?? []).find((d) => ['UNPARSED_CLAUSE', 'AMBIGUOUS_WORDING'].includes(d.code) && d.clauseIds?.includes(c.id))?.message
      ?? 'This sentence was not understood.',
    suggestion: suggestWording(c.rawText, { knownTeams: ast.knownTeams ?? [] }) ?? null,
  }));
  const canReplay = decisionRules > 0;
  const complete = notUnderstood.length === 0;
  const count = notUnderstood.length;
  let message = null;
  if (!canReplay) {
    message = count
      ? 'No sentence in this draft was understood as an approval rule, so nothing was replayed. Reword the sentences below.'
      : 'This draft has no approval rule, so nothing was replayed. Add a sentence that says who approves what.';
  } else if (!complete) {
    message = `${count} ${count === 1 ? 'sentence was' : 'sentences were'} not understood and ${count === 1 ? 'is' : 'are'} left out of these results.`;
  }
  return {
    canReplay, complete, decisionRules,
    requirements: clauses.filter((c) => c.kind === 'requirement' || c.requires?.length).length,
    notUnderstood, message,
  };
}

/* The same three answers for the resolvers, the Rovo actions and the MCP tools. */
export function readStatus(ast) {
  const { canReplay, complete, message, notUnderstood } = policyStatus(ast);
  return { status: !canReplay ? 'NEEDS_WORDING' : complete ? 'COMPLETE' : 'PARTIAL', message, notUnderstood };
}
