// Compares what the compiler read with a hand-labelled reading. Used for both halves of the sentence set.
import { compilePolicy } from '../src/engine/policy-compiler.js';

const DECIDES = new Set(['rule', 'fallback']);
const words = (s) => (String(s).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !['the', 'a', 'an', 'of', 'your', 'or', 'and'].includes(w));
const PROHIBITION = new Set(['prohibited']);

/* Whether one expected action is structured in any of the clauses. */
function hasAction(action, clauses) {
  const duty = (test) => clauses.some((c) => c.requires?.some(test));
  if (action.type === 'approval') {
    if (!action.who) return duty((r) => r.type === 'approval') || clauses.some((c) => DECIDES.has(c.kind) && c.verdict !== 'REFUSED');
    const named = clauses.flatMap((c) => [...(DECIDES.has(c.kind) ? c.approvers ?? (c.approver ? [c.approver] : []) : []), ...(c.requires ?? []).flatMap((r) => r.approvers ?? [])]);
    const have = new Set(words(named.join(' ')));
    return words(action.who).every((w) => have.has(w));
  }
  if (PROHIBITION.has(action.type)) return clauses.some((c) => c.verdict === 'REFUSED') || duty((r) => r.type === 'conduct');
  if (action.type === 'quotes') return duty((r) => r.type === 'quotes' && (action.count == null || r.count === action.count));
  if (action.type === 'other') return duty((r) => ['other', 'permission', 'conduct'].includes(r.type));
  return duty((r) => r.type === action.type);
}

/* Actions the clauses carry that the label does not. */
function extraActions(expected, clauses) {
  const types = new Set(expected.actions.map((a) => a.type));
  const extra = [];
  for (const c of clauses) {
    if (c.verdict === 'REFUSED' && !types.has('prohibited')) extra.push('refuses, which the label does not say');
    if (c.verdict === 'AUTO_APPROVED') extra.push('waives approval');
    if (c.verdict?.startsWith('NEEDS') && !types.has('approval')) extra.push('asks for an approval the label does not have');
    for (const r of c.requires ?? []) {
      const ok = types.has(r.type) || (r.type === 'conduct' && types.has('prohibited')) || (['permission', 'conduct'].includes(r.type) && types.has('other'));
      if (!ok) extra.push(`adds a duty: ${r.type}`);
    }
  }
  return extra;
}

/* { result: 'correct' | 'not_understood' | 'wrong', differences: string[] }. `expected` is null for a
   sentence that states no rule; leaving such a sentence unread is correct. */
export function compareReading(expected, clauses) {
  const read = clauses.filter((c) => c.kind !== 'unparsed' && c.kind !== 'setting');
  if (expected === null) {
    return read.length ? { result: 'wrong', differences: ['a sentence that states no rule was read as one'] } : { result: 'correct', differences: [] };
  }
  if (!read.length) return { result: 'not_understood', differences: [] };
  // Part of the sentence was reported as unread: safe, but the rule was not understood.
  const partly = clauses.some((c) => c.kind === 'unparsed');
  const differences = [];
  const amounts = read.map((c) => c.conditions.amount).filter(Boolean);
  const want = expected.amount;
  if (!want && amounts.length) differences.push('applies an amount the label does not have');
  if (want) {
    const got = amounts[0];
    if (!got) differences.push('the amount is missing');
    else {
      for (const side of ['min', 'max']) {
        if (got[side] !== want[side]) differences.push(`${side} is ${got[side]}, expected ${want[side]}`);
        else if (want[side] !== null && got[`${side}Inclusive`] !== want[`${side}Inclusive`]) differences.push(`${side} inclusivity differs`);
      }
      if ((got.currency ?? 'USD') !== want.currency) differences.push(`currency is ${got.currency ?? 'USD'}, expected ${want.currency}`);
      if (got.per && got.per !== want.per) differences.push(`basis is ${got.per}`);
    }
  }
  for (const action of expected.actions) {
    if (!hasAction(action, read)) differences.push(`action missing: ${action.type}${action.who ? ` by ${action.who}` : ''}${action.count ? ` x${action.count}` : ''}`);
  }
  differences.push(...extraActions(expected, read));
  const exceptions = read.flatMap((c) => c.exceptions);
  if (Boolean(expected.exceptions) !== Boolean(exceptions.length)) differences.push(expected.exceptions ? 'the exception is missing' : 'adds an exception');
  // Kept whole and shown, but without saying which kind of duty it is: nothing false is applied, and it is a miss.
  const untyped = read.every((c) => c.verbatim && c.requires.every((r) => ['other', 'permission', 'conduct'].includes(r.type)));
  if (untyped && differences.length && differences.every((d) => /^(?:action missing|adds a duty)/.test(d))) return { result: 'not_understood', differences: ['kept in its own words; the kind of duty was not recognised'] };
  if (!differences.length && partly) return { result: 'not_understood', differences: ['only part of it was read; the rest was reported'] };
  return { result: differences.length ? 'wrong' : 'correct', differences };
}

/* Scores a list of { id, sentence, expected } and counts the three outcomes. */
export function scoreSentences(sentences) {
  const counts = { correct: 0, not_understood: 0, wrong: 0, correctNonRules: 0 };
  const results = sentences.map(({ id, sentence, expected }) => {
    const result = compareReading(expected, compilePolicy(sentence).clauses);
    counts[result.result] += 1;
    if (expected === null && result.result === 'correct') counts.correctNonRules += 1;
    return { id, sentence, ...result };
  });
  return { counts, results };
}
