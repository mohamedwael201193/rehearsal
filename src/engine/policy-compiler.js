// Deterministic purchasing-policy compiler. Pure and browser-safe.
// Principle: every word of a clause must be understood, otherwise it is reported, never guessed.

import { FX_RATE_LIMITS } from './fx.js';
import { APPROVERS, THRESHOLD_UNITS, formatThreshold } from './units.js';
import { readSentence } from './sentence-reader.js';
import { readDuty } from './duty-reader.js';
import { checkReading, isUnsure, sentenceKey, settleReadings } from './assisted-reading.js';

const VERDICTS = ['AUTO_APPROVED', 'NEEDS_FINANCE', 'NEEDS_VP', 'REFUSED'];

// Team names every draft understands, with or without a site. A site's own names arrive in knownTeams.
const COMMON_TEAM_NAMES = ['Marketing', 'Engineering', 'Support', 'Finance', 'HR', 'Sales', 'Legal', 'Operations', 'People', 'Design', 'IT', 'Product', 'Customer Success'];
const TEAM_ALIASES = { 'human resources': 'HR', ops: 'Operations' };

const CATEGORIES = [
  ['gift_cards', /gift[ -]?cards?/],
  ['office', /office (?:supplies|furniture|equipment)|furniture/],
  ['software', /saas|software|subscriptions?/],
  ['hardware', /hardware|equipment|laptops?/],
  ['travel', /travel|flights?|hotels?/],
  ['events', /events?|conferences?|sponsorships?/],
  ['contractors', /contractors?|freelancers?|agency|agencies/],
  ['training', /training|courses?/],
  ['discounts', /discounts?|price\s+concessions?|rebates?/],
  ['offsites', /offsites?|retreats?/],
  ['leave', /(?:extended\s+)?leave|sabbaticals?|time[ -]?off|pto|vacations?/],
  ['access', /(?:contractor\s+)?access|permissions?|licen[sc]es?/],
];

const AUX = String.raw`(?:(?:is|are|will be|must be|shall be|be|must|will|shall)\s+)?`;
const VP = String.raw`(?:(?:a|the)\s+)?(?:vp|vice[ -]president)(?:['’]s)?`;
const FIN = String.raw`finance(?:['’]s)?`;
const SIGN = String.raw`(?:approval|review|sign[ -]?off)`;
// Declining Finance (or unnamed) approval means auto-approval. Declining VP approval does not: Finance may still apply.
const NO_SIGN = String.raw`(?:finance(?:['’]s)?\s+)?${SIGN}(?:\s+(?:from|by)\s+finance)?`;
const gated = (who) => [
  String.raw`(?:needs?|requires?)\s+${who}\s+${SIGN}`,
  String.raw`(?:needs?|requires?)\s+${SIGN}\s+(?:from|by)\s+${who}`,
  String.raw`(?:go|goes)\s+to\s+${who}(?:\s+for\s+${SIGN})?`,
  String.raw`(?:(?:needs?|requires?)\s+to\s+)?be\s+(?:reviewed|approved)\s+by\s+${who}`,
  String.raw`${who}\s+${SIGN}(?:\s+is)?\s+(?:required|needed)`,
];
// Named approvers. CFO and VP Sales sit at the VP tier; Manager and Ops Lead are a first-line review.
const NAMED = [
  ['CFO', 'NEEDS_VP', String.raw`(?:(?:a|an|the)\s+)?cfo(?:['’]s)?`],
  ['VP Sales', 'NEEDS_VP', String.raw`(?:(?:a|the)\s+)?(?:vp|vice[ -]president)(?:\s+of)?\s+sales(?:['’]s)?`],
  ['Manager', 'NEEDS_FINANCE', String.raw`(?:(?:a|the|their|your)\s+)?(?:line\s+)?manager(?:['’]s)?`],
  ['Ops Lead', 'NEEDS_FINANCE', String.raw`(?:(?:a|an|the)\s+)?(?:ops|operations)\s+lead(?:['’]s)?`],
];
// Further named roles. Executive roles sit at the VP tier; the rest are a first review.
const role = (words) => String.raw`(?:(?:a|an|the|their|your)\s+)?${words}(?:['’]s)?`;
const C_LEVEL = ['CEO', 'COO', 'CTO', 'CIO', 'CISO', 'CMO', 'CPO', 'CRO', 'CHRO'];
const MORE_NAMED = [
  ...C_LEVEL.map((name) => [name, 'NEEDS_VP', role(name.toLowerCase())]),
  ['Director', 'NEEDS_VP', role('director')],
  ['Department Head', 'NEEDS_VP', role(String.raw`department\s+head`)],
  ['Legal', 'NEEDS_FINANCE', role('legal')],
  ['Security', 'NEEDS_FINANCE', role('security')],
  ['Procurement', 'NEEDS_FINANCE', role('procurement')],
  ['IT Admin', 'NEEDS_FINANCE', role(String.raw`it\s+admin`)],
  ['HR', 'NEEDS_FINANCE', role('hr')],
  ['DPO', 'NEEDS_FINANCE', role('dpo')],
];
// Other titles: "Head of X", "VP of X", or capitalised words ending in a role noun. Checked by titleOf.
const ROLE_NOUN = 'officer|director|manager|lead|head|admin|administrator|partner|controller|counsel|owner|chair|president|supervisor|principal|treasurer|architect|accountant|buyer|board|committee';
const WORD = String.raw`(?!(?:and|or|of|approval|review|sign)(?![\p{L}]))\p{L}[\p{L}-]*`;
const TITLE = String.raw`(?:(?:a|an|the|their|your)\s+)?(?<title>(?:head|vp|vice[ -]president|director)\s+of\s+${WORD}(?:\s+${WORD})?|(?:${WORD}\s+){1,3}(?:${ROLE_NOUN}))(?:['’]s)?`;
const NOT_A_TITLE = new Set(`prior written full additional special explicit formal further extra manual verbal email final initial
some any all each every no not new approved unverified existing vendor vendors supplier suppliers software saas hardware travel event events
contractor contractors training office gift card cards discount discounts offsite offsites leave access subscription subscriptions licence license
purchase purchases request requests order orders spend budget cost a an the their your and or needs need requires require`.split(/\s+/));
const APPROVER_WORDS = new RegExp(String.raw`(?<![\p{L}])(?:vp|vice|hr|legal|security|procurement|dpo|${C_LEVEL.join('|')}|cfo|${ROLE_NOUN})(?![\p{L}])`, 'iu');
const capitalise = (w) => w[0].toUpperCase() + w.slice(1);

/* The approver and tier for a captured title, or null when it is not a role. */
function titleOf(title) {
  // Known two-word roles are matched in any letter case by their own patterns.
  if (/^(?:department\s+head|it\s+admin|(?:ops|operations)\s+lead|line\s+manager)$/i.test(title)) return null;
  const words = title.split(/\s+/);
  const of = words.findIndex((w) => w.toLowerCase() === 'of');
  const rest = of < 0 ? words : words.slice(of + 1);
  if (rest.some((w) => NOT_A_TITLE.has(w.toLowerCase()))) return null;
  if (of >= 0) {
    const head = words.slice(0, of).join(' ').toLowerCase();
    const isTeam = COMMON_TEAM_NAMES.find((t) => t.toLowerCase() === rest.join(' ').toLowerCase());
    if (!isTeam && !rest.every((w) => /^\p{Lu}/u.test(w))) return null;
    const prefix = head === 'head' ? 'Head' : head === 'director' ? 'Director' : 'VP';
    return { approver: `${prefix} of ${isTeam ?? rest.join(' ')}`, verdict: 'NEEDS_VP' };
  }
  if (!words.every((w) => /^\p{Lu}/u.test(w))) return null;
  const approver = words.map(capitalise).join(' ');
  return { approver, verdict: /(?:^| )(?:Director|President|Chief|Head)(?: |$)/.test(approver) ? 'NEEDS_VP' : 'NEEDS_FINANCE' };
}

// Compound approvers: "Legal and CFO approval", "approval from Legal, Security and CFO". All members must be roles.
const MEMBER = String.raw`(?:(?:a|an|the|their|your)\s+)?(?:(?:head|vp|vice[ -]president|director)\s+of\s+${WORD}(?:\s+${WORD})?|${WORD}(?:['’]s)?(?:\s+${WORD}(?:['’]s)?){0,3})`;
const MEMBER_JOIN = String.raw`(?:\s*,\s*(?:and\s+)?|\s+and\s+|\s*&\s*)`;
const LIST = String.raw`(?<list>${MEMBER}(?:(?:\s+${SIGN})?${MEMBER_JOIN}${MEMBER}){1,3})`;
const MEMBERS = [['Finance', 'NEEDS_FINANCE', FIN], ['VP', 'NEEDS_VP', VP], ...NAMED, ...MORE_NAMED]
  .map(([approver, verdict, who]) => ({ approver, verdict, re: new RegExp(`^(?:${who})$`, 'iu') }));
const TITLE_ONLY = new RegExp(`^${TITLE}$`, 'iu');

/* The approvers and highest tier of a captured list, or null when any member is not a role. */
function compoundOf(list) {
  const members = list.split(new RegExp(MEMBER_JOIN, 'iu')).map((raw) => {
    const name = raw.replace(new RegExp(String.raw`\s+${SIGN}$`, 'iu'), '').trim();
    const known = MEMBERS.find((m) => m.re.test(name));
    if (known) return known;
    const title = TITLE_ONLY.exec(name);
    return title ? titleOf(title.groups.title) : null;
  });
  if (members.some((m) => !m) || new Set(members.map((m) => m.approver)).size !== members.length) return null;
  return { approvers: members.map((m) => m.approver), verdict: members.some((m) => m.verdict === 'NEEDS_VP') ? 'NEEDS_VP' : 'NEEDS_FINANCE' };
}

