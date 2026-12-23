// A draft's first "auto-approve up to" amount, and the same draft with that amount changed.
import { patchClauseThreshold } from '../../../src/engine/policy-compiler.js';
import { localReplay } from '../rehearsalModel.js';
import { sliderSpec } from '../workspace/model.js';

export function approvalLimit(ast) {
  for (const clause of ast?.clauses ?? []) {
    if (clause.enabled === false || clause.verdict !== 'AUTO_APPROVED') continue;
    const token = clause.tokens.find((t) => t.type === 'amount' && t.field === 'max' && t.scope !== 'exception');
    if (token) return { clause, token, spec: sliderSpec(token.value) };
  }
  return null;
}

export function replayAt({ ast, limit, value, requests, announcementTeam, spaceTeams, overrides }) {
  let next = ast;
  if (limit && value !== limit.token.value) {
    try {
      next = patchClauseThreshold(ast, limit.clause.id, limit.token.field, value, limit.token.type);
    } catch {
      // The compiler refused this value, so the sentence stays as written.
      next = ast;
    }
  }
  return { ast: next, result: localReplay({ ast: next, requests, announcementTeam, spaceTeams, overrides }) };
}
