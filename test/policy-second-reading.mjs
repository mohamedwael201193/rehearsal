// Scores what the app shows after the second reading, along the product's own path: only sentences its reader left
// open are asked about, code checks each answer, and the person is taken to accept what passes and to leave out
// what the model calls a remark. An answer that fails the check changes nothing.
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { checkReading, sentenceKey } from '../src/engine/assisted-reading.js';
import { compareReading } from './policy-sentence-score.mjs';

const open = (clause) => clause.kind === 'unparsed' || clause.verbatim;
/* The texts the app would send for one sentence. */
export const askedFor = (sentence) => compilePolicy(sentence).clauses.filter(open).map((c) => c.rawText);

/* `proposals`: raw model answers by sentenceKey. Returns the clauses on screen afterwards. */
export function clausesAfter(sentence, proposals) {
  const first = compilePolicy(sentence).clauses;
  const readings = {};
  const remarks = new Set();
  for (const text of first.filter(open).map((c) => c.rawText)) {
    const key = sentenceKey(text);
    if (!proposals[key]) continue;
    const checked = checkReading(text, proposals[key]);
    if (checked.body) readings[key] = proposals[key];
    if (checked.notARule) remarks.add(text);
  }
  return compilePolicy(sentence, { readings }).clauses.filter((c) => !(remarks.has(c.rawText) && open(c) && !c.assisted));
}

export function scoreBoth(sentences, proposals) {
  const score = (clausesOf) => {
    const results = sentences.map(({ id, sentence, expected }) => ({ id, ...compareReading(expected, clausesOf(sentence)) }));
    const among = (rule, result) => sentences.filter((s, i) => Boolean(s.expected) === rule && results[i].result === result).length;
    return {
      rules: { total: sentences.filter((s) => s.expected).length, correct: among(true, 'correct'), notUnderstood: among(true, 'not_understood'), wrong: among(true, 'wrong') },
      sentencesWithoutARule: { total: sentences.filter((s) => !s.expected).length, leftAlone: among(false, 'correct'), wrong: among(false, 'wrong') },
      results,
    };
  };
  return { alone: score((s) => compilePolicy(s).clauses), withSecondReading: score((s) => clausesAfter(s, proposals)) };
}
