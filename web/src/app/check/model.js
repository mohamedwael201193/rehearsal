// One what-if request and how each sentence of the draft reads it, using the engine's own tests.
import { clausePriority } from '../../../../src/engine/policy-compiler.js';
import { testClause } from '../../../../src/engine/replay-engine.js';
import { buildPeriodSpend } from '../../../../src/engine/period-spend.js';
import { FACT_WORDS, money } from '../../workspace/model.js';
import { formatMoney } from '../../../../src/engine/units.js';

export const factsOf = (q) => ({ ...q, goals: q.goals ?? [] });

export function blank(requests) {
  const newest = requests.map((q) => q.createdAt).filter(Boolean).sort().at(-1);
  return { id: 'what-if', amount: 500, currency: 'USD', teams: null, vendorStatus: 'approved', category: null, recurring: false, emergency: false, goalLinked: null, goals: [], createdAt: newest, requester: null };
}

export const words = (value) => String(value).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
export const cash = (q) => (!Number.isFinite(q.amount) ? 'No amount' : q.currency && q.currency !== 'USD' ? formatMoney(q.amount, q.currency) : money(q.amount));

const HEALTH = { ON_TRACK: 'on track', AT_RISK: 'at risk', OFF_TRACK: 'off track' };
const SAID = {
  amount: (q) => `Amount is ${cash(q)}`,
  percent: (q) => `Discount is ${q.percent}%`,
  days: (q) => `Days: ${q.days}`,
  hours: (q) => `Hours: ${q.hours}`,
  teams: (q) => `Team is ${q.teams?.join(', ')}`,
  vendorStatus: (q) => `Vendor is ${q.vendorStatus}`,
  categories: (q) => `Category is ${words(q.category).toLowerCase()}`,
  scopeText: () => 'What is being bought',
  goalLinked: (q) => (q.goalLinked ? 'Linked to a goal' : 'Not linked to a goal'),
  goalHealth: (q) => (q.goalLinked ? `Goal is ${q.goals.map((g) => HEALTH[g.state] ?? 'without an update').join(', ')}` : 'Not linked to a goal'),
  recurring: (q) => (q.recurring ? 'It recurs' : 'It does not recur'),
  emergency: (q) => (q.emergency ? 'It is an emergency' : 'It is not an emergency'),
  cap: () => 'Running total for the period',
};

const set = (v) => (Array.isArray(v) ? v.length > 0 : v != null && v !== false);

/* Each condition is tested on its own, so the row can name the fact that settled it. */
function deciding(clause, request, spend, result) {
  const single = Object.entries(clause.conditions ?? {})
    .filter(([key, value]) => SAID[key] && (key === 'goalLinked' ? value != null : set(value)))
    .map(([key, value]) => [key, testClause({ ...clause, conditions: { [key]: value }, exceptions: [] }, request, spend)]);
  if (result.state === 'unknown') return `Missing: ${result.facts.map((f) => FACT_WORDS[f] ?? f).join(', ')}`;
  if (result.state === true) return single.length ? single.map(([key]) => SAID[key](request)).join(' · ') : 'Applies to every request left';
  const failed = single.find(([, x]) => x.state === false);
  if (!failed) return 'An exception in the sentence applies';
  return failed[0] === 'cap' && !failed[1].sentence ? 'The running total does not reach it' : SAID[failed[0]](request);
}

export function traceRows(ast, request, history, outcome) {
  const spend = buildPeriodSpend(ast, [...history.filter((q) => q.id !== request.id), request]);
  return clausePriority(ast).map((clause) => {
    const result = testClause(clause, request, spend);
    return {
      id: clause.id,
      text: clause.rawText,
      state: result.state === true ? 'yes' : result.state === false ? 'no' : 'open',
      fact: [deciding(clause, request, spend, result), result.sentence?.()].filter(Boolean).join('. '),
      decides: clause.id === outcome.matchedClauseId,
    };
  });
}
