// Nearest supported wording for a sentence that was not understood. Offered to a person, never applied by itself.
import { compilePolicy } from './policy-compiler.js';

const MONEY = String.raw`(?:[$€£]\s?\d[\d,]*(?:\.\d+)?(?:\s?[KkMm](?![\p{L}]))?)`;
const OVER = 'over|above|more than|greater than|exceeding|exceeds?|in excess of';
const FROM = 'at least|a minimum of|no less than|not less than';
const UP_TO = 'up to|no more than|not more than|not exceeding|a maximum of';
const UNDER = 'under|below|less than';
const LIMIT_RE = new RegExp(String.raw`(?<![\p{L}])(?:(?<over>${OVER})|(?<from>${FROM})|(?<upTo>${UP_TO})|(?<under>${UNDER}))\s+(?<money>${MONEY})(?![\d.,]*\d)`, 'giu');
const ROLE = String.raw`(?:(?:Finance|Marketing|Procurement|Purchasing|IT|HR|Legal|Security|Department|Budget|City|County)\s+(?:Director|Manager)|Director|Manager|Dean|President|VP|CFO|CEO|COO|CTO|Legal|Finance|Procurement|Security|Board)`;
const APPROVAL_RE = new RegExp(String.raw`(?<![\p{L}])(?<a>${ROLE})(?:\s+and\s+(?<b>${ROLE}))?(?:['’]s)?\s+(?:approval|sign[ -]?off|authori[sz]ation)(?![\p{L}])|(?:approval|sign[ -]?off|authori[sz]ation)\s+(?:from|by|of)\s+(?:the\s+)?(?<c>${ROLE})(?![\p{L}])|approved\s+by\s+(?:the\s+)?(?<d>${ROLE})(?![\p{L}])`, 'gu');
// Words that can turn the sentence around: leaving one out would suggest the opposite of what was written.
const TURNS = /(?<![\p{L}])(?:not|no|never|none|without|neither|nor|cannot|unless|except\w*|excluding|other than|besides|outside|beyond|instead|either|or|only|exempt\w*|waive\w*|rarely|seldom|half|previous(?:ly)?|formerly|until|proposal|rejected|false|skip|per|week\w*|month\w*|quarter\w*|year\w*|annual\w*|budgets?|savings?|refunds?|salar\w*|revenues?|earning|worth|increases?|shipping|tax|million|billion|thousand|considering|night|day|days|hour\w*|person|head)(?![\p{L}])|n['’]t(?![\p{L}])/iu;
const SMALL = new Set('a an the of for to in on at by from with and is are be must shall should will need needs require requires required any all purchase purchases request requests approval approved'.split(' '));
const words = (text) => text.match(/[\p{L}\p{N}$€£][\p{L}\p{N}$€£.,'’-]*/gu) ?? [];

/* The parts of the sentence, in order, that the suggested wording does not carry. */
function leftOut(sentence, wording) {
  const kept = new Set(words(wording).map((w) => w.toLowerCase().replace(/[.,]+$/, '')));
  const runs = [];
  let run = [];
  const close = () => { if (run.some((w) => !SMALL.has(w.toLowerCase()))) runs.push(run.join(' ')); run = []; };
  for (const word of words(sentence)) {
    const plain = word.replace(/[.,]+$/, '');
    if (kept.has(plain.toLowerCase())) close(); else run.push(plain);
  }
  close();
  return runs;
}

/* Returns { wording, leavesOut } or null. `wording` always compiles completely. */
export function suggestWording(sentence, { knownTeams = [] } = {}) {
  const text = String(sentence ?? '');
  if (text.length > 1200 || TURNS.test(text)) return null;
  const limits = [...text.matchAll(LIMIT_RE)];
  const approvals = [...text.matchAll(APPROVAL_RE)];
  // One amount and one approval, or it is not clear which belongs to which.
  if (limits.length !== 1 || approvals.length !== 1 || (text.match(new RegExp(MONEY, 'gu')) ?? []).length !== 1) return null;
  const { over, from, upTo, money } = limits[0].groups;
  const sum = money.replace(/\s/g, '');
  const range = over ? `over ${sum}` : from ? `of ${sum} or more` : upTo ? `up to ${sum}` : `under ${sum}`;
  const { a, b, c, d } = approvals[0].groups;
  // A known kind of purchase is kept, so the suggestion is no wider than it has to be.
  const kinds = [...new Set((text.match(/(?<![\p{L}])(?:software|hardware|travel|training)(?![\p{L}])/giu) ?? []).map((k) => k.toLowerCase()))];
  const subject = kinds.length === 1 ? kinds[0][0].toUpperCase() + kinds[0].slice(1) : 'Requests';
  const wording = `${subject} ${range} ${kinds.length === 1 ? 'needs' : 'need'} ${b ? `${a} and ${b}` : a ?? c ?? d} approval.`;
  const [clause, ...more] = compilePolicy(wording, { knownTeams }).clauses;
  if (more.length || clause?.kind !== 'rule') return null;
  return { wording, leavesOut: leftOut(text, wording) };
}