const ANY_ROLE = String.raw`(?:${C_LEVEL.join('|')}|cfo|director|legal|security|procurement|department\s+head|head\s+of\s+\p{L}+|(?:line\s+)?manager|(?:ops|operations)\s+lead|it\s+admin|hr|dpo|finance|vp(?:\s+(?:of\s+)?sales)?)(?![\p{L}])`;
const JOIN = String.raw`(?:and|or|&|\/|\+|then)`;
const ROLE_AFTER_RE = new RegExp(String.raw`^\s*(?:,\s*)?${JOIN}\s*(?:(?:a|an|the)\s+)?${ANY_ROLE}`, 'iu');
const ROLE_BEFORE_RE = new RegExp(String.raw`(?<![\p{L}])${ANY_ROLE}(?:\s+(?:approval|review|sign[ -]?off))?\s*(?:,|${JOIN})\s*(?:(?:a|an|the)\s+)?$`, 'iu');
const OTHER_SIGNER_RE = /(?<![\p{L}])(?:needs?|requires?)\s+(?!(?:finance|vp|no)(?![\p{L}]))(?:[\p{L}\d-]+\s+){1,5}?(?:approval|review|sign[ -]?off)(?![\p{L}])/iu;

const bounded = (p) => new RegExp(String.raw`(?<![\p{L}\p{N}-])${AUX}(?:${p})(?![\p{L}\p{N}-])`, 'giu');
const COMPOUND_PATTERNS = gated(LIST).map(bounded);
const VERDICT_PATTERNS = [
  ['AUTO_APPROVED', [
    String.raw`(?:do(?:es)?\s+not|do(?:es)?n['’]t)\s+(?:need|require)\s+(?:any\s+|a\s+)?${NO_SIGN}`,
    String.raw`never\s+(?:needs?|requires?)\s+(?:any\s+)?approval`,
    String.raw`(?:(?:needs?|requires?)\s+)?no\s+${NO_SIGN}(?:(?:\s+is)?\s+(?:required|needed))?`,
    String.raw`(?:auto[ -]?|automatically\s+|pre[ -]?)approved`,
    String.raw`(?:may|can)\s+spend`,
  ]],
  ['REFUSED', [
    String.raw`(?:refused|prohibited|declined|forbidden|banned)`,
    String.raw`not\s+(?:be\s+)?(?:allowed|permitted|reimbursed|reimbursable|approved)(?!\s+by)`,
    String.raw`never\s+(?:be\s+)?(?:allowed|permitted|reimbursed|reimbursable|approved)(?!\s+by)`,
    String.raw`cannot\s+be\s+(?:approved|reimbursed|purchased)(?!\s+by)`,
  ]],
  ['NEEDS_FINANCE', gated(FIN)],
  ['NEEDS_VP', gated(VP)],
].flatMap(([verdict, list]) => list.map((p) => [verdict, bounded(p), null]));
// Named approvers go first, so "VP Sales" is never read as a VP plus the Sales team.
const namedPatterns = (list) => list.flatMap(([approver, verdict, who]) => gated(who).map((p) => [verdict, bounded(p), approver]));
VERDICT_PATTERNS.unshift(...namedPatterns(NAMED), ...gated(TITLE).map((p) => [null, bounded(p), null]), ...namedPatterns(MORE_NAMED));

