/* Small shared facts about drafts. */
import { patchClauseTeam, patchClauseThreshold } from '../../../../src/engine/policy-compiler.js';
import { formatThreshold, THRESHOLD_UNITS } from '../../../../src/engine/units.js';

export const EXAMPLE = [
  'Gift cards are always refused.',
  'Purchases over $500 from unverified vendors are refused.',
  'Marketing requests under $2,000 from approved vendors are auto-approved.',
  'Purchases over $5,000 need VP approval.',
  'Everything else needs Finance approval.',
].join('\n');

export const ANSWERS = [
  ['AUTO_APPROVED', 'Approved'], ['NEEDS_FINANCE', 'Finance'], ['NEEDS_VP', 'VP'], ['REFUSED', 'Refused'], ['UNDECIDED', 'Undecided'],
];

export const draftTitle = (p) => p.title.replace(/\s*\(draft\)$/i, '');

/* "Write your own" keeps what was typed before, else starts from the draft on screen. */
export function startWriting(r) {
  if (r.policyId === 'custom') return;
  if (r.hasCustom) r.selectPolicy('custom');
  else r.setCustomText(r.ast.source);
}

export const EDITABLE = [...THRESHOLD_UNITS, 'cap', 'team'];

export const showValue = (token, value) => (token.type === 'team'
  ? value : formatThreshold(value, token.type === 'cap' ? 'amount' : token.type, { currency: token.currency ?? 'USD' }));

/* The draft with one token changed, or null when the compiler refuses the value. */
export function patched(ast, clauseId, index, value) {
  const from = ast.clauses.find((c) => c.id === clauseId)?.tokens[index];
  if (!from) return null;
  try {
    return from.type === 'team'
      ? patchClauseTeam(ast, clauseId, from.value, value)
      : patchClauseThreshold(ast, clauseId, from.field, value, from.type);
  } catch {
    return null;
  }
}

/* The sentence with an amount that moves the most answers: the first thing worth dragging. */
export function tellingToken(ast, traces) {
  const moved = new Map();
  for (const t of traces) if (t.flipped) moved.set(t.matchedClauseId, (moved.get(t.matchedClauseId) ?? 0) + 1);
  let best = null;
  for (const clause of ast.clauses) {
    if (!clause.enabled || clause.kind === 'unparsed') continue;
    const index = clause.tokens.findIndex((t) => (t.type === 'amount' && !t.scope) || t.type === 'cap');
    if (index < 0) continue;
    const score = moved.get(clause.id) ?? 0;
    if (!best || score > best.score) best = { key: `${clause.id}:${index}`, score };
  }
  return best?.key ?? null;
}
