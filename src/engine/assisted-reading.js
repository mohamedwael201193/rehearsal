// A second reading of a policy sentence, proposed by a language model and checked here by ordinary code. Pure.
// The model may only point at words. Every part must be found in the sentence, amounts must agree with the reader's own
// arithmetic, and what cannot be confirmed is dropped as a whole. A reading that passes is a requirement: it is shown to
// a person, kept only if they accept it, and it never decides a request.
import { sha256Hex } from './sha256.js';
import { DUTY, Refusal, amountCondition, amountWords, blankBody, findAmounts } from './sentence-reader.js';

export const ACTION_TYPES = ['approval', 'quotes', 'competitive_bid', 'purchase_order', 'contract', 'documentation', 'prohibited', 'other'];
const NUMBERS = { one: 1, single: 1, a: 1, an: 1, two: 2, both: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

const flat = (s) => String(s ?? '').normalize('NFKC').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[‐-―]/g, '-').replace(/\s+/g, ' ').trim().toLowerCase();
export const sentenceKey = (sentence) => sha256Hex(flat(sentence)).slice(0, 32);

/* Words that show the kind of duty is really there. A quote without one of them proves nothing. */
const EVIDENCE = {
  approval: /approv|authori[sz]|sign|consent|permission|agree|ratif|sanction|accept|endors|clear(?:ed|ance)|vote|award|confirm/,
  quotes: /quot|bid|estimate|price|offer|proposal|tender/,
  competitive_bid: /compet|tender|\bbid|solicit|rf[pqt]|itt|\bifb|proposal|advertis|open market|procurement process/,
  // The order itself has to be asked for. "Against an approved purchase order" and "the order will be amended" mention one.
  purchase_order: /\b(?:without|no|not|only|require[sd]?|needs?|needed|raise[sd]?|obtain(?:ed)?|issue[sd]?|submit(?:ted)?|creat\w+|plac(?:e|ed|ing)|prepare[sd]?|complete[sd]?|use[sd]?|using|have|has|by|through|via|with|on|request|make|made)\b[^.;]{0,50}\b(?:orders?|requisitions?|pos?)\b|\b(?:orders?|requisitions?|pos?)\b[^.;]{0,50}\b(?:is|are|be|requires?)\s+(?:\w+\s+)?(?:required|needed|necessary|mandatory|raised|issued|obtained|completed|submitted|created|prepared|used|placed|provided|generated)\b/,
  contract: /contract|agreement/,
  prohibited: /\bnot\b|n't|\bno\b|never|cannot|only|prohibit|forbid|ban|disallow|unallow|without|limit|restrict|exclu|sole|neither|nor\b|unacceptable|ineligible|refus|unless|until|at all times|must be/,
};

// Asked only when several duties are named: a passing remark is often added as one more paper to send.
const PAPERS = /\bforms?\b|receipt|invoice|record|document|report|\bfiles?\b|\bfiled\b|writ(?:ing|ten)|\blog(?:s|ged)?\b|statement|certif|cop(?:y|ies)|paper|claim|justif|evidence|note|regist|sign|attach|voucher|memo|email|e-mail|letter|application|declar|list|minutes|contract|agreement|reconcil|keep|kept|retain|maintain|submit|detail|description|specification|summary|quot|proof|confirm|rationale|reason|request|requisition|order|database|system|enter/;

/* Something that must, may or must not happen. A sentence without it describes; it asks for nothing. */
const DEMANDS = /\b(?:must|shall|should|may|can|cannot|will|won't|need|needs|needed|require[sd]?|requirement|mandatory|necessary|only|not|no|never|prohibited|forbidden|permitted|allowed|authori[sz]ed to|entitled|eligible|obliged|obligated|responsible|expected|ensure|agree|subject to|(?:is|are|has|have) to|without|before|prior to)\b|n't\b/;
/* "The required goods" names goods, and "approvals an agency may require" ends there: neither asks for anything. */
const NOT_A_DEMAND = /\b(?:the|any|all|its|their|for) (?:\w+ )?required (?=\w)(?!to\b|by\b|for\b|in\b|when\b|if\b)|\b(?:may|might|will|shall) require(?=[.,;)]|$)/g;
const ORDERS = /^(?:(?:please|note|always|then|also)[:,]? )?(?:obtain|get|seek|request|submit|attach|include|complete|retain|keep|forward|send|use|do|make|provide|record|return|sign|raise|create|ensure|check|notify|report|contact|issue|follow|pay|purchase|buy|order|avoid|document|file|upload|enter|select|prepare|review|verify)\b/;
const EXCEPTS = /\b(?:unless|except|excepting|excluding|exception|other than|apart from|save (?:for|where)|with the exclusion)\b/;

