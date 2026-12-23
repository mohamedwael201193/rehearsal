// Scores what the app shows after the second reading, along the product's own path: the sentences it did not read as a
// deciding rule are put to two models, code checks both answers, two of three readers must agree, and the person is taken
// to accept what is offered and to leave out what both models call a remark. Without agreement the sentence stays unread.
import { compilePolicy, secondReading, wantsSecondReading } from '../src/engine/policy-compiler.js';
import { UNSURE, checkReading, sentenceKey } from '../src/engine/assisted-reading.js';
import { compareReading } from './policy-sentence-score.mjs';

/* The texts the app would send for one sentence. */
export const askedFor = (sentence) => compilePolicy(sentence).clauses.filter(wantsSecondReading).map((c) => c.rawText);

/* `answers`: both raw model answers by sentenceKey. Returns the clauses on screen afterwards. */
export function clausesAfter(sentence, answers) {
  const readings = {};
  const remarks = new Set();
  for (const text of askedFor(sentence)) {
    const key = sentenceKey(text);
    if (!answers[key]) continue;
    const settled = secondReading(text, answers[key]);
    if (settled.notARule) remarks.add(text);
    else readings[key] = settled.proposal ?? UNSURE;
  }
  return compilePolicy(sentence, { readings }).clauses.filter((c) => !remarks.has(c.rawText));
}

/* The path as it was for the third set: one model, no agreement needed, and only open or word-for-word sentences asked. */
export function clausesAfterOne(sentence, proposals) {
  const readings = {};
  const remarks = new Set();
  const open = (c) => c.kind === 'unparsed' || c.verbatim;
  for (const text of compilePolicy(sentence).clauses.filter(open).map((c) => c.rawText)) {
    const key = sentenceKey(text);
    if (!proposals[key]) continue;
    const checked = checkReading(text, proposals[key]);
    if (checked.body) readings[key] = proposals[key];
    if (checked.notARule) remarks.add(text);
  }
  return compilePolicy(sentence, { readings }).clauses.filter((c) => !(remarks.has(c.rawText) && open(c) && !c.assisted));
}

export function scoreBoth(sentences, answers) {
  const score = (clausesOf) => {
    const results = sentences.map(({ id, sentence, expected }) => ({ id, ...compareReading(expected, clausesOf(sentence)) }));
    const among = (rule, result) => sentences.filter((s, i) => Boolean(s.expected) === rule && results[i].result === result).length;
    return {
      rules: { total: sentences.filter((s) => s.expected).length, correct: among(true, 'correct'), notUnderstood: among(true, 'not_understood'), wrong: among(true, 'wrong') },
      sentencesWithoutARule: { total: sentences.filter((s) => !s.expected).length, leftAlone: among(false, 'correct'), wrong: among(false, 'wrong') },
      results,
    };
  };
  return { alone: score((s) => compilePolicy(s).clauses), withSecondReading: score((s) => clausesAfter(s, answers)) };
}