const NUM = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[km](?![\p{L}]))?`;
const UNIT = String.raw`(?!\s*(?:%|(?:business\s+)?(?:days?|weeks?|months?|years?|hours?|hrs?|people|units?|seats?|items?)(?![\p{L}])))`;
const MONEY = String.raw`(?:(?:\$|€|£|(?<![\p{L}])(?:EUR|GBP)(?![\p{L}]))\s?)?(?<![\d.,])${NUM}(?![\d]|[.,]\d)(?:\s?(?:€|(?:EUR|euros?|GBP|pounds?(?:\s+sterling)?)(?![\p{L}])))?${UNIT}`;
const RANGE_RE = new RegExp(String.raw`(?<![\p{L}])(?:(between)\s+(${MONEY})\s+and\s+(${MONEY})|(from)\s+(${MONEY})\s*(?:-|–|to)\s*(${MONEY})|(?=[$€£])(${MONEY})\s*(?:-|–|to(?![\p{L}]))\s*(${MONEY}))`, 'giud');
const PREFIXES = {
  'up to': ['max', true], 'at most': ['max', true], 'no more than': ['max', true], 'not more than': ['max', true],
  'under or equal to': ['max', true], 'under or equal': ['max', true], '<=': ['max', true],
  'less than or equal to': ['max', true], 'no greater than': ['max', true], 'not exceeding': ['max', true],
  'greater than or equal to': ['min', true], 'more than or equal to': ['min', true],
  'greater than': ['min', false], exceeding: ['min', false],
  under: ['max', false], below: ['max', false], 'less than': ['max', false], '<': ['max', false],
  over: ['min', false], above: ['min', false], 'more than': ['min', false], '>': ['min', false],
  'at least': ['min', true], 'no less than': ['min', true], from: ['min', true], '>=': ['min', true],
};
const PREFIX_WORDS = Object.keys(PREFIXES).sort((a, b) => b.length - a.length).map((p) => p.replaceAll(' ', String.raw`\s+`)).join('|');
const PREFIX_RE = new RegExp(String.raw`(?<![\p{L}])(${PREFIX_WORDS})\s*(${MONEY})`, 'giud');
const SUFFIX_WORDS = String.raw`(or\s+more|or\s+over|or\s+above|and\s+above|and\s+over|or\s+less|or\s+under|or\s+below)(?![\p{L}])`;
const SUFFIX_RE = new RegExp(String.raw`(?=[$€£]|EUR|GBP|(?<![\d.,])\d[\d,.]*[km]?\s?(?:€|EUR|euros?|GBP|pounds?))(${MONEY})\s+${SUFFIX_WORDS}`, 'giud');

// Percent and days: the unit is written out, except on the first number of a "between"/"from" range.
const PLAIN = String.raw`(?<![\d.,$€£])(?<![$€£]\s)\d+(?:\.\d+)?(?![\d]|[.,]\d)`;
const MEASURES = [
  ['percent', String.raw`(?:%|percent(?![\p{L}]))(?!\s*(?:points?|pts)(?![\p{L}]))`],
  ['days', String.raw`(?:days?|weeks?)(?![\p{L}])`],
  ['hours', String.raw`(?:hours?|hrs?)(?![\p{L}])`],
].map(([type, unit]) => {
  const full = String.raw`${PLAIN}\s*${unit}`;
  const loose = String.raw`${PLAIN}(?:\s*${unit})?`;
  return {
    type,
    range: new RegExp(String.raw`(?<![\p{L}])(?:between\s+(${loose})\s+and\s+(${full})|from\s+(${loose})\s*(?:-|–|to(?![\p{L}]))\s*(${full}))`, 'giud'),
    suffix: new RegExp(String.raw`(${full})\s+${SUFFIX_WORDS}(?!\s*(?:[$€£\d]|EUR|GBP))`, 'giud'),
    prefix: new RegExp(String.raw`(?<![\p{L}])(${PREFIX_WORDS})\s*(${full})`, 'giud'),
  };
});
const THAT_RE = /(?<![\p{L}])(above|over|more than|below|under|less than)\s+(?:that|this)(?:\s+amount)?(?![\p{L}])/giu;

const AMBIGUOUS_RE = /(?<![\p{L}])(?:reasonabl[ey]|significant(?:ly)?|large|small|usually|appropriate(?:ly)?|as needed|should consider|may require)(?![\p{L}])/iu;
const FALLBACK_RE = /(?<![\p{L}])(?:everything else|all other(?:\s+(?:purchases|requests|spending|spend|orders|expenses))?|all others|anything else|otherwise)(?![\p{L}])/giu;
const SUBJECT_RE = /(?<![\p{L}])(?:purchases?|requests?|orders?|deals?|trips?|spend|spending|expenses?|anything|everything|items?)(?![\p{L}])/iu;
const VENDOR_RE = /(?<![\p{L}\p{N}-])(new|unverified|approved|existing)\s+(?:vendors?|suppliers?)(?![\p{L}])/giu;
const HEALTH = String.raw`(on[ -]track|at[ -]risk|off[ -]track)`;
const HEALTH_LINK = String.raw`(?<![\p{L}\p{N}-])(?:(?:linked|tied)\s+to|backed\s+by|with|for)\s+(?:(?:a|an|any)\s+)?(?:linked\s+)?(?:company\s+|team\s+)?`;
const GOAL_HEALTH_RES = [
  new RegExp(String.raw`${HEALTH_LINK}${HEALTH}\s+(?:company\s+|team\s+)?goals?(?![\p{L}])`, 'giu'),
  new RegExp(String.raw`${HEALTH_LINK}goals?\s+(?:(?:that|which)\s+(?:is|are)|that['’]s)\s+${HEALTH}(?![\p{L}-])`, 'giu'),
];
// Cumulative caps: a spend total over a week, month, quarter or year.
const PERIOD_ADJECTIVE = String.raw`(?:weekly|monthly|quarterly|annually|annual|yearly)`;
const PERIOD_RE = new RegExp(String.raw`(?<![\p{L}])(?:(?:per|a|each|every)\s+(week|month|quarter|year|annum)|(${PERIOD_ADJECTIVE}))(?![\p{L}])|\/\s?(week|wk|month|mo|quarter|qtr|year|yr)(?![\p{L}])`, 'giu');
const periodOf = (word) => (/^w/i.test(word) ? 'week' : /^m/i.test(word) ? 'month' : /^q/i.test(word) ? 'quarter' : 'year');
const SPEND_RE = /(?<![\p{L}])(?:spend|spending|total|combined|cumulative)(?![\p{L}])/iu;
const SUM_RE = /(?<![\p{L}])(?:total|combined|cumulative)(?![\p{L}])/giu;
const spendBy = (noun) => String.raw`(?<![\p{L}])(?:per\s+(?:(?:new|approved|existing|unverified)\s+)?(?:${noun})|(?:${noun})(?:['’]s)?(?=\s+(?:(?:${PERIOD_ADJECTIVE}|total|combined|cumulative)\s+)*(?:spend|spending|total)(?![\p{L}])))(?![\p{L}])`;
const SCOPES = [
  ['team', spendBy('team')],
  ['vendor', `${spendBy('vendor|supplier')}|${String.raw`(?<![\p{L}])(?:with|to)\s+(?:a|any|one|each)\s+(?:single\s+)?(?:vendor|supplier)(?![\p{L}])`}`],
  ['goal', spendBy('goal')],
  ['requester', spendBy('requester|employee|person')],
].map(([scope, source]) => [scope, new RegExp(source, 'giu')]);
const GOAL_SPEND_HEALTH_RE = new RegExp(String.raw`(?<![\p{L}-])${HEALTH}[ -](?=goals?\s+(?:(?:${PERIOD_ADJECTIVE}|total|combined|cumulative)\s+)*(?:spend|spending|total)(?![\p{L}]))`, 'giu');

const NEEDS_PERIOD_RE = /(?<![\p{L}])(?:team\s+(?:[\p{L}-]+\s+)?(?:spend|spending)|(?:vendor|supplier|goal)(?:['’]s)?\s+(?:spend|spending)|(?:spend|spending)\s+per\s+(?:team|vendor|supplier|goal)|total\s+(?:spend|spending))(?![\p{L}])/iu;
const NO_PERIOD = Symbol('no period');

/* Turns the amounts of a spend sentence with a period into a cumulative cap. Returns the new masked text, or null. */
function readCap(raw, masked, tokens) {
  const amounts = tokens.filter((t) => t.type === 'amount');
  if (!amounts.length || !SPEND_RE.test(masked)) return null;
  let out = masked;
  const found = [...masked.matchAll(PERIOD_RE)];
  const periods = new Set(found.map((m) => periodOf(m[1] ?? m[2] ?? m[3])));
  for (const t of amounts) if (t.per && t.per !== 'person') periods.add(t.per);
  // "annual software spend" has already given its period to the amount.
  // A team, vendor, goal or overall total means nothing without its period.
  if (!periods.size) return NEEDS_PERIOD_RE.test(raw) ? NO_PERIOD : null;
  for (const m of found) out = blank(out, m.index, m.index + m[0].length);
  const scopes = new Set(amounts.some((t) => t.per === 'person') ? ['requester'] : []);
  for (const [scope, re] of SCOPES) {
    for (const m of raw.matchAll(re)) {
      scopes.add(scope);
      out = blank(out, m.index, m.index + m[0].length);
    }
  }
  for (const m of raw.matchAll(GOAL_SPEND_HEALTH_RE)) {
    scopes.add('goal');
    tokens.push({ type: 'goalHealth', value: m[1].toUpperCase().replace(/[ -]/g, '_'), start: m.index, end: m.index + m[1].length });
    out = blank(out, m.index, m.index + m[0].length);
  }
  const summed = [...out.matchAll(SUM_RE)];
  for (const m of summed) out = blank(out, m.index, m.index + m[0].length);
  const teams = new Set(tokens.filter((t) => t.type === 'team').map((t) => t.value)).size;
  // "Team travel spend" still totals by team.
  if (!scopes.size && /(?<![\p{L}])team(?![\p{L}])/iu.test(raw)) scopes.add('team');
  if (!scopes.size) {
    // A bare "spend" does not say whose total is meant.
    const named = teams || tokens.some((t) => t.type === 'category' && !t.field);
    if (summed.length) scopes.add(teams === 1 ? 'team' : 'all');
    else if (named) scopes.add(teams ? 'team' : 'all');
    else return null;
  }
  if (periods.size !== 1 || scopes.size !== 1) return null;
  const [period] = periods;
  const [scope] = scopes;
  if (scope === 'goal' && !tokens.some((t) => t.type === 'goalHealth' || t.type === 'goal')) {
    const at = raw.search(/goal/i);
    tokens.push({ type: 'goal', value: true, start: at, end: at + 4 });
  }
  for (const t of amounts) {
    delete t.per;
    Object.assign(t, { type: 'cap', period, scope });
  }
  return out;
}

const PER_PERSON_RE = /^\s+per\s+(?:person|head|attendee)(?![\p{L}])/iu;
const EUR_RE = /€|(?<![\p{L}])(?:EUR|euros?)(?![\p{L}])/iu;
const GBP_RE = /£|(?<![\p{L}])(?:GBP|pounds?)(?![\p{L}])/iu;
const CADENCE_RE = /^(?:\s*\/\s?(month|mo|year|yr)|\s+(?:(?:per|a|each|every)\s+(month|year|annum)|(monthly|annually|annual|yearly)))(?![\p{L}])/iu;
const CADENCE_ADJECTIVE_RE = /(?<![\p{L}-])(monthly|annual|yearly)(?=\s+(?:recurring\s+)?(?:software|saas|subscriptions?|licen[sc]es?|contractors?|access|recurring)(?![\p{L}]))/giu;
const cadenceOf = (word) => (/^mo/i.test(word) ? 'month' : 'year');
const RECURRING_CATEGORIES = ['software', 'contractors', 'access'];
const TOTAL_RE = /(?<![\p{L}])(?:spend|spending|total|budget|combined|cumulative)(?![\p{L}])/iu;
const HOUR_CATEGORIES = ['leave', 'travel', 'offsites', 'training', 'events', 'contractors', 'access'];
const USD_RE = /\$|(?<![\p{L}])(?:usd|dollars?)(?![\p{L}])/iu;
const DAY_CATEGORIES = ['leave', 'travel', 'offsites', 'training', 'events'];
const GOAL_NOT_LINKED_RE = /(?<![\p{L}\p{N}-])(?:not\s+(?:linked|tied|backed)\s+(?:to|by)\s+(?:a|any)\s+(?:company\s+|team\s+)?goals?|without\s+(?:a|any)\s+(?:linked\s+)?(?:company\s+|team\s+)?goals?|unlinked\s+to\s+(?:a|any)\s+goals?)(?![\p{L}])/giu;
const GOAL_LINKED_RE = /(?<![\p{L}\p{N}-])(?:(?:linked|tied)\s+to\s+(?:a|any)\s+(?:company\s+|team\s+)?goals?|backed\s+by\s+(?:a|any)\s+(?:company\s+|team\s+)?goals?|with\s+(?:a|any)\s+linked\s+(?:company\s+|team\s+)?goals?)(?![\p{L}])/giu;

const FILLER = new Set(`a an the all any every each purchase purchases purchasing request requests order orders spend spending
buy buying expense expenses cost costs costing item items of for from by to on in with is are be will shall must
and or but then also still always never regardless team teams group department vendor vendors supplier suppliers
amount value total price priced worth valued that those this these it they them their who which anything everything
made submitted raised placed if when where dollars usd services service related staff member members
please size type category involving at paid deal deals trip trips concession concessions stipend stipends`.split(/\s+/));

const blank = (s, start, end) => s.slice(0, start) + '\u0001'.repeat(end - start) + s.slice(end);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const emptyConditions = () => ({ amount: null, teams: [], vendorStatus: [], categories: [], recurring: null, emergency: null });
const measured = (c) => THRESHOLD_UNITS.filter((unit) => c[unit]);
const hasConditions = (c) => Boolean(measured(c).length || c.teams.length || c.vendorStatus.length || c.categories.length || c.recurring || c.emergency || c.goalLinked != null);

function parseMoney(raw) {
  const s = raw.replace(/euros?|eur|gbp|pounds?|sterling|[$€£,\s]/gi, '').toLowerCase();
  const scale = s.endsWith('k') ? 1e3 : s.endsWith('m') ? 1e6 : 1;
  return Math.round(parseFloat(s) * scale * 100) / 100;
}

// ---------- splitting ----------

const OPENS_SENTENCE = /^\s+(?:the|an?|all|any|every|each|no|this|these|if|when|where|for|purchases?|requests?|orders?|spend(?:ing)?|staff|employees|everything|anything|everyone|please|expenses|invoices|payments?|gift)\b/i;

function splitSegments(text) {
  const segments = [];
  const push = (start, end) => {
    const marker = /^\s*(?:(?:[-*•‣◦–—]|\d{1,3}[.)]|\(?[a-zA-Z]\))(?=\s)\s*)?/u.exec(text.slice(start, end));
    start += marker[0].length;
    while (end > start && /\s/.test(text[end - 1])) end--;
    const body = text.slice(start, end);
    if (!/[\p{L}\p{N}]/u.test(body)) return;
    segments.push({ start, end });
  };
  let lineStart = 0;
  for (const line of text.split('\n')) {
    const lineEnd = lineStart + line.length;
    // Markdown headings are not policy sentences.
    if (!/^\s*#{1,6}\s/.test(line)) {
      let from = lineStart;
      for (let i = lineStart; i < lineEnd; i++) {
        const ch = text[i];
        if (ch !== ';' && ch !== '.' && ch !== '!' && ch !== '?') continue;
        if (ch !== ';') {
          if (i + 1 < lineEnd && !/\s/.test(text[i + 1])) continue;
          const before = text.slice(Math.max(from, i - 12), i);
          if (ch === '.') {
            if (/(?:^|[^\p{L}])(?:e\.g|i\.e|vs|approx|inc|ltd|no|Q[1-4])$/iu.test(before)) continue;
            // "U.S. Bank" goes on; "in the U.S. All orders" does not.
            if (/(?:^|[^\p{L}])(?:\p{Lu}\.)+\p{Lu}$/u.test(before) && !OPENS_SENTENCE.test(text.slice(i + 1, lineEnd))) continue;
            if (/^\s*(?:\d{1,3}|[a-zA-Z])$/.test(text.slice(from, Math.min(i, from + 12))) && i - from < 12) continue;
          }
        }
        push(from, i + 1);
        from = i + 1;
      }
      push(from, lineEnd);
    }
    lineStart = lineEnd + 1;
  }
  return segments;
}

// ---------- lexing ----------

function teamMatcher(knownTeams) {
  const names = new Map();
  const key = (t) => t.toLowerCase().replace(/\s+/g, ' ');
  for (const t of [...COMMON_TEAM_NAMES, ...knownTeams]) if (!names.has(key(t))) names.set(key(t), t);
  for (const [alias, t] of Object.entries(TEAM_ALIASES)) if (!names.has(alias)) names.set(alias, t);
  const alternation = [...names.keys()].sort((a, b) => b.length - a.length).map((n) => escapeRe(n).replaceAll(' ', String.raw`\s+`)).join('|');
  const re = new RegExp(String.raw`(?<![\p{L}\p{N}_-])(${alternation})(\s+(?:team|department)s?)?(?![\p{L}\p{N}_])`, 'giu');
  // A site's own name may contain a category or approver word ("Travel Desk"), so it is read before those.
  // A name that is nothing but such a word keeps its usual meaning.
  const common = new Set([...COMMON_TEAM_NAMES, ...Object.keys(TEAM_ALIASES)].map(key));
  const own = new Set([...names.keys()].filter((n) => !common.has(n) && !reserved(n, names.get(n))));
  return { re, names, own };
}

const reserved = (lowerName, name) => {
  if (MEMBERS.some((m) => m.re.test(name)) || /^(?:new|approved|existing|unverified|recurring|emergency)$/.test(lowerName)) return true;
  if (CATEGORIES.some(([, p]) => new RegExp(`^(?:${p.source})$`, 'iu').test(name))) return true;
  const title = TITLE_ONLY.exec(name);
  return Boolean(title && titleOf(title.groups.title));
};
const APPROVER_AFTER_RE = /^(?:['’]s)?\s+(?:approval|review|sign)/iu;
const APPROVER_BEFORE_RE = /(?:(?:approval|approved|review|reviewed|sign[ -]?off)\s+(?:from|by)|goe?s?\s+to|(?:head|vp|president|director)\s+of)\s+(?:(?:a|an|the)\s+)?$/iu;

/* Occurrences of the site's own team names that are not written as an approver. */
function ownTeamsIn(raw, teams) {
  if (!teams.own.size) return [];
  return [...raw.matchAll(teams.re)].flatMap((m) => {
    const [start, end] = [m.index, m.index + m[1].length];
    const name = m[1].toLowerCase().replace(/\s+/g, ' ');
    if (!teams.own.has(name) || APPROVER_AFTER_RE.test(raw.slice(end)) || APPROVER_BEFORE_RE.test(raw.slice(0, start))) return [];
    return [{ value: teams.names.get(name), start, end, stop: m.index + m[0].length }];
  });
}

/** Finds all tokens in one segment. `masked` has every understood stretch blanked out. */
function lex(raw, teams) {
  let masked = raw;
  const tokens = [];
  const phrases = [];
  const take = (start, end) => { phrases.push({ start, end }); masked = blank(masked, start, end); };
  const add = (type, value, start, end, extra) => tokens.push({ type, value, start, end, ...extra });
  const each = (re, fn) => { for (const m of [...masked.matchAll(re)]) fn(m, m.index, m.index + m[0].length); };

  for (const t of ownTeamsIn(raw, teams)) { add('team', t.value, t.start, t.end); take(t.start, t.stop); }
  // The sentence with those names hidden, so their words are not read as anything else.
  const plain = masked;

  each(VENDOR_RE, (m, s, e) => {
    const word = m[1].toLowerCase();
    add('vendor', word === 'existing' ? 'approved' : word, s, e);
    take(s, e);
  });
  each(GOAL_NOT_LINKED_RE, (m, s, e) => { add('goal', false, s, e); take(s, e); });
  const numbered = /\d/.test(raw);
  const mentionsGoal = /goal/i.test(plain);
  const mentionsApprover = APPROVER_WORDS.test(plain);
  for (const re of mentionsGoal ? GOAL_HEALTH_RES : []) {
    each(re, (m, s, e) => { add('goalHealth', m[1].toUpperCase().replace(/[ -]/g, '_'), s, e); take(s, e); });
  }
  each(GOAL_LINKED_RE, (m, s, e) => { add('goal', true, s, e); take(s, e); });

  // "per purchase" is what every limit means; "per month" or "per person" stays unknown.
  each(/(?<![\p{L}])per\s+(?:purchase|request|order|transaction)(?![\p{L}])/giu, (m, s, e) => take(s, e));

  let unclear = false;
  let compound = false;
  const listed = /,|&|(?<![\p{L}])and(?![\p{L}])/iu.test(raw) && /approv|review|sign|(?<![\p{L}])go(?:es)?\s+to(?![\p{L}])/iu.test(raw);
  for (const re of listed ? COMPOUND_PATTERNS : []) {
    each(re, (m, s, e) => {
      const found = compoundOf(m.groups.list);
      if (!found) return;
      if (ROLE_AFTER_RE.test(plain.slice(e)) || ROLE_BEFORE_RE.test(plain.slice(0, s))) unclear = compound = true;
      if (/(?:(?<![\p{L}])(?:not|never|no longer|cannot)|n['’]t)\s+(?:(?:be|yet|been|automatically)\s+)?$/iu.test(raw.slice(Math.max(0, s - 30), s))) unclear = true;
      add('verdict', found.verdict, s, e, { approvers: found.approvers });
      take(s, e);
    });
  }
  // Every verdict phrase contains one of these words, so a line without any needs no scan.
  const mentionsVerdict = /approv|review|sign|goe?s?\s|refus|prohibit|declin|forbid|bann|allow|permit|reimburs|purchas|spend/i.test(raw);
  for (const [tier, re, named] of mentionsVerdict ? VERDICT_PATTERNS : []) {
    if ((named || !tier) && !mentionsApprover) continue;
    each(re, (m, s, e) => {
      const title = tier ? null : titleOf(m.groups.title);
      if (!tier && !title) return;
      const verdict = tier ?? title.verdict;
      const approver = named ?? title?.approver;
      if (approver && (ROLE_AFTER_RE.test(plain.slice(e)) || ROLE_BEFORE_RE.test(plain.slice(0, s)))) unclear = compound = true;
      if (/(?:(?<![\p{L}])(?:not|never|no longer|cannot)|n['’]t)\s+(?:(?:be|yet|been|automatically)\s+)?$/iu.test(raw.slice(Math.max(0, s - 30), s))) unclear = true;
      // "no Finance approval" says nothing about a VP, so it cannot sit beside a VP mention or be absolute.
      if (verdict === 'AUTO_APPROVED' && /finance/i.test(m[0]) && /(?<![\p{L}])(?:vp|vice[ -]president|never|always|regardless)(?![\p{L}])/iu.test(raw)) unclear = true;
      add('verdict', verdict, s, e, approver ? { approver } : undefined);
      take(s, e);
    });
  }

  const fieldOf = (word) => (/more|over|above/i.test(word) ? 'min' : 'max');
  for (const measure of numbered ? MEASURES : []) {
    // Weeks are exact calendar days. A bare first number of a range takes the unit of the second.
    const bound = (field, inclusive, [s, e], unitFrom = [s, e]) => {
      const own = /\p{L}|%/u.test(raw.slice(s, e)) ? raw.slice(s, e) : raw.slice(...unitFrom);
      const weeks = measure.type === 'days' && /week/i.test(own);
      add(measure.type, parseFloat(raw.slice(s, e)) * (weeks ? 7 : 1), s, e, { field, inclusive, ...(weeks && { weeks }) });
    };
    each(measure.range, (m, s, e) => {
      const g = m[1] ? 1 : 3;
      bound('min', true, m.indices[g], m.indices[g + 1]);
      bound('max', true, m.indices[g + 1]);
      take(s, e);
    });
    each(measure.suffix, (m, s, e) => { bound(fieldOf(m[2]), true, m.indices[1]); take(s, e); });
    each(measure.prefix, (m, s, e) => {
      const [field, inclusive] = PREFIXES[m[1].toLowerCase().replace(/\s+/g, ' ')];
      bound(field, inclusive, m.indices[2]);
      take(s, e);
    });
  }

  const amount = (field, inclusive, [s, e]) => {
    const text = raw.slice(s, e);
    const euro = EUR_RE.test(text);
    const pound = GBP_RE.test(text);
    if ((euro && pound) || ((euro || pound) && text.includes('$'))) unclear = true;
    add('amount', parseMoney(text), s, e, { field, inclusive, ...((euro || pound) && { currency: euro ? 'EUR' : 'GBP' }) });
    return tokens.at(-1);
  };
  /* "per person", "per month", "/year": the words right after an amount. */
  const basisAt = (at) => {
    const person = PER_PERSON_RE.exec(raw.slice(at));
    if (person) return { per: 'person', length: person[0].length };
    const cadence = CADENCE_RE.exec(raw.slice(at));
    return cadence ? { per: cadenceOf(cadence[1] ?? cadence[2] ?? cadence[3]), length: cadence[0].length } : null;
  };
  // "per person" belongs to the amount it follows; both ends of a range share it, and share the euro sign.
  const perPerson = (found) => {
    const last = found.at(-1);
    const basis = basisAt(last.end);
    if (basis) take(last.end, last.end + basis.length);
    const shared = found.find((t) => t.currency)?.currency;
    for (const token of found) {
      if (basis) token.per = basis.per;
      if (shared) token.currency ??= shared;
    }
  };
  each(RANGE_RE, (m, s, e) => {
    const g = m[1] ? 2 : m[4] ? 5 : 7;
    const found = [amount('min', true, m.indices[g]), amount('max', true, m.indices[g + 1])];
    take(s, e);
    perPerson(found);
  });
  each(SUFFIX_RE, (m, s, e) => {
    const token = amount(fieldOf(m[2]), true, m.indices[1]);
    take(s, e);
    const basis = basisAt(e);
    if (basis) { token.per = basis.per; take(e, e + basis.length); } else perPerson([token]);
  });
  each(PREFIX_RE, (m, s, e) => {
    const [field, inclusive] = PREFIXES[m[1].toLowerCase().replace(/\s+/g, ' ')];
    const token = amount(field, inclusive, m.indices[2]);
    take(s, e);
    perPerson([token]);
  });
  each(CADENCE_ADJECTIVE_RE, (m, s, e) => {
    const per = cadenceOf(m[1]);
    const amounts = tokens.filter((t) => t.type === 'amount');
    if (!amounts.length || amounts.some((t) => t.per && t.per !== per)) { unclear = true; return; }
    for (const token of amounts) token.per = per;
    take(s, e);
  });
  const anaphora = [];
  each(THAT_RE, (m, s, e) => {
    anaphora.push({ side: /above|over|more/i.test(m[1]) ? 'min' : 'max', start: s });
    take(s, e);
  });

  for (const [value, pattern] of CATEGORIES) {
    each(new RegExp(String.raw`(?<![\p{L}\p{N}-])(?:${pattern.source})(?![\p{L}\p{N}])`, 'giu'), (m, s, e) => {
      add('category', value, s, e);
      if (/^subscription/i.test(m[0])) add('category', true, s, e, { field: 'recurring' });
      take(s, e);
    });
  }

  each(teams.re, (m, s, e) => {
    const name = m[1];
    const team = teams.names.get(name.toLowerCase().replace(/\s+/g, ' '));
    if (team === 'IT' && name !== 'IT') return;
    if (team === 'People' && !m[2]) {
      // "people" as an ordinary noun is not a team.
      if (name[0] !== 'P' || /^\s+(?:who|whose|in|from|on|at|with)(?![\p{L}])/iu.test(raw.slice(e))) return;
    }
    add('team', team, s, s + name.length);
    take(s, e);
  });

  each(/(?<![\p{L}-])recurring(?![\p{L}])/giu, (m, s, e) => { add('category', true, s, e, { field: 'recurring' }); take(s, e); });
  each(/(?<![\p{L}-])emergenc(?:y|ies)(?![\p{L}])/giu, (m, s, e) => { add('category', true, s, e, { field: 'emergency' }); take(s, e); });

  const capped = readCap(raw, masked, tokens);
  const noPeriod = capped === NO_PERIOD;
  if (noPeriod) unclear = true;
  else if (capped !== null) masked = capped;

  tokens.sort((a, b) => a.start - b.start);
  return { raw, masked, tokens, phrases, anaphora, unclear, compound, noPeriod };
}

function conditionsFrom(tokens) {
  const c = emptyConditions();
  let ok = true;
  const uniq = (list, v) => { if (!list.includes(v)) list.push(v); };
  for (const t of tokens) {
    if (t.type === 'team') uniq(c.teams, t.value);
    else if (t.type === 'vendor') uniq(c.vendorStatus, t.value);
    else if (t.type === 'goal') {
      if (c.goalLinked != null && c.goalLinked !== t.value) ok = false;
      c.goalLinked = t.value;
    }
    else if (t.type === 'category') {
      if (t.field) c[t.field] = true;
      else uniq(c.categories, t.value);
    } else if (t.type === 'goalHealth') {
      if (c.goalLinked === false || (c.goalHealth && !c.goalHealth.includes(t.value))) ok = false;
      c.goalLinked = true;
      c.goalHealth ??= [];
      uniq(c.goalHealth, t.value);
    } else if (THRESHOLD_UNITS.includes(t.type)) {
      const extra = { ...(t.currency && { currency: t.currency }), ...(t.per && { per: t.per }), ...(t.period && { period: t.period, scope: t.scope }) };
      const range = c[t.type] ??= { min: null, max: null, minInclusive: true, maxInclusive: true, ...extra };
      // One sentence cannot bound a total in dollars and a per-person figure, or two currencies.
      if (range.currency !== t.currency || range.per !== t.per || range.period !== t.period || (t.period && range.scope !== t.scope)) ok = false;
      if (range[t.field] !== null) ok = false;
      range[t.field] = t.value;
      range[`${t.field}Inclusive`] = t.inclusive;
    }
  }
  return { conditions: c, ok };
}

// A list such as "new vendors or over $500" means "either", which one clause cannot express.
function hasDisjunction(lexed, tokens) {
  const kind = (t) => t.field === 'recurring' || t.field === 'emergency' ? t.field : t.type;
  const added = (t) => t.type === 'percent' || t.type === 'days' || t.type === 'hours' || t.type === 'goalHealth' || Boolean(t.currency || t.per);
  const measure = (t) => THRESHOLD_UNITS.includes(t.type);
  // "discounts over 15% and offsites over $500" is two rules, not one.
  const bounds = tokens.filter(measure);
  for (let i = 1; i < bounds.length; i++) {
    const [a, b] = [bounds[i - 1], bounds[i]];
    if (a.type !== b.type && tokens.some((t) => (t.type === 'category' || t.type === 'team') && t.start >= a.end && t.start < b.start)) return true;
  }
  for (let i = 1; i < tokens.length; i++) {
    const a = tokens[i - 1];
    const b = tokens[i];
    if (a.type === 'verdict' || b.type === 'verdict') continue;
    const between = lexed.masked.slice(a.end, b.start);
    if (/(?<![\p{L}])or(?![\p{L}])/iu.test(between) && (kind(a) !== kind(b) || a.type === 'amount' || added(a) || added(b))) return true;
    if (/(?<![\p{L}])(?:and|or)\s+(?:(?:all|any)\s+)?(?:purchases?|requests?|orders?|anything)(?![\p{L}])/iu.test(between)) return true;
  }
  return false;
}

// ---------- parsing one sentence ----------

function residueOk(masked) {
  const words = masked.match(/[\p{L}\p{N}$€£¥%<>=]+/gu) ?? [];
  return words.every((w) => FILLER.has(w.toLowerCase()));
}

/** Splits a part of a sentence into its main condition text and its exceptions. */
function findExceptions(lexed) {
  const marks = [...lexed.masked.matchAll(/(?<![\p{L}])(?:except(?:\s+for)?|unless|other than)(?![\p{L}])/giu)];
  const verdicts = lexed.tokens.filter((t) => t.type === 'verdict');
  return marks.map((m, i) => {
    const start = m.index;
    let end = marks[i + 1]?.index ?? lexed.raw.length;
    const verdict = verdicts.find((v) => v.start >= start);
    if (verdict && verdict.start < end) {
      const before = lexed.masked.slice(0, verdict.start);
      const leads = !/[\p{L}\p{N}\u0001]/u.test(lexed.masked.slice(0, start));
      const comma = leads ? before.indexOf(',', start) : before.lastIndexOf(',');
      end = comma > start ? comma : verdict.start;
    }
    while (end > start && /[\s,.!?;]/.test(lexed.raw[end - 1])) end--;
    return { start, bodyStart: start + m[0].length, end };
  });
}

/** Returns a parsed clause body, or null when any part is not understood. */
function parsePart(lexed, previous) {
  const verdicts = lexed.tokens.filter((t) => t.type === 'verdict');
  if (verdicts.length !== 1 || lexed.unclear) return null;
  const exceptionSpans = findExceptions(lexed);
  const inException = (t) => exceptionSpans.some((x) => t.start >= x.start && t.start < x.end);
  let residue = lexed.masked;
  const exceptions = [];

  for (const x of exceptionSpans) {
    // "except gift cards or new vendors" is two independent exceptions.
    const body = lexed.masked.slice(x.bodyStart, x.end);
    const cuts = [...body.matchAll(/(?<![\p{L}])(?:and|or)(?![\p{L}])|,/giu)].map((m) => x.bodyStart + m.index);
    // "except over 15% and over $5,000" cannot be split into two separate exceptions.
    const inBody = lexed.tokens.filter((t) => t.start >= x.bodyStart && t.start < x.end && THRESHOLD_UNITS.includes(t.type));
    if (inBody.some((t) => t.type !== 'amount') && cuts.some((at) => /^and/i.test(lexed.masked.slice(at))
      && inBody.some((t) => t.start < at) && inBody.some((t) => t.start > at))) return null;
    let from = x.bodyStart;
    for (const to of [...cuts, x.end]) {
      const tokens = lexed.tokens.filter((t) => t.start >= from && t.start < to);
      from = to;
      if (!tokens.length) continue;
      const { conditions, ok } = conditionsFrom(tokens);
      if (!ok || !hasConditions(conditions)) return null;
      exceptions.push({ conditions, start: x.start, end: x.end });
    }
    if (!lexed.tokens.some((t) => t.start >= x.bodyStart && t.start < x.end)) return null;
    if (!residueOk(residue.slice(x.bodyStart, x.end))) return null;
    residue = blank(residue, x.start, x.end);
  }

  // An exception cannot carry a total of its own.
  if (exceptions.some((x) => x.conditions.cap)) return null;
  const main = lexed.tokens.filter((t) => !inException(t));
  if (hasDisjunction(lexed, main)) {
    lexed.disjunction = true;
    return null;
  }
  if (!main.includes(verdicts[0])) return null;
  const { conditions, ok } = conditionsFrom(main);
  if (!ok) return null;

  let inherited = false;
  if (lexed.anaphora.length) {
    const side = lexed.anaphora[0].side;
    const other = side === 'min' ? 'max' : 'min';
    const units = previous ? measured(previous.conditions) : [];
    const unit = units[0];
    const prior = units.length === 1 ? previous.conditions[unit] : null;
    if (lexed.anaphora.length > 1 || !prior || prior[other] === null || conditions[unit]) return null;
    conditions[unit] = { ...prior, min: null, max: null, minInclusive: true, maxInclusive: true };
    conditions[unit][side] = prior[other];
    conditions[unit][`${side}Inclusive`] = !prior[`${other}Inclusive`];
    inherited = true;
  }
  if (lexed.tokens.some((t) => t.currency) && USD_RE.test(lexed.raw)) return null;

  const fallbackMatch = [...residue.matchAll(FALLBACK_RE)][0];
  if (fallbackMatch) residue = blank(residue, fallbackMatch.index, fallbackMatch.index + fallbackMatch[0].length);
  if (!residueOk(residue)) return null;

  const fallback = Boolean(fallbackMatch) && !hasConditions(conditions);
  if (previous) {
    const scoped = ['teams', 'vendorStatus', 'categories'].some((k) => previous.conditions[k].length)
      || previous.conditions.recurring || previous.conditions.emergency || previous.conditions.goalLinked != null;
    // "otherwise" after a narrow clause in one sentence is not a policy-wide fallback.
    if (fallbackMatch && scoped) return null;
    if (!fallback) {
      if (!hasConditions(conditions)) return null;
      for (const k of ['teams', 'vendorStatus', 'categories']) {
        if (!conditions[k].length) conditions[k] = [...previous.conditions[k]];
      }
      conditions.recurring ??= previous.conditions.recurring;
      conditions.emergency ??= previous.conditions.emergency;
      if (conditions.goalLinked == null && previous.conditions.goalLinked != null) conditions.goalLinked = previous.conditions.goalLinked;
      if (!conditions.goalHealth && previous.conditions.goalHealth && conditions.goalLinked === true) conditions.goalHealth = [...previous.conditions.goalHealth];
    }
  } else if (!fallback && !hasConditions(conditions) && !exceptions.length && !SUBJECT_RE.test(lexed.raw)) {
    return null;
  }

  // A day count only means something for things that last days, a percentage only for a discount or a deal.
  const sets = [conditions, ...exceptions.map((x) => x.conditions)];
  const about = (set, wanted) => [...conditions.categories, ...set.categories].some((c) => wanted.includes(c));
  if (sets.some((set) => set.days && !about(set, DAY_CATEGORIES))) return null;
  if (sets.some((set) => set.percent && !about(set, ['discounts']) && !/(?<![\p{L}])deals?(?![\p{L}])/iu.test(lexed.raw))) return null;

  if (sets.some((set) => set.hours && !about(set, HOUR_CATEGORIES))) return null;
  // A monthly or yearly limit is the price of one recurring request, never a running total.
  const periodic = sets.filter((set) => set.amount?.per === 'month' || set.amount?.per === 'year');
  const recurringSubject = (set) => {
    const categories = set.categories.length ? set.categories : conditions.categories;
    return set.recurring || conditions.recurring || (categories.length > 0 && categories.every((x) => RECURRING_CATEGORIES.includes(x)));
  };
  if (periodic.length && (TOTAL_RE.test(lexed.raw) || !periodic.every(recurringSubject))) {
    lexed.periodic = true;
    return null;
  }

  return {
    kind: fallback ? 'fallback' : 'rule',
    verdict: verdicts[0].value,
    approver: verdicts[0].approver,
    approvers: verdicts[0].approvers,
    absolute: verdicts[0].value === 'REFUSED' || /(?<![\p{L}])(?:always|never|regardless)(?![\p{L}])/iu.test(lexed.raw),
    conditions,
    exceptions,
    tokens: lexed.tokens.map((t) => (inException(t) ? { ...t, scope: 'exception' } : t)),
    inherited,
  };
}

function sentenceParts(source, segment, teams) {
  const raw = source.slice(segment.start, segment.end);
  const whole = lex(raw, teams);
  const verdicts = whole.tokens.filter((t) => t.type === 'verdict');
  if (verdicts.length < 2) return [{ ...segment, lexed: whole }];
  if (verdicts.some((v) => v.value === 'AUTO_APPROVED' && /finance/i.test(raw.slice(v.start, v.end)))) return null;
  if (/(?<![\p{L}])(?:except|unless|other than)(?![\p{L}])/iu.test(raw)) return null;
  const parts = [];
  let from = 0;
  for (let i = 0; i < verdicts.length - 1; i++) {
    const gapStart = verdicts[i].end;
    const gap = whole.masked.slice(gapStart, verdicts[i + 1].start);
    const cut = /,\s*(?:(?:and|but|then|while|whereas)(?![\p{L}])\s*)?/iu.exec(gap)
      ?? /\s+(?:and|but|while|whereas)\s+/iu.exec(gap);
    if (!cut) return null;
    parts.push([from, gapStart + cut.index]);
    from = gapStart + cut.index + cut[0].length;
  }
  parts.push([from, raw.length]);
  return parts.map(([s, e]) => ({ start: segment.start + s, end: segment.start + e, lexed: lex(raw.slice(s, e), teams) }));
}

function whyUnparsed(parts) {
  const some = (test) => parts.some((part) => test(part.lexed));
  if (some((l) => l.disjunction)) {
    return 'This sentence joins different conditions with "or", so it is not applied. Write one sentence for each alternative, for example one for new vendors and one for purchases over $500.';
  }
  if (some((l) => l.noPeriod)) {
    return 'This sentence is not applied. A spend total needs a period, such as "per month" or "per quarter".';
  }
  if (some((l) => l.compound || (OTHER_SIGNER_RE.test(l.raw) && /(?<![\p{L}])(?:and|or)(?![\p{L}])/iu.test(l.raw)))) {
    return 'This sentence is not applied. To require several approvers, write two to four known roles joined by "and", such as "Legal and CFO approval". "X or Y" approval is not supported.';
  }
  if (some((l) => l.periodic || (CADENCE_IN_TEXT.test(l.raw) && TOTAL_RE.test(l.raw)) || /(?<![\p{L}])(?:cumulative|combined)(?![\p{L}])/iu.test(l.raw))) {
    return 'This sentence is not applied. A spend total needs an amount of money, one period (week, month, quarter or year) and whose total it is, such as "Team monthly spend over $15,000" or "Vendor spend over $25,000 per quarter". Without a spend word, a monthly or yearly limit is the price of one recurring request.';
  }
  if (some((l) => !l.tokens.some((t) => t.type === 'verdict') && OTHER_SIGNER_RE.test(l.raw))) {
    return 'This sentence was not understood, so it is not applied. To name an approver, use one role, such as Director, Legal or Head of Marketing, or ask for Finance or VP approval.';
  }
  return NOT_UNDERSTOOD;
}
const NOT_UNDERSTOOD = 'This sentence was not understood, so it is not applied.';
const CADENCE_IN_TEXT = /\/\s?(?:week|month|quarter|year)|(?<![\p{L}])(?:(?:per|a|each|every)\s+(?:week|month|quarter|year)|weekly|monthly|quarterly|annually|annual|yearly)(?![\p{L}])/iu;

// ---------- settings ----------

const FOREIGN = String.raw`(?<currency>[A-Za-z]{3}|euros?|pounds?(?:\s+sterling)?)`;
const RATE = String.raw`(?<rate>\d{1,9}(?:\.\d{1,12})?)`;
const DOLLARS = String.raw`(?:USD|(?:US\s+)?dollars?)`;
const SETTING_RES = [
  new RegExp(String.raw`^exchange\s+rate\s*:\s*1\s*${FOREIGN}\s*=\s*${RATE}\s*${DOLLARS}\s*[.;!]?$`, 'iu'),
  new RegExp(String.raw`^use\s+${RATE}\s*${DOLLARS}\s+(?:per|for\s+(?:1|one|a))\s+${FOREIGN}\s*[.;!]?$`, 'iu'),
];

/* "Exchange rate: 1 EUR = 1.10 USD." sets how money is converted and decides nothing. */
function parseSetting(raw) {
  const found = SETTING_RES.map((re) => re.exec(raw.trim())).find(Boolean);
  if (!found) return null;
  const { currency, rate } = found.groups;
  const code = /^euro/i.test(currency) ? 'EUR' : /^pound/i.test(currency) ? 'GBP' : currency.toUpperCase();
  return { currency: code, rate: Number(rate), decimals: (rate.split('.')[1] ?? '').replace(/0+$/, '').length };
}

/* Why a rate cannot be used, or null. */
function rateProblem({ currency, rate, decimals }) {
  const { min, max, decimals: places } = FX_RATE_LIMITS;
  if (currency !== 'EUR' && currency !== 'GBP') return `Only EUR and GBP rates against USD can be set, not ${currency}.`;
  if (rate < min || rate > max) return `The ${currency} rate ${rate} is out of range. Use a rate from ${min} to ${max} USD.`;
  if (decimals > places) return `The ${currency} rate has too many decimals. Use at most ${places}.`;
  return null;
}

/* The usable rates of the enabled settings (the first one per currency), with the problems found. */
function readRates(clauses) {
  const rates = {};
  const problems = [];
  for (const c of clauses) {
    if (c.kind !== 'setting' || !c.enabled) continue;
    const { currency } = c.setting;
    const problem = rateProblem(c.setting);
    if (problem) problems.push([c, 'INVALID_RATE', problem]);
    else if (Object.hasOwn(rates, currency)) problems.push([c, 'DUPLICATE_RATE', `The ${currency} rate is set twice. Keep one; the first, ${rates[currency]} USD, is used.`]);
    else rates[currency] = c.setting.rate;
  }
  return { rates: Object.keys(rates).length ? rates : null, problems };
}

// ---------- ordering and analysis ----------

const specificity = (c) => [c.scopeText?.length, c.teams.length, c.vendorStatus.length, c.categories.length, c.recurring, c.emergency, c.goalLinked != null, c.goalHealth?.length].filter(Boolean).length;
const tier = (cl) => (cl.kind === 'fallback' ? 2 : cl.absolute ? 0 : 1);

/** Enabled rule clauses (then the fallback) in evaluation order. */
export function clausePriority(ast) {
  return ast.clauses
    .filter((c) => c.enabled && !['unparsed', 'setting', 'requirement'].includes(c.kind))
    .sort((a, b) => tier(a) - tier(b)
      || (tier(a) === 1 ? specificity(b.conditions) - specificity(a.conditions) : 0)
      || a.index - b.index);
}

const bounds = (a) => a ?? { min: null, max: null, minInclusive: true, maxInclusive: true };
const emptyRange = (a) => a.min !== null && a.max !== null && (a.min > a.max || (a.min === a.max && !(a.minInclusive && a.maxInclusive)));

function intersectAmount(x, y) {
  const a = bounds(x);
  const b = bounds(y);
  const pick = (side, better) => {
    const inc = `${side}Inclusive`;
    if (a[side] === null) return [b[side], b[inc]];
    if (b[side] === null) return [a[side], a[inc]];
    if (a[side] === b[side]) return [a[side], a[inc] && b[inc]];
    return better(a[side], b[side]) ? [a[side], a[inc]] : [b[side], b[inc]];
  };
  const [min, minInclusive] = pick('min', (p, q) => p > q);
  const [max, maxInclusive] = pick('max', (p, q) => p < q);
  return { min, max, minInclusive, maxInclusive };
}

function amountContains(outer, inner) {
  if (!outer) return true;
  if (inner && (outer.currency !== inner.currency || outer.per !== inner.per || outer.period !== inner.period || outer.scope !== inner.scope)) return false;
  const both = intersectAmount(outer, inner);
  const i = bounds(inner);
  return ['min', 'max', 'minInclusive', 'maxInclusive'].every((k) => (k.endsWith('Inclusive') && i[k.slice(0, 3)] === null) || both[k] === i[k]);
}

const LISTS = ['teams', 'vendorStatus', 'categories'];
// A ceiling on a total only carries over when both totals count the same requests.
const sameCounted = (a, b) => [...LISTS, 'scopeText', 'goalHealth', 'goalLinked', 'recurring', 'emergency'].every((k) => String(a[k]) === String(b[k]));
const contains = (outer, inner) => (!outer.cap || outer.cap.max === null || sameCounted(outer, inner)) && THRESHOLD_UNITS.every((unit) => amountContains(outer[unit], inner[unit]))
  && (!outer.goalHealth || Boolean(inner.goalHealth?.every((h) => outer.goalHealth.includes(h))))
  && (outer.scopeText ?? []).every((s) => (inner.scopeText ?? []).includes(s))
  && LISTS.every((k) => !outer[k].length || (inner[k].length > 0 && inner[k].every((v) => outer[k].includes(v))))
  && (!outer.recurring || Boolean(inner.recurring))
  && (!outer.emergency || Boolean(inner.emergency))
  && (outer.goalLinked == null || outer.goalLinked === inner.goalLinked);

function intersect(a, b) {
  // One request has one currency. A total and a per-person figure can both hold, but share no single range.
  const x = a.amount;
  const y = b.amount;
  if (x && y && x.currency !== y.currency) return null;
  const mixed = x && y && x.per !== y.per;
  const amount = mixed ? { ...x, per: 'mixed' } : intersectAmount(x, y);
  if (!mixed && emptyRange(amount)) return null;
  const extra = x ?? y;
  if (!mixed && extra?.currency) amount.currency = extra.currency;
  if (!mixed && extra?.per) amount.per = extra.per;
  if (a.goalLinked != null && b.goalLinked != null && a.goalLinked !== b.goalLinked) return null;
  const out = { ...emptyConditions(), amount, recurring: a.recurring || b.recurring, emergency: a.emergency || b.emergency };
  if (a.goalLinked != null || b.goalLinked != null) out.goalLinked = a.goalLinked ?? b.goalLinked;
  // Different totals, or totals over different requests, can both hold.
  if (a.cap || b.cap) {
    const comparable = a.cap && b.cap && a.cap.period === b.cap.period && a.cap.scope === b.cap.scope && sameCounted(a, b);
    out.cap = comparable ? { ...a.cap, ...intersectAmount(a.cap, b.cap) } : a.cap ?? b.cap;
    if (comparable && emptyRange(out.cap)) return null;
  }
  for (const unit of ['percent', 'days', 'hours']) {
    if (!a[unit] && !b[unit]) continue;
    out[unit] = intersectAmount(a[unit], b[unit]);
    if (emptyRange(out[unit])) return null;
  }
  if (a.scopeText || b.scopeText) out.scopeText = [...new Set([...a.scopeText ?? [], ...b.scopeText ?? []])];
  if (a.goalHealth || b.goalHealth) {
    out.goalHealth = !a.goalHealth ? b.goalHealth : !b.goalHealth ? a.goalHealth : a.goalHealth.filter((h) => b.goalHealth.includes(h));
    if (!out.goalHealth.length) return null;
  }
  for (const k of LISTS) {
    out[k] = !a[k].length ? b[k] : !b[k].length ? a[k] : a[k].filter((v) => b[k].includes(v));
    if (!out[k].length && a[k].length && b[k].length) return null;
  }
  return out;
}

function analyse(clauses, parseDiagnostics, siteTeams = null) {
  const diagnostics = [...parseDiagnostics];
  const report = (code, severity, message, list, span) => diagnostics.push({ code, severity, message, clauseIds: list.map((c) => c.id), span: span ? { ...span } : null });
  for (const [c, code, message] of readRates(clauses).problems) report(code, 'error', message, [c], c.span);
  if (siteTeams?.length) {
    const key = (t) => t.trim().toLowerCase().replace(/\s+/g, ' ');
    const found = new Set(siteTeams.map(key));
    for (const c of clauses) {
      if (!c.enabled) continue;
      for (const name of new Set(c.tokens.filter((t) => t.type === 'team').map((t) => t.value))) {
        if (!found.has(key(name))) report('TEAM_NOT_FOUND', 'warning', `No team named "${name}" was found among the teams read on this site. Check the name.`, [c], c.span);
      }
    }
  }
  const order = clausePriority({ clauses });
  const inverted = (c) => THRESHOLD_UNITS.find((unit) => c.conditions[unit] && emptyRange(c.conditions[unit]));
  for (const c of order) {
    const unit = inverted(c);
    if (unit) report('INVALID_RANGE', 'error', `The ${unit} range in ${c.id} is empty or inverted, so it can never match.`, [c], c.span);
  }
  const valid = order.filter((c) => !inverted(c));
  const shadowedBy = new Map();
  valid.forEach((c, i) => {
    const winner = valid.slice(0, i).find((e) => !e.exceptions.length && contains(e.conditions, c.conditions));
    if (!winner) return;
    shadowedBy.set(c.id, winner.id);
    report('SHADOWED_CLAUSE', 'warning', `${c.id} can never decide a request: ${winner.id} is checked first and covers it.`, [c, winner], c.span);
  });
  const rules = valid.filter((c) => c.kind === 'rule').sort((a, b) => a.index - b.index);
  rules.forEach((b, i) => {
    const a = rules.slice(0, i).find((x) => {
      if (x.verdict === b.verdict || x.absolute !== b.absolute) return false;
      if (!x.absolute && specificity(x.conditions) !== specificity(b.conditions)) return false;
      if (shadowedBy.get(b.id) === x.id) return false;
      const both = intersect(x.conditions, b.conditions);
      return both !== null && ![...x.exceptions, ...b.exceptions].some((e) => contains(e.conditions, both));
    });
    if (a) report('OVERLAPPING_RANGES', 'warning', `${a.id} and ${b.id} can both match and give different verdicts; only their order in the text decides.`, [a, b], b.span);
  });
  if (!clauses.some((c) => c.enabled && c.kind === 'fallback')) {
    report('MISSING_FALLBACK', 'warning', 'No fallback such as "Everything else needs Finance approval".', [], null);
  }
  return diagnostics;
}

// ---------- compile ----------

export const UNSURE_MESSAGE = 'The readings of this sentence do not agree, so it is left to you. Write it as a shorter rule, or leave it out.';

/* Sentences worth a second reading: not understood, or a duty. A sentence that decides requests is not among them. */
export const wantsSecondReading = (clause) => clause.enabled && !clause.assisted && ['unparsed', 'requirement'].includes(clause.kind);

/* The models' answers beside the app's own reading. See settleReadings. */
export function secondReading(sentence, proposals) {
  const { clauses } = compilePolicy(sentence);
  return settleReadings(sentence, proposals, clauses.length === 1 && clauses[0].kind === 'requirement' ? clauses[0] : null);
}

/* `readings`: proposals a person accepted, by sentenceKey. Each is checked again here before it is used. */
export function compilePolicy(text, { knownTeams = [], siteTeams, readings = {} } = {}) {
  if (typeof text !== 'string') throw new TypeError('Policy text must be a string');
  if (!Array.isArray(knownTeams) || knownTeams.some((t) => typeof t !== 'string')) throw new TypeError('knownTeams must be an array of strings');
  if (siteTeams != null && (!Array.isArray(siteTeams) || siteTeams.some((t) => typeof t !== 'string'))) throw new TypeError('siteTeams must be an array of strings');
  const site = (siteTeams ?? []).map((t) => t.trim()).filter(Boolean);
  const extra = knownTeams.map((t) => t.trim()).filter(Boolean);
  const teams = teamMatcher(extra);
  const clauses = [];
  const parseDiagnostics = [];
  const used = {};

  const addClause = (start, end, body) => {
    const index = clauses.length;
    const clause = {
      id: `c${index + 1}`, index, enabled: true, kind: body.kind, absolute: body.absolute,
      rawText: text.slice(start, end), span: { start, end },
      conditions: body.conditions,
      exceptions: body.exceptions.map((x) => ({
        conditions: x.conditions,
        rawText: text.slice(start + x.start, start + x.end),
        span: { start: start + x.start, end: start + x.end },
      })),
      verdict: body.verdict,
      tokens: body.tokens.map(({ inclusive, ...t }) => ({
        ...t, ...((t.type === 'percent' || t.type === 'days' || t.type === 'hours') && { inclusive }), start: start + t.start, end: start + t.end, rawText: text.slice(start + t.start, start + t.end),
      })),
    };
    if (body.setting) clause.setting = body.setting;
    if (body.inherited) clause.inheritsAmountFrom = `c${index}`;
    if (body.approver) clause.approver = body.approver;
    if (body.approvers) clause.approvers = [...body.approvers];
    for (const k of ['approversMode', 'requires', 'deadline', 'notes', 'reading', 'reasonCode', 'verbatim', 'assisted']) if (body[k]) clause[k] = body[k];
    clauses.push(clause);
    return clause;
  };
  const unparsed = (segment) => ({
    kind: 'unparsed', absolute: false, verdict: null, conditions: emptyConditions(), exceptions: [], tokens: [], start: segment.start, end: segment.end,
  });
  const diagnose = (code, severity, message, clause) => parseDiagnostics.push({ code, severity, message, clauseIds: [clause.id], span: { ...clause.span } });

  const ignored = (start, end) => parseDiagnostics.push({
    code: 'IGNORED_HEADING', severity: 'info', clauseIds: [], span: { start, end },
    message: `Read as a heading, not a rule: "${text.slice(start, end)}"`,
  });
  for (const heading of text.matchAll(/^[ \t]*#{1,6}[ \t][^\r\n]*/gm)) ignored(heading.index, heading.index + heading[0].length);

  for (const segment of splitSegments(text)) {
    const raw = text.slice(segment.start, segment.end);
    const setting = parseSetting(raw);
    if (setting) {
      addClause(segment.start, segment.end, { kind: 'setting', absolute: false, verdict: null, conditions: emptyConditions(), exceptions: [], tokens: [], setting });
      continue;
    }
    const ambiguous = AMBIGUOUS_RE.exec(ownTeamsIn(raw, teams).reduce((s, t) => blank(s, t.start, t.stop), raw));
    let parts = null;
    let bodies = null;
    if (!ambiguous) {
      parts = sentenceParts(text, segment, teams);
      if (parts) {
        bodies = [];
        for (const part of parts) {
          const body = parsePart(part.lexed, bodies.at(-1));
          if (!body) { bodies = null; break; }
          bodies.push(body);
        }
      }
    }
    // "..., otherwise they are refused" speaks of the same purchases, not of everything else.
    if (/(?<![\p{L}])otherwise,?\s+(?:they|it|these|those|this|such)(?![\p{L}])/iu.test(raw)) bodies = null;
    if (bodies) {
      bodies.forEach((body, i) => addClause(parts[i].start, parts[i].end, body));
      continue;
    }
    // A short label such as "Purchasing rules:" is a heading. A label that names a condition
    // ("Marketing:") would change what the lines under it mean, so that one is an error.
    if (/:$/.test(raw) && !/[\d$]/.test(raw) && raw.length <= 60 && !lex(raw, teams).tokens.length) {
      ignored(segment.start, segment.end);
      continue;
    }
    // Only a sentence the strict parser does not understand reaches the wider reader.
    let read = readSentence(raw, { categories: CATEGORIES, teams: teams.names });
    // What that reader refuses may still state a duty. It is kept in its own words and decides nothing.
    // A sentence that decides requests is never handed to a second reading.
    if (read.body?.kind !== 'rule') {
      const key = sentenceKey(raw);
      const second = Object.hasOwn(readings, key) ? readings[key] : null;
      const accepted = second && !isUnsure(second) ? checkReading(raw, second).body : null;
      if (accepted || isUnsure(second)) used[key] = second;
      if (accepted) read = { body: accepted };
      else if (isUnsure(second)) read = { reason: UNSURE_MESSAGE, unsure: true };
      else if (!read.body) read = readDuty(raw, read);
    }
    if (read.body) {
      const clause = addClause(segment.start, segment.end, read.body);
      if (read.body.verbatim) diagnose('KEPT_AS_WRITTEN', 'info', 'This sentence is kept in its own words for a person to check. It decides no request.', clause);
      continue;
    }
    const notRule = read.code === 'NOT_A_RULE';
    const clause = addClause(segment.start, segment.end, { ...unparsed(segment), ...(notRule && { reasonCode: 'NOT_A_RULE' }) });
    if (ambiguous) diagnose('AMBIGUOUS_WORDING', 'warning', `"${ambiguous[0]}" has no precise meaning. State an exact amount or condition.`, clause);
    let why = whyUnparsed(parts ?? [{ lexed: lex(raw, teams) }]);
    if (read.unsure) why = read.reason;
    else if (why === NOT_UNDERSTOOD) why = notRule ? `${read.reason}, so it is not applied.` : `${why} ${read.reason}`;
    diagnose('UNPARSED_CLAUSE', 'error', why, clause);
    if (notRule) parseDiagnostics.at(-1).reasonCode = 'NOT_A_RULE';
  }

  const ast = { version: 1, source: text, clauses, diagnostics: analyse(clauses, parseDiagnostics, site) };
  if (extra.length) ast.knownTeams = extra;
  if (site.length) ast.siteTeams = site;
  if (Object.keys(used).length) ast.readings = used;
  const { rates } = readRates(clauses);
  if (rates) ast.fxRates = rates;
  return ast;
}

// ---------- mutations ----------

function findClause(ast, clauseId) {
  const clause = ast?.clauses?.find((c) => c.id === clauseId);
  if (!clause) throw new TypeError(`Unknown clause: ${clauseId}`);
  return clause;
}

const withClauses = (ast, clauses) => {
  const { fxRates, ...rest } = ast;
  const { rates } = readRates(clauses);
  return {
    ...rest,
    clauses,
    diagnostics: analyse(clauses, ast.diagnostics.filter((d) => ['UNPARSED_CLAUSE', 'AMBIGUOUS_WORDING', 'IGNORED_HEADING', 'KEPT_AS_WRITTEN'].includes(d.code)), ast.siteTeams),
    ...(rates && { fxRates: rates }),
  };
};

function editSource(ast, token, replacement) {
  const source = ast.source.slice(0, token.start) + replacement + ast.source.slice(token.end);
  const next = compilePolicy(source, { knownTeams: ast.knownTeams ?? [], siteTeams: ast.siteTeams, readings: ast.readings });
  const clauses = next.clauses.map((c, i) => ({ ...c, enabled: ast.clauses[i]?.enabled ?? true }));
  return withClauses(next, clauses);
}

const meaningBut = (c, unit, field) => JSON.stringify(c && [c.kind, c.verdict, c.approver, c.approvers, c.approversMode, c.requires?.map((r) => [r.type, r.count]),
  { ...c.conditions, [unit]: c.conditions[unit] && { ...c.conditions[unit], [field]: null } }, c.exceptions.map((x) => x.conditions)]);

export function patchClauseThreshold(ast, clauseId, field, value, unit = 'amount') {
  const clause = findClause(ast, clauseId);
  if (field !== 'min' && field !== 'max') throw new TypeError(`Unknown field: ${field} (use "min" or "max")`);
  if (!THRESHOLD_UNITS.includes(unit)) throw new TypeError(`Unknown unit: ${unit}`);
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new TypeError('Threshold must be a non-negative number');
  const own = (c, side) => c.tokens.find((t) => t.type === unit && t.field === side && t.scope !== 'exception');
  let token = own(clause, field);
  // "above that" shares its boundary with the clause before it.
  if (!token && clause.inheritsAmountFrom && clause.conditions[unit] && clause.conditions[unit][field] !== null) {
    token = own(findClause(ast, clause.inheritsAmountFrom), field === 'min' ? 'max' : 'min');
  }
  if (!token) throw new TypeError(`Clause ${clauseId} has no "${field}" ${unit}`);
  // The first number of "between 5 and 10 days" carries no unit of its own; keep it that way.
  const bare = unit !== 'amount' && unit !== 'cap' && /^[\d.]+$/.test(token.rawText);
  const weeks = token.weeks && value % 7 === 0;
  let written = bare ? String(value) : formatThreshold(value, unit === 'cap' ? 'amount' : unit, { currency: token.currency ?? 'USD' });
  if (weeks) written = bare ? String(value / 7) : `${value / 7} ${value === 7 ? 'week' : 'weeks'}`;
  else if (bare && token.weeks) written = formatThreshold(value, unit);
  const next = editSource(ast, token, written);
  // A sentence read by the wider reader must read the same after the edit, apart from this one bound.
  if (clause.reading && meaningBut(next.clauses[clause.index], unit, field) !== meaningBut(clause, unit, field)) {
    throw new TypeError(`Changing this bound would change how clause ${clauseId} is read. Edit the sentence itself.`);
  }
  // A bare number takes its unit from its neighbour, so a change of unit must not move the other bound.
  const other = field === 'min' ? 'max' : 'min';
  const after = next.clauses[clause.index]?.conditions[unit];
  if (after?.[other] !== clause.conditions[unit]?.[other]) throw new TypeError(`Write the unit on both bounds of clause ${clauseId} before changing this one`);
  return next;
}

export function patchClauseTeam(ast, clauseId, oldTeam, newTeam) {
  const clause = findClause(ast, clauseId);
  const token = clause.tokens.find((t) => t.type === 'team' && t.value.toLowerCase() === String(oldTeam).toLowerCase());
  if (!token) throw new TypeError(`Clause ${clauseId} does not name the team ${oldTeam}`);
  const names = teamMatcher(ast.knownTeams ?? []).names;
  const name = typeof newTeam === 'string' ? names.get(newTeam.trim().toLowerCase()) : undefined;
  if (!name) throw new TypeError(`Unknown team: ${newTeam}`);
  return editSource(ast, token, name);
}

export function patchClauseVerdict(ast, clauseId, verdict) {
  const clause = findClause(ast, clauseId);
  if (!VERDICTS.includes(verdict)) throw new TypeError(`Unknown verdict: ${verdict}`);
  if (clause.reading) throw new TypeError(`The decision in clause ${clauseId} is part of its own wording. Edit the sentence itself.`);
  const token = clause.tokens.find((t) => t.type === 'verdict');
  if (!token) throw new TypeError(`Clause ${clauseId} has no verdict to change`);
  const plural = /^(?:are|need|require|go|do)\s/i.test(token.rawText);
  const phrase = {
    AUTO_APPROVED: plural ? 'need no approval' : 'needs no approval',
    NEEDS_FINANCE: plural ? 'need Finance approval' : 'needs Finance approval',
    NEEDS_VP: plural ? 'need VP approval' : 'needs VP approval',
    REFUSED: plural ? 'are refused' : 'is refused',
  }[verdict];
  const capital = /^\p{Lu}/u.test(token.rawText) && !(token.approver && token.rawText.toLowerCase().startsWith(token.approver.toLowerCase())) && !new RegExp(`^(?:VP|Finance|Ops|Operations|${APPROVERS.join('|')})`).test(token.rawText);
  return editSource(ast, token, capital ? phrase[0].toUpperCase() + phrase.slice(1) : phrase);
}

export function toggleClause(ast, clauseId, enabled) {
  const clause = findClause(ast, clauseId);
  if (enabled !== undefined && typeof enabled !== 'boolean') throw new TypeError('enabled must be a boolean');
  const value = enabled ?? !clause.enabled;
  return withClauses(ast, ast.clauses.map((c) => (c === clause ? { ...c, enabled: value } : c)));
}

export function renderPolicyText(ast) {
  let out = ast.source;
  for (const c of [...ast.clauses].reverse()) {
    if (c.enabled) continue;
    let { start, end } = c.span;
    const lineStart = out.lastIndexOf('\n', start - 1) + 1;
    const newline = out.indexOf('\n', end);
    const lineEnd = newline === -1 ? out.length : newline + 1;
    const lead = start === 0 ? '' : out.slice(lineStart, start);
    if (/^\s*(?:[-*•‣◦–—]|\d{1,3}[.)]|\(?[a-zA-Z]\))?\s*$/u.test(lead) && /^[\s.;]*$/.test(out.slice(end, lineEnd))) {
      [start, end] = [lineStart, lineEnd];
    } else {
      while (out[end] === ' ') end++;
    }
    out = out.slice(0, start) + out.slice(end);
  }
  // A later clause can lean on a disabled one ("above that ..."). Never publish text that reads differently.
  const meaning = (clauses) => JSON.stringify(clauses.map((c) => [c.kind, c.verdict, c.absolute, c.conditions, c.exceptions.map((x) => x.conditions), c.approver, c.approvers, c.approversMode, c.requires?.map((r) => [r.type, r.count, r.optional]), ...(c.setting ? [c.setting] : [])]));
  const enabled = ast.clauses.filter((c) => c.enabled);
  if (enabled.length !== ast.clauses.length
    && meaning(compilePolicy(out, { knownTeams: ast.knownTeams ?? [], readings: ast.readings }).clauses) !== meaning(enabled)) {
    throw new TypeError('The enabled rules cannot be written out on their own, because one of them depends on a disabled part of the same sentence. Put each rule in its own sentence, or disable both.');
  }
  return out;
}

export function createHistory(ast) {
  const past = [ast];
  let at = 0;
  return {
    get current() { return past[at]; },
    get canUndo() { return at > 0; },
    get canRedo() { return at < past.length - 1; },
    push(next) {
      past.splice(at + 1, past.length, next);
      at += 1;
      return next;
    },
    undo() {
      if (at > 0) at -= 1;
      return past[at];
    },
    redo() {
      if (at < past.length - 1) at += 1;
      return past[at];
    },
  };
}