/* The quoted words, whole or in order with gaps, since a list is often quoted without its middle. */
function quoted(part, text) {
  const p = flat(part);
  if (!p) return false;
  if (text.includes(p)) return true;
  let at = 0;
  return (p.match(/[\p{L}\p{N}$€£%']+/gu) ?? []).every((word) => { at = text.indexOf(word, at) + 1; return at > 0; });
}

function readable(sentence) {
  try { return findAmounts(sentence); } catch (error) { if (error instanceof Refusal) return null; throw error; }
}

/* One limit, only when this app reads the same bounds from the same words. The two ends may stand apart in the sentence. */
function sameAmount(claimed, sentence) {
  const found = readable(sentence);
  if (!found) return null;
  const end = (k) => (claimed[k] == null ? null : found.find((a) => a[k] === claimed[k] && a[`${k}Inclusive`] === Boolean(claimed[`${k}_inclusive`])));
  const [min, max] = [end('min'), end('max')];
  if (min === undefined || max === undefined || (min && max && (min.currency !== max.currency || min.per !== max.per))) return null;
  // A bound the words state on the same limit may not be left out.
  if ((min && !max && min.max != null) || (max && !min && max.min != null)) return null;
  const { currency, per } = min ?? max;
  return { min: min?.min ?? null, max: max?.max ?? null, minInclusive: min?.minInclusive ?? true, maxInclusive: max?.maxInclusive ?? true, currency, per };
}

/* Returns { body } for a confirmed duty, { notARule: true }, or { dropped: reason }. */
export function checkReading(sentence, proposal) {
  const text = flat(sentence);
  const has = (part) => { const p = flat(part).replace(/^(?:the|a|an)\s+/, ''); return p.length > 1 && text.includes(p); };
  if (!proposal || typeof proposal !== 'object' || typeof proposal.states_rule !== 'boolean') return { dropped: 'the answer had the wrong shape' };
  if (!proposal.states_rule || !(DEMANDS.test(text.replace(NOT_A_DEMAND, ' ')) || ORDERS.test(text))) return { notARule: true };
  if (!Array.isArray(proposal.actions) || !proposal.actions.length || proposal.actions.length > 8) return { dropped: 'no duty was named' };

  const requires = [];
  for (const action of proposal.actions) {
    if (!ACTION_TYPES.includes(action?.type)) return { dropped: 'an unknown kind of duty was named' };
    if (!quoted(action.quote, text)) return { dropped: 'a quoted part is not in the sentence' };
    // One of several duties that its own words do not show is left out; the rest may still hold.
    const shows = { purchase_order: EVIDENCE.purchase_order, documentation: PAPERS }[action.type];
    if (proposal.actions.length > 1 && shows && !shows.test(flat(action.quote))) continue;
    if (EVIDENCE[action.type] && !EVIDENCE[action.type].test(flat(action.type === 'approval' && action.who ? text : action.quote))) return { dropped: `the quoted part does not show ${action.type.replace('_', ' ')}` };
    if (action.type === 'approval') {
      if (action.who && !has(action.who)) return { dropped: 'an approver is not in the sentence' };
      const who = action.who ? String(action.who).replace(/^(?:the|a|an)\s+/i, '').trim() : null;
      if (!requires.some((r) => r.type === 'approval' && (r.approvers?.[0] ?? null) === who)) requires.push({ type: 'approval', ...(who && { approvers: [who] }) });
    } else {
      const type = action.type === 'prohibited' ? 'conduct' : action.type;
      if (requires.some((r) => r.type === type)) continue;
      const count = type === 'quotes' && Number.isInteger(action.count) ? action.count : null;
      if (count !== null && !new RegExp(`(?<!\\d)${count}(?!\\d)`).test(text) && !Object.entries(NUMBERS).some(([w, n]) => n === count && new RegExp(`\\b${w}\\b`).test(text))) return { dropped: 'a number of quotes is not in the sentence' };
      requires.push({ type, ...(count && { count }), ...(['conduct', 'other'].includes(type) && { text: sentence }) });
    }
  }

  if (!requires.length) return { dropped: 'no duty was shown by the words' };

  // "Another duty" beside a named one says nothing more: the whole sentence is shown either way.
  if (requires.some((r) => r.type !== 'other')) requires.splice(0, requires.length, ...requires.filter((r) => r.type !== 'other'));

  const body = blankBody('requirement');
  body.verbatim = true;
  body.assisted = true;
  body.requires = requires;
  if (proposal.amount && (proposal.amount.min != null || proposal.amount.max != null)) {
    const amount = sameAmount(proposal.amount, sentence);
    if (!amount) return { dropped: 'the amount does not agree with the one read from the words' };
    body.conditions.amount = amountCondition(amount);
  }
  if (proposal.exception && EXCEPTS.test(flat(proposal.exception))) {
    if (!has(proposal.exception)) return { dropped: 'an exception is not in the sentence' };
    const { conditions } = blankBody('requirement');
    const start = Math.max(0, sentence.toLowerCase().indexOf(String(proposal.exception).toLowerCase()));
    body.exceptions = [{ conditions: { ...conditions, scopeText: [String(proposal.exception).trim()] }, start, end: Math.min(sentence.length, start + String(proposal.exception).length) }];
  }
  const duties = requires.map((r) => (r.type === 'approval' ? (r.approvers ? `approval from ${r.approvers[0]}` : 'an approval') : r.type === 'conduct' ? 'a limit on what is allowed' : DUTY[r.type]?.(r) ?? 'a duty'));
  body.reading = `This sentence states ${[...new Set(duties)].join(', and ')}${body.conditions.amount ? `, for purchases ${amountWords(body.conditions.amount)}` : ''}. It is kept in its own words, for a person to check, and decides no request: “${sentence}”.`;
  return { body };
}
