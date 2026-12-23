// Reads ordinary policy sentences that the strict parser does not. Pure and browser-safe.
// Principle: a sentence is read only when every word of it lands in a structured field, a kept phrase or a
// short harmless list. Anything else, and anything that could change the meaning, is refused with a reason.

export const NOT_A_RULE_MESSAGE = 'No limit, approval or duty was recognised in this sentence';

export class Refusal {
  constructor(reason, code = 'NOT_UNDERSTOOD') { Object.assign(this, { reason, code }); }
}
const refuse = (reason, code) => { throw new Refusal(reason, code); };
const notARule = () => refuse(NOT_A_RULE_MESSAGE, 'NOT_A_RULE');

// ---------- amounts ----------

const NUMBER = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:\s?(?:million|billion|thousand)(?![\p{L}])|[KkMm](?![\p{L}\p{N}]))?`;
const MONEY_RE = new RegExp(String.raw`(?:(?:[$€£]|(?<![\p{L}])(?:USD|EUR|GBP)(?![\p{L}]))\s?${NUMBER}|(?<![\p{L}\p{N}.,])${NUMBER}\s?(?:€|(?:USD|EUR|GBP|euros?|pounds?(?:\s+sterling)?|dollars?)(?![\p{L}])))(?![\d]|[.,]\d)`, 'giu');

const OPERATORS = [
  ['max', true, 'do not exceed|does not exceed|not over|not above|not in excess of|no higher than|not higher than|up to and including|up to a maximum of|up to|to a maximum of|a maximum of|maximum of|not to exceed|not exceeding|no more than|not more than|no greater than|not greater than|less than or equal to|equal to or less than|at or below|under or equal to|<=|≤'],
  ['min', true, 'not under|not below|not lower than|no lower than|greater than or equal to|equal to or greater than|equal to or more than|more than or equal to|equal to or above|equals? or exceeds?|equal to or exceeding|at least|a minimum of|minimum of|no less than|not less than|at or above|>=|≥'],
  ['max', false, 'less than|lower than|under|below|<'],
  ['min', false, 'greater than|more than|higher than|in excess of|exceeding|exceeds|exceed|over|above|>'],
];
const OP_ALT = OPERATORS.map(([, , words]) => words).join('|').replaceAll(' ', String.raw`\s+`);
// The operator that ends where the money starts. "a value of", "valued at" and "for" may lead up to it.
const LEAD_RE = new RegExp(String.raw`(?:(?<![\p{L}])(?:(?:with|having|of|for)\s+(?:(?:a|an|the)\s+)?(?:(?:total|contract|estimated)\s+)?(?:value|cost|amount|price)\s+(?:of\s+)?|(?:valued|priced|costing|totall?ing|worth)\s+(?:at\s+)?|(?:of|for|at|is|are)\s+))?(?:(?<![\p{L}])(?<op>${OP_ALT})(?![\p{L}])\s*(?:of\s+|(?:the|a|an)\s+(?:(?:(?!budget|not|no)\p{L}+\s+){0,6}?(?:value|threshold|amount|limit|sum)s?(?:\s+of|,?\s+currently)?\s+)?)?)?$`, 'iu');
const SUFFIX_RE = /^\s*(?:\((?:ex(?:cl(?:uding|usive of|\.)?)?|inc(?:l(?:uding|usive of|\.)?)?)\.?\s*(?:VAT|GST|tax)\)\s*)?(?:(?<min>\+|or\s+(?:more|over|above|greater|higher)|and\s+(?:above|over|greater|more|higher|up(?!\s+to(?![\p{L}]))))|(?<max>or\s+(?:less|under|below|lower)|and\s+(?:under|below)))(?![\p{L}])/iu;
const VAT_RE = /^\s*(?:\(\s*)?(?<vat>(?:ex(?:cl(?:uding|usive of)?)?|inc(?:l(?:uding|usive of)?)?)\.?\s+(?:VAT|GST|tax))(?![\p{L}])(?:\s*\))?/iu;
const PER_RE = /^\s*(?:per\s+(?:single\s+)?(?:(?<basis>purchase|request|order|transaction|item)|(?<person>person|head|attendee))(?![\p{L}]))/iu;

const opOf = (word) => {
  const found = OPERATORS.find(([, , words]) => new RegExp(`^(?:${words.replaceAll(' ', String.raw`\s+`)})$`, 'iu').test(word));
  return { field: found[0], inclusive: found[1] };
};

function moneyValue(text) {
  const s = text.replace(/euros?|eur|gbp|usd|dollars?|pounds?|sterling|[$€£,\s]/gi, '').toLowerCase();
  const scale = /million|m$/.test(s) ? 1e6 : /billion/.test(s) ? 1e9 : /thousand|k$/.test(s) ? 1e3 : 1;
  return Math.round(parseFloat(s) * scale * 100) / 100;
}
const currencyOf = (text) => (/€|eur/i.test(text) ? 'EUR' : /£|gbp|pound/i.test(text) ? 'GBP' : 'USD');

/* Every money phrase with its operator, joined into ranges. Returns [{ start, end, bounds, currency, per, op, notes }]. */
export function findAmounts(raw) {
  const found = [];
  for (const m of raw.matchAll(MONEY_RE)) {
    let start = m.index;
    const stop = m.index + m[0].length;
    const lead = LEAD_RE.exec(raw.slice(Math.max(0, start - 120), start));
    const op = lead?.groups.op ?? null;
    if (lead) start -= lead[0].length;
    let end = stop;
    const notes = [];
    let suffix = null;
    const tail = () => raw.slice(end);
    const vat = () => {
      const v = VAT_RE.exec(tail());
      if (!v) return;
      notes.push(v.groups.vat);
      end += v[0].length;
    };
    vat();
    const s = SUFFIX_RE.exec(tail());
    if (s) { suffix = s.groups.min ? 'min' : 'max'; end += s[0].length; vat(); }
    const per = PER_RE.exec(tail());
    if (per) end += per[0].length;
    found.push({
      start, end, numberStart: m.index, numberEnd: stop, value: moneyValue(m[0]), currency: currencyOf(m[0]),
      op: op?.toLowerCase().replace(/\s+/g, ' ') ?? null, suffix, person: Boolean(per?.groups.person), notes,
      leadWord: lead?.[0].trim().toLowerCase() ?? '',
    });
  }
  const groups = [];
  for (let i = 0; i < found.length; i++) {
    const a = found[i];
    const b = found[i + 1];
    const between = b ? raw.slice(a.end, b.start).trim() : null;
    const side = (x) => (x.suffix ?? (x.op ? opOf(x.op).field : null));
    const lead = raw.slice(Math.max(0, a.start - 12), a.start);
    const opener = /(?<![\p{L}])(?:between|from)\s*$/iu.exec(lead);
    let range = null;
    if (b && /^(?:and|to|-|–|—|,?\s*(?:and|but))$/iu.test(between)) {
      const inc = (x) => (x.op ? opOf(x.op).inclusive : true);
      if (!a.op && !a.suffix && !b.op && !b.suffix && !b.leadWord && (opener ? /^(?:and|to|-|–|—)$/iu.test(between) : /^(?:to|-|–|—)$/.test(between))) {
        range = { min: a.value, max: b.value, minInclusive: true, maxInclusive: true };
      } else if (side(b) === 'max' && (side(a) === 'min' || (!a.op && !a.suffix && /but/i.test(between)))) {
        range = { min: a.value, max: b.value, minInclusive: inc(a), maxInclusive: inc(b) };
      } else if (side(a) === 'max' && side(b) === 'min') {
        range = { min: b.value, max: a.value, minInclusive: inc(b), maxInclusive: inc(a) };
      } else if (/^(?:and|,?\s*but)$/iu.test(between) || /^(?:to|-|–|—)$/.test(between)) {
        refuse('Two amounts in this sentence cannot be read as one range.');
      }
    }
    if (range) {
      if (a.currency !== b.currency || a.person !== b.person) refuse('A range in two currencies or bases cannot be read.');
      if (range.min > range.max) refuse('This range is inverted or empty.');
      groups.push({
        start: opener ? a.start - opener[0].length : a.start, end: b.end, ...range, currency: a.currency, per: a.person ? 'person' : null,
        notes: [...a.notes, ...b.notes], op: null, parts: [{ ...a, field: 'min' }, { ...b, field: 'max' }],
      });
      i++;
      continue;
    }
    if (a.op && a.suffix) refuse('An amount here has two conflicting limits.');
    if (!a.op && !a.suffix) refuse('An amount is named without saying whether it is a limit from above or below.');
    const field = a.suffix ?? opOf(a.op).field;
    const inclusive = a.suffix ? true : opOf(a.op).inclusive;
    groups.push({
      start: a.start, end: a.end, min: null, max: null, minInclusive: true, maxInclusive: true, [field]: a.value, [`${field}Inclusive`]: inclusive,
      currency: a.currency, per: a.person ? 'person' : null, notes: a.notes, op: a.op, parts: [{ ...a, field }],
    });
  }
  return groups;
}

// ---------- approvers ----------

const ROLE_NOUNS = 'officer|director|manager|lead|head|admin|administrator|partner|controller|counsel|owner|chair|chairman|chairperson|president|supervisor|principal|treasurer|architect|accountant|buyer|board|committee|council|cabinet|trustee|trustees|member|members|dean|provost|chancellor|bursar|registrar|secretary|holder|official|signatory|signatories|department|office|coordinator|superintendent|mayor|governors|directors|managers|heads|presidents';
const ROLE_NOUN_RE = new RegExp(`^(?:${ROLE_NOUNS})$`, 'iu');
const BARE_ROLE_RE = /^(?:finance|legal|procurement|purchasing|security|hr|dpo|it|cfo|ceo|coo|cto|cio|ciso|cmo|cpo|cro|chro|vp)$/iu;
// Lower-case words that may stand before a role noun. Capitalised words may too.
const ORG_WORDS = new Set(`department departmental line budget general city county area unit division section finance financial procurement purchasing chief deputy assistant associate senior executive managing vice lead head elected appointed county's city's jurisdiction's university's company's your the their a an all
information security advisory committee contracts contract programme program project services supervising applicable relevant authorised authorized designated cost centre center faculty school`.split(/\s+/));
const NOT_A_ROLE = new Set(`prior written full additional special explicit formal further extra manual verbal email final initial some any each every no not new approved unverified existing vendor vendors supplier suppliers software saas hardware travel event events contractor contractors training gift card cards discount discounts offsite offsites leave access subscription subscriptions licence license purchase purchases request requests order orders spend cost and or need needs require requires is are be must shall of from by for to two three four five one`.split(/\s+/));
const HIGH_RE = /(?<![\p{L}])(?:cfo|ceo|coo|cto|cio|ciso|cmo|cpo|cro|chro|vp|president|chancellor|provost|director|directors|board|trustees|trustee|council|cabinet|head|heads|chief|mayor|governors)(?![\p{L}])/iu;
export const tierOf = (name) => (HIGH_RE.test(name) && !/(?<![\p{L}])(?:lead trustee|member)(?![\p{L}])/iu.test(name) ? 'NEEDS_VP' : 'NEEDS_FINANCE');

const WORD_AT = /\s*([\p{L}][\p{L}\p{N}’'/&-]*)/uy;
function wordAt(text, pos) {
  WORD_AT.lastIndex = pos;
  const m = WORD_AT.exec(text);
  return m ? { word: m[1], start: WORD_AT.lastIndex - m[1].length, end: WORD_AT.lastIndex } : null;
}
const bare = (w) => w.replace(/['’]s$/u, '').replaceAll('’', "'");
const isCap = (w) => /^\p{Lu}/u.test(w);

/* One role starting at `pos`: { name, start, end } or null. */
function roleAt(text, pos) {
  let at = pos;
  let next = wordAt(text, at);
  if (next && /^(?:the|a|an|their|your|each|his|her)$/i.test(next.word)) { at = next.end; next = wordAt(text, at); }
  if (!next) return null;
  const words = [];
  let roleEnd = null;
  let nouns = 0;
  const first = next.start;
  // "quorum of all Trustees"
  if (/^quorum$/i.test(next.word)) {
    const of = wordAt(text, next.end);
    if (of?.word.toLowerCase() !== 'of') return null;
    let inner = wordAt(text, of.end);
    if (inner && /^(?:all|the)$/i.test(inner.word)) inner = wordAt(text, inner.end);
    if (!inner || !/^(?:trustees|directors|members|governors)$/i.test(inner.word)) return null;
    return { name: text.slice(first, inner.end), start: first, end: inner.end };
  }
  for (let i = 0; i < 8 && next; i++) {
    const plain = bare(next.word);
    const lower = plain.toLowerCase();
    const isRole = ROLE_NOUN_RE.test(plain) || BARE_ROLE_RE.test(plain) || plain.split('/').every((p) => ROLE_NOUN_RE.test(p));
    if (NOT_A_ROLE.has(lower)) break;
    if (!isRole && !ORG_WORDS.has(lower) && !(isCap(plain) && plain.split('/').every(isCap))) break;
    words.push(next);
    if (isRole) { roleEnd = next.end; nouns++; }
    if (/['’]s$/u.test(next.word) && isRole) break;
    next = wordAt(text, next.end);
  }
  if (!nouns) return null;
  let end = roleEnd;
  // The name must finish on its role noun: "Finance Zorg" is not a role.
  if (words.at(-1).end !== roleEnd) return null;
  // "Head of Marketing", "Board of Trustees", "Office of Research and Innovation".
  const of = wordAt(text, end);
  if (of && /^of$/i.test(of.word)) {
    let w = wordAt(text, of.end);
    if (w && /^the$/i.test(w.word)) w = wordAt(text, w.end);
    let took = 0;
    while (w && took < 4 && (isCap(w.word) || /^(?:department|finance|marketing|engineering|trustees)$/i.test(w.word))) {
      end = w.end;
      took++;
      let after = wordAt(text, w.end);
      if (after && /^and$/i.test(after.word) && /^(?:office|board|committee)$/i.test(bare(words.at(-1).word))) {
        const more = wordAt(text, after.end);
        if (more && isCap(more.word) && !ROLE_NOUN_RE.test(more.word) && !BARE_ROLE_RE.test(more.word)) after = more;
      }
      w = after;
    }
    if (!took) return null;
  }
  // "(ISAC) member supporting your Department/Division"
  const acronym = /^\s*\([\p{Lu}]{2,8}\)/u.exec(text.slice(end));
  if (acronym) {
    end += acronym[0].length;
    const w = wordAt(text, end);
    if (w && ROLE_NOUN_RE.test(w.word)) end = w.end;
  }
  const serving = /^\s+supporting\s+your\s+[\p{Lu}][\p{L}]*(?:\/[\p{Lu}][\p{L}]*)?/u.exec(text.slice(end));
  if (serving) end += serving[0].length;
  const stand = /^(?:\s+or\s+(?:(?:his|her|their|a|the)(?:\s*\/\s*(?:his|her))?\s+)?(?:designee|delegate|nominee))(?![\p{L}])/iu.exec(text.slice(end));
  if (stand) end += stand[0].length;
  let name = text.slice(first, end).replace(/['’]s$/u, '');
  if (words.length && words[0].word.toLowerCase() === 'the') name = name.slice(4);
  return { name, start: first, end };
}

/* "A, B and C" or "A or B" starting at pos: { names, mode, end } or null. A word after a role may be
   "approval" / "sign-off", so each member may carry its own. */
const SIGN_WORD = String.raw`(?:approval|sign[ -]?off|authori[sz]ation|review|agreement|consent)`;
const SIGN_AFTER = new RegExp(String.raw`^\s+${SIGN_WORD}(?![\p{L}])`, 'iu');
function rolesAt(text, pos, { withSign = false } = {}) {
  const first = roleAt(text, pos);
  if (!first) return null;
  const members = [first];
  let end = first.end;
  const joins = new Set();
  for (;;) {
    let at = end;
    const sign = withSign ? SIGN_AFTER.exec(text.slice(at)) : null;
    if (sign) at += sign[0].length;
    const join = /^\s*(,\s*(?:and\s+|or\s+)?|and\s+|or\s+|&\s*)/iu.exec(text.slice(at));
    if (!join) break;
    const role = roleAt(text, at + join[0].length);
    if (!role) {
      if (/or/i.test(join[1])) refuse('One side of this "or" is not a role, so who may approve is not clear.');
      break;
    }
    if (/or/i.test(join[1])) joins.add('or');
    else if (/and|&/i.test(join[1])) joins.add('and');
    members.push(role);
    end = role.end;
  }
  if (joins.size > 1) refuse('Approvers joined by both "and" and "or" cannot be read.');
  if (withSign) end += SIGN_AFTER.exec(text.slice(end))?.[0].length ?? 0;
  const names = members.map((r) => r.name);
  if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) refuse('The same approver is named twice.');
  return { names, mode: joins.has('or') ? 'any' : 'all', start: first.start, end };
}

// ---------- obligations ----------

const COUNT_WORDS = { a: 1, single: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
const COUNT = String.raw`(?:(?:a\s+)?(?:minimum\s+of\s+|at\s+least\s+)|at\s+least\s+)?(?<count>a\s+single|a|one|two|three|four|five|six|\d)(?:\s*\(\d\))?`;
const ADJECTIVES = String.raw`(?:(?:prior|written|formal|signed|official|express|explicit|advance|verbal|competitive|separate|itemi[sz]ed|additional|final|sealed|documented)\s*,?\s+)*`;
const ITEM_RES = [
  ['quotes', String.raw`${COUNT}\s+${ADJECTIVES}(?:price\s+)?(?:quotes?|quotations?)`],
  ['competitive_bid', String.raw`(?:(?:a|an|the)\s+)?${ADJECTIVES}(?:competitive\s+)?(?:(?:tender|tendering|bid|bidding|request\s+for\s+(?:proposals?|tenders?|quotations?))(?:\s+process)?|bids|RFP|RFT|ITT)`],
  ['purchase_order', String.raw`(?:(?:a|an|the)\s+)?${ADJECTIVES}purchase\s+(?:order|requisition)s?(?:\s+(?:number|contract))?`],
  ['contract', String.raw`(?:(?:a|an|the)\s+)?${ADJECTIVES}(?:written|signed|formal)\s+contracts?`],
  ['documentation', String.raw`(?:(?:a|an|the)\s+)?${ADJECTIVES}(?:(?:supporting\s+)?documentation|receipts?|invoices?|justification|statement|business\s+case|reasons|explanation)`],
  ['quotes', String.raw`${ADJECTIVES}(?:price\s+)?(?:quotes|quotations)`],
  ['other', String.raw`(?:(?:a|an|the)\s+)?(?:performance|labour\s+material)\s+bond`],
].map(([type, source]) => [type, new RegExp(String.raw`\s*(?:${source})(?![\p{L}])`, 'iuy')]);
const APPROVAL_WORD = new RegExp(String.raw`\s*(?:(?:a|an|the)\s+)?(?<adj>(?:(?:prior|written|formal|signed|express|explicit|advance|verbal|final|specific)\s+)*)(?:approval|sign[ -]?off|authori[sz]ation|pre-?approval|agreement|consent)(?![\p{L}])`, 'iuy');

/* One required thing at pos: { type, count, approvers, mode, start, end } or null. */
function itemAt(text, pos) {
  const skip = /\s*/y;
  skip.lastIndex = pos;
  skip.exec(text);
  const start = skip.lastIndex;
  const approval = (names, mode, end) => {
    const from = /^\s+(?:from|by|of)\s+/iu.exec(text.slice(end));
    if (!names && from) {
      const who = rolesAt(text, end + from[0].length);
      if (!who) refuse('The approver named after "approval" is not a role this reader knows.');
      return { type: 'approval', approvers: who.names, mode: who.mode, start, end: who.end };
    }
    return { type: 'approval', approvers: names, mode, start, end };
  };
  APPROVAL_WORD.lastIndex = pos;
  if (APPROVAL_WORD.exec(text)) return approval(null, 'all', APPROVAL_WORD.lastIndex);
  for (const [type, re] of ITEM_RES) {
    re.lastIndex = pos;
    const m = re.exec(text);
    if (m) {
      const word = m.groups?.count?.toLowerCase().replace(/\s+/g, ' ');
      const count = word ? COUNT_WORDS[word.replace('a single', 'single')] ?? Number(word) : undefined;
      return { type, ...(count && { count }), start, end: re.lastIndex };
    }
  }
  // "Finance Director approval", "Purchasing’s approval", "prior Council approval".
  const adjectives = /\s*(?:(?:prior|written|formal|express|explicit|advance|final)\s+)*/iuy;
  adjectives.lastIndex = pos;
  adjectives.exec(text);
  const who = rolesAt(text, adjectives.lastIndex, { withSign: true });
  if (!who) return null;
  APPROVAL_WORD.lastIndex = who.end;
  const sign = SIGN_AFTER.test(text.slice(who.end - 0)) ? SIGN_AFTER.exec(text.slice(who.end)) : null;
  const own = new RegExp(`${SIGN_WORD}$`, 'iu').test(text.slice(who.start, who.end));
  if (!sign && !own) return null;
  return approval(who.names, who.mode, who.end + (sign?.[0].length ?? 0));
}

/* Things joined by "and": { items, end } or null. */
function itemsAt(text, pos) {
  const items = [];
  let at = pos;
  for (;;) {
    const item = itemAt(text, at);
    if (!item) break;
    items.push(item);
    at = item.end;
    const join = /^\s*(?:and|&|as well as)\s+/iu.exec(text.slice(at));
    if (!join || !itemAt(text, at + join[0].length)) break;
    at += join[0].length;
  }
  return items.length ? { items, end: at } : null;
}

// ---------- phrases ----------

const GENERIC = new Set(`purchase purchases request requests order orders expenditure expenditures expense expenses spend spending transaction transactions procurement procurements acquisition acquisitions item items goods services service works supplies value total amount work anything everything cost costs`.split(/\s+/));
const HARMLESS = new Set(`a an the all any every each and or of for to with in on by at from is are be been will shall must should may can that which also then still being as
consequently however therefore furthermore please`.split(/\s+/));
const ANAPHORA_RE = /(?<![\p{L}])(?:this|these|those|such|it|they|them|he|she|him|above|same|said|aforementioned|herein|hereunder|foregoing|following|previous|preceding|aforesaid|otherwise|(?:that|which)\s+(?:amount|limit|value|threshold|figure|level|category|one))(?![\p{L}])/iu;
const NEGATION_RE = /(?<![\p{L}])(?:not|no|never|none|without|neither|nor|cannot|non|nothing)(?![\p{L}])|n['’]t(?![\p{L}])/iu;
const EXCEPT_RE = /(?<![\p{L}])(?:unless|except|excluding|excepting|other\s+than|save\s+for|save\s+where|with\s+the\s+exception\s+of|apart\s+from|but\s+not)(?![\p{L}])/iu;
const MODAL_RE = /(?<![\p{L}])(?:must|shall|should|will|would|may|might|can|cannot)(?![\p{L}])/iu;
const VAGUE_RE = /(?<![\p{L}])(?:reasonabl[ey]|significant(?:ly)?|substantial(?:ly)?|large|small|major|minor|high[- ]value|low[- ]value|expensive|usually|generally|normally|typically|approximately|approx|around|about|roughly|some)(?![\p{L}])/iu;
const COVERED_RE = /(?<![\p{L}])not\s+(?:covered|listed|included)(?![\p{L}])/giu;
const words = (s) => s.match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu) ?? [];
const meaningful = (s) => words(s).some((w) => !HARMLESS.has(w.toLowerCase()) && !GENERIC.has(w.toLowerCase()));

// Kept words are tested by looking for them in a request, so words that turn a rule around, change when or
// how often it holds, or say what the amount measures can never be kept.
const TURNS_RE = /(?<![\p{L}])(?:besides|beyond|outside|instead|rather\s+than|exempt\w*|rarely|seldom|sometimes|often|occasionally|mostly|half|most|many|few|majority|percent(?:age)?|proposals?|proposed|rejected|withdrawn|former(?:ly)?|previous(?:ly)?|until|till|since|last|next|first|second|temporar(?:y|ily)|january|february|march|april|june|july|august|september|october|november|december|(?:19|20)\d\d)(?![\p{L}\d])/iu;
const MEASURE_RE = /(?<![\p{L}])(?:earn\w*|salar(?:y|ies)|wages?|revenues?|turnover|incomes?|profits?|losses|budgets?|balances?|savings?|refunds?|rebates?|credits?|increases?|decreases?|reductions?|differences?|variances?|shipping|postage|tax(?:es)?|deposits?|debts?|fines?|by)(?![\p{L}])/iu;
const SIZE_OF_RE = /(?<![\p{L}])(?:compan(?:y|ies)|firms?|suppliers?|vendors?|employees?|staff|people|organi[sz]ations?)\s+(?:worth|valued\s+at|with\s+a\s+value\s+of)(?![\p{L}])/iu;
function checkKept(scopes, hasAmount) {
  for (const text of scopes) {
    if (TURNS_RE.test(text)) refuse(`"${text}" changes when or how far this rule holds, which cannot be applied.`);
    if (/(?<![\p{L}])not(?![\p{L}])/iu.test(text) && /(?<![\p{L}])(?:vendors?|suppliers?|approved|verified)(?![\p{L}])/iu.test(text)) refuse(`"${text}" cannot be resolved.`);
    if (hasAmount && MEASURE_RE.test(text)) refuse(`The amount here may not be the price of a purchase, because of the words "${text}".`);
  }
}

/* Words that carry a scope must be plain: no pointer back, no number with a limit, no hidden negation. */
function checkScope(text) {
  const plain = text.replace(COVERED_RE, '').replace(/(?<![\p{L}])it\s+is\s+(?=(?:not\s+)?(?:possible|practicable|necessary|required|permissible))/giu, '');
  if (ANAPHORA_RE.test(plain)) refuse('A word such as "this", "such", "it" or "the above" points to something outside the sentence.');
  if (/[$€£¤]/u.test(text)) refuse('An amount here cannot be attached to a part of the sentence.');
  if (VAGUE_RE.test(text)) refuse('A vague word such as "large" or "approximately" has no precise meaning.');
  if (/(?:over|under|above|below|than|least|exceed\w*|within)\s+\d/iu.test(text)) refuse('A number that is not money limits this sentence in a way that cannot be applied.');
}

const emptyPart = () => ({ teams: [], vendorStatus: [], categories: [], scopeText: [], recurring: null, emergency: null });
const add = (list, value) => { if (!list.includes(value)) list.push(value); };

const GENERIC_PAIR_RE = /(?<![\p{L}])(?:single\s+(?:or|and)\s+cumulative|goods\s*(?:,\s*)?(?:(?:services|works)\s*,?\s*)?(?:or|and)\s+(?:services|works|supplies))(?![\p{L}])/giu;

/* Reads a noun phrase into conditions. Known words become structured; anything else is kept whole. */
function readPhrase(phrase, out, ctx) {
  if (phrase.includes('¤')) {
    let plain = phrase.replace(GENERIC_PAIR_RE, ' ');
    const any = ctx.categories.map(([, p]) => p.source).join('|');
    plain = plain.replace(new RegExp(String.raw`(?<![\p{L}])(?:${any})(?:\s*,\s*|\s+(?:and|or)\s+)(?=(?:${any})(?![\p{L}]))`, 'giu'), ' ');
    if (/(?<![\p{L}])(?:and|or|plus|as well as)(?![\p{L}])|&/iu.test(plain)) refuse('This sentence joins different conditions with "or" or "and", so which amount applies is not clear.');
  }
  let s = phrase.replace(/¤+/g, ' ¤ ').trim();
  for (const piece of s.split('¤')) {
    let rest = piece.replace(/\s+/g, ' ').replace(/^[\s,:–—-]+|[\s,:–—-]+$/gu, '');
    const trimEnd = () => { rest = rest.replace(/(?:^|[\s,]+)(?:and|but|of|for|with|at|on|in|is|are|that|which|where|being|a|an|the|purchase|request|total|value|cost)$/iu, '').trim(); };
    const trimStart = () => { rest = rest.replace(/^(?:(?:for|of|on|and|but|all|any|each|every|a|an|the)(?![\p{L}-])[\s,]*)+/iu, ''); };
    trimStart();
    const basis = /(?<![\p{L}])(?:single\s+or\s+cumulative|single\s+and\s+cumulative)(?![\p{L}])/iu.exec(rest);
    if (basis) {
      ctx.notes.push(`applies to ${basis[0]} value`);
      rest = `${rest.slice(0, basis.index)}${rest.slice(basis.index + basis[0].length)}`.replace(/\s+/g, ' ').trim();
    }
    rest = rest.replace(/^(?:individual|single)\s+(?=(?:purchases?|transactions?|orders?|requests?|items?)(?![\p{L}]))/iu, '');
    for (let i = 0; i < 4; i++) { trimStart(); trimEnd(); }
    if (!rest || !meaningful(rest)) {
      // "purchases from the above" keeps nothing, but a pointer must not be lost.
      if (ANAPHORA_RE.test(rest)) checkScope(rest);
      continue;
    }
    if (NEGATION_RE.test(rest.replace(COVERED_RE, ''))) refuse('A "not" or "no" limits this sentence in a way that cannot be resolved.');
    if (EXCEPT_RE.test(rest)) refuse('An "unless" or "except" cannot be attached to a part of the sentence.');
    if (MODAL_RE.test(rest)) refuse('This sentence has more than one "must" or "may" part that cannot be separated.');
    checkScope(rest);
    if (/(?<![\p{L}])e\.g\.|(?<![\p{L}])(?:for example|such as)(?![\p{L}])/iu.test(rest)) refuse('An example in the middle of the rule cannot be applied.');
    if (/(?<![\p{L}])from\s+\p{Lu}[\p{L}]*$/u.test(rest)) refuse(`"${rest}" does not say which purchases are meant.`);
    structured(rest, out, ctx);
  }
}

function structured(phrase, out, ctx) {
  let rest = phrase;
  const found = emptyPart();
  const take = (re, fn) => {
    rest = rest.replace(re, (...m) => { fn(...m); return ' '; });
  };
  take(/(?<![\p{L}])(?:(?:from|with)\s+)?(new|unverified|approved|existing)\s+(?:vendors?|suppliers?)(?![\p{L}])/giu, (m, w) => add(found.vendorStatus, w.toLowerCase() === 'existing' ? 'approved' : w.toLowerCase()));
  take(/(?<![\p{L}-])recurring(?![\p{L}])/giu, () => { found.recurring = true; });
  take(/(?<![\p{L}-])emergency(?![\p{L}])/giu, () => { found.emergency = true; });
  for (const [value, pattern] of ctx.categories) {
    take(new RegExp(String.raw`(?<![\p{L}\p{N}-])(?:${pattern.source})(?![\p{L}\p{N}-])`, 'giu'), (m) => {
      add(found.categories, value);
      if (/^subscription/i.test(m)) found.recurring = true;
    });
  }
  for (const [lower, name] of ctx.teams) {
    const source = lower.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&').replaceAll(' ', String.raw`\s+`);
    take(new RegExp(String.raw`(?<![\p{L}\p{N}_-])(?:${source})(?:\s+(?:team|department)s?)?(?![\p{L}\p{N}_-])`, 'giu'), (m) => {
      if (name === 'IT' && !m.startsWith('IT')) refuse('"it" points to something outside the sentence.');
      add(found.teams, name);
    });
  }
  const made = found.teams.length ? /^(?:made|placed|raised|submitted)$/i : /^$/;
  const leftovers = words(rest).filter((w) => !HARMLESS.has(w.toLowerCase()) && !GENERIC.has(w.toLowerCase()) && !made.test(w));
  if (leftovers.length) {
    add(out.scopeText, phrase);
    return;
  }
  for (const k of ['teams', 'vendorStatus', 'categories']) for (const v of found[k]) add(out[k], v);
  out.recurring ??= found.recurring;
  out.emergency ??= found.emergency;
}

// ---------- sentence ----------

const DEADLINE_RE = /^(?:within|no later than|not later than)\s+(?:(\d{1,4})|(one|two|three|five|ten|thirty))(?:\s*\(\d+\))?\s+((?:business|working)\s+days?|days?|weeks?|hours?)(?![\p{L}])(?:\s+(?:of|from|after|following)\s+(?:(?:the|a|an)\s+)?(?:receipt|purchase|delivery|request|submission|invoice|order|award|travel|trip|event|transaction)(?![\p{L}]))?/iu;
const SMALL = { one: 1, two: 2, three: 3, five: 5, ten: 10, thirty: 30 };
// Trailing phrases that explain or say how; they never limit which purchases are meant.
const NOTE_RE = /^(?:in order to|so as to|to ensure|to avoid|to qualify|to substantiate|to support|to demonstrate|because|in accordance with|in line with|in compliance with|as described|as per|as set out|as outlined|as defined|as detailed|as required by|as the|in advance(?![\p{L}])|by completing|by the requesting|by potential|by the (?:cardholder|requester|employee|traveller|traveler|department|supervisor)(?![\p{L}])|from a competent|from (?:three|two|at least)(?![\p{L}])|from the (?:contractor|traveller|traveler|supplier|vendor|employee)(?![\p{L}])|within section|in section|in appendix|in concur|detailing|setting out|explaining|stating|whether|if possible|where possible|if at all possible|considering|taking into account|using the|via the|through the|prior to|before|upon|at the next|as soon as|regardless of|irrespective of|at the point of|and listed|in the meeting|inclusive of|exclusive of|each worth)(?![\p{L}])/iu;
const SCOPE_TAIL_RE = /^(?:when|where|if|whenever|in the event)(?![\p{L}])/iu;
const EXCEPT_TAIL_RE = /^(?:except(?:\s+(?:for|in|when|where))?|unless|excluding|other than|with the exception of|apart from)(?![\p{L}])/iu;
const OBJECT_RE = /^(?:for|on|at|of|in respect of|in relation to|to cover|covering)(?![\p{L}])/iu;

/* Where the next trailing phrase starts, at or after `from`, outside brackets. */
const BREAK_RE = /(?:,\s*)?(?<![\p{L}])(?:within(?!\s+(?:the\s+)?(?:approved|current))|no later than|unless|except|excluding|other than|with the exception of|apart from|in order to|to ensure|to avoid|to qualify|to substantiate|because|in accordance with|in line with|as described|as per|as set out|as outlined|as these|when|where|if|whether|regardless|irrespective|prior to|before|upon|in advance|by completing|by the requesting|by potential|inclusive of|exclusive of|each worth|detailing|considering|from a competent|from three|from the contractor|from the traveller|from the traveler|whichever|but should|but may|but must|and listed|and for|and this will|for(?!\s+(?:proposals?|tenders?|quotations?|vote)))(?![\p{L}])/giu;
function nextBreak(text, from) {
  let depth = 0;
  const marks = new Set();
  for (const m of text.matchAll(BREAK_RE)) marks.add(m.index);
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')') depth--;
    else if (i > from && !depth && marks.has(i)) return i;
  }
  return text.length;
}

function readTail(text, pos, ctx) {
  let at = pos;
  for (let guard = 0; guard < 40; guard++) {
    at += /^[\s,–—-]*/u.exec(text.slice(at))[0].length;
    if (at >= text.length) return;
    let rest = text.slice(at);
    const paren = /^\(([^()]*)\)/u.exec(rest);
    if (paren) {
      const inner = paren[1];
      if (/[$€£¤]/u.test(inner) || NEGATION_RE.test(inner) || EXCEPT_RE.test(inner) || MODAL_RE.test(inner)) refuse('The words in brackets change the rule in a way that cannot be resolved.');
      ctx.notes.push(inner);
      at += paren[0].length;
      continue;
    }
    const deadline = DEADLINE_RE.exec(rest);
    if (deadline) {
      if (ctx.deadline) refuse('Two deadlines cannot be told apart.');
      let value = deadline[1] ? Number(deadline[1]) : SMALL[deadline[2].toLowerCase()];
      let unit = /business|working/i.test(deadline[3]) ? 'business_days' : /hour/i.test(deadline[3]) ? 'hours' : 'days';
      if (/week/i.test(deadline[3])) value *= 7;
      ctx.deadline = { value, unit, text: deadline[0] };
      at += deadline[0].length;
      continue;
    }
    const qualify = /^to qualify for reimbursement(?![\p{L}])/iu.exec(rest);
    if (qualify) { ctx.notes.push(qualify[0]); at += qualify[0].length; continue; }
    const tendered = /^as\s+these\s+(?:must|will|have to)\s+be\s+(?:advertised|tendered)(?![\p{L}])[^$€£¤]*$/iu.exec(rest);
    if (tendered && !NEGATION_RE.test(rest) && !EXCEPT_RE.test(rest)) {
      ctx.actions.push({ type: 'competitive_bid', text: rest });
      return;
    }
    const except = EXCEPT_TAIL_RE.exec(rest);
    if (except) {
      readException(text.slice(at + except[0].length), text.slice(at), at, ctx);
      return;
    }
    const stop = nextBreak(text, at + 1);
    const chunk = text.slice(at, stop).replace(/[\s,]+$/u, '');
    if (SCOPE_TAIL_RE.test(rest)) {
      // "when using X or Y" and "if ..." limit when the sentence applies.
      let end = stop;
      while (end < text.length && !/^,?\s*(?:within|no later|unless|except|excluding|because|in order|to ensure|to avoid|in accordance)(?![\p{L}])/iu.test(text.slice(end))) end = nextBreak(text, end + 2);
      const clause = text.slice(at, end).replace(/[\s,]+$/u, '');
      if (/^(?:if|where) (?:at all )?possible$/iu.test(clause)) ctx.notes.push(clause);
      else {
        if (EXCEPT_RE.test(clause)) refuse('An "unless" or "except" inside a condition cannot be resolved.');
        if (MODAL_RE.test(clause)) refuse('This sentence has more than one "must" or "may" part that cannot be separated.');
        checkScope(clause);
        add(ctx.scope.scopeText, clause);
      }
      at = end;
      continue;
    }
    if (NOTE_RE.test(rest)) {
      if (/[$€£¤]/u.test(chunk)) refuse('An amount here cannot be attached to a part of the sentence.');
      if (EXCEPT_RE.test(chunk) || MODAL_RE.test(chunk)) refuse('A trailing part changes the rule in a way that cannot be resolved.');
      if (NEGATION_RE.test(chunk)) refuse('A "not" or "no" in a trailing part cannot be resolved.');
      ctx.notes.push(chunk);
      at = stop;
      continue;
    }
    if (OBJECT_RE.test(rest)) {
      let end = stop;
      while (end < text.length && /^,?\s*for(?![\p{L}])/iu.test(text.slice(end))) end = nextBreak(text, end + 2);
      readPhrase(text.slice(at, end), ctx.scope, ctx);
      at = end;
      continue;
    }
    if (/^¤/u.test(rest)) { at += /^¤+/u.exec(rest)[0].length; continue; }
    refuse(`The words "${chunk.replace(/¤+/g, '(amount)')}" were not understood.`);
  }
}

function readException(body, whole, offset, ctx) {
  const text = body.replace(/^[\s,:]+/u, '').replace(/[\s,.]+$/u, '');
  if (!text) refuse('An "unless" or "except" has nothing after it.');
  if (/approv|authori[sz]|sign[ -]?off|permi|consent|agree/iu.test(text) || MODAL_RE.test(text) || NEGATION_RE.test(text) || EXCEPT_RE.test(text)) {
    refuse('The "unless" or "except" part changes who decides, which cannot be resolved.');
  }
  const amounts = ctx.amounts.filter((a) => a.start >= offset);
  if (amounts.length > 1) refuse('Two amounts in one exception cannot be told apart.');
  const masked = body.replace(/^[\s,:]+/u, '');
  if (/(?<![\p{L}])(?:and|or)(?![\p{L}])|,/iu.test(text) && amounts.length) refuse('The exception joins different conditions, which cannot be resolved.');
  const conditions = { amount: null, ...emptyPart() };
  if (amounts.length) conditions.amount = amountCondition(amounts[0]);
  const emergency = /^(?:in\s+)?(?:an\s+|cases?\s+of\s+)?emergenc(?:y|ies)$/iu.test(text);
  if (emergency) conditions.emergency = true;
  else readPhrase(masked.replace(/[\s.]+$/u, ''), conditions, ctx);
  amounts.forEach((a) => { a.used = 'exception'; });
  const structuredOnly = !conditions.scopeText.length;
  if (!structuredOnly && (conditions.categories.length || conditions.teams.length || conditions.vendorStatus.length)) refuse('The exception mixes conditions that cannot be told apart.');
  ctx.exceptions.push({ conditions, start: offset, end: offset + whole.replace(/[\s,.]+$/u, '').length });
}

export function amountCondition(a) {
  return {
    min: a.min, max: a.max, minInclusive: a.minInclusive, maxInclusive: a.maxInclusive,
    ...(a.currency !== 'USD' && { currency: a.currency }), ...(a.per && { per: a.per }),
  };
}

// The modal or verb that starts the predicate.
const ANCHOR_RE = /(?<![\p{L}-])(?:must|shall|should|will|may|can|cannot|needs?(?=\s+(?!for(?![\p{L}])))|requires?|(?:is|are)(?=\s+(?:(?:strictly|also)\s+)?(?:required|needed|subject|prohibited|not|responsible|authori[sz]ed|permitted|allowed|banned|forbidden)(?![\p{L}]))|has(?=\s+(?:the\s+)?(?:delegated|authority))|have(?=\s+(?:the\s+)?authority)|to(?=\s+(?:obtain|seek)(?![\p{L}])))(?![\p{L}])/giu;
const NEVER_A_RULE_RE = /^purpose of|^the purpose of|(?<![\p{L}])(?:is defined as|are defined as|means|refers to|can be found|please contact|if you have any|for (?:further|more) (?:information|assistance|guidance)|responsible for (?:his|her|their) (?:or (?:his|her) )?own|is designed to|are designed to|is governed by|for information purposes|let me know)(?![\p{L}])/iu;
const OBLIGATION_RE = /(?<![\p{L}])(?:must|shall|should|will|may|can|cannot|need|needs|require[ds]?|prohibited|permitted|allowed|forbidden|banned|approv\w*|authori\w*|delegat\w*|never|not|to obtain|obtain|fill|provide|submit|ensure|retain|purchased|limits?|maximum|responsible for (?!his|her|their))(?![\p{L}])/iu;
const CONDUCT_VERBS = /^(?:(?:be\s+(?:allowed|permitted)\s+to\s+)?(?:deliberately\s+)?(?:split|divide|delegate|share|link|set\s+up|use|nominate|allow|write|accept|enter\s+into|make\s+multiple|request\s+a\s+supplier|exceed)|be\s+(?:deliberately\s+)?(?:split|divided|delegated|shared|written\s+down|accepted|used|exceeded)|be\s+(?:allowed|permitted)\s+to\s+use)(?![\p{L}])/iu;
const ACTOR_RE = /^(?:(?:all|the|a|an|each|every)\s+)*(?:individuals?|employees?|staff|members? of staff|cardholders?|card holders?|departments?|requesting departments?|requesters?|travell?ers?|users?|you|university personnel)$/iu;

const lead = (text) => /^(?:if|where|when|whenever|in the event(?: that| of)?|for|in so far as|insofar as|consequently|however|in addition|also)(?![\p{L}])/iu.exec(text);

/* The leading condition: [leadEnd]. It ends at a comma, or before "the reasons ... shall". */
function splitLead(text, anchor) {
  if (!lead(text)) return 0;
  const before = text.slice(0, anchor);
  let depth = 0;
  let cut = 0;
  for (let i = 0; i < before.length; i++) {
    if (before[i] === '(') depth++;
    else if (before[i] === ')') depth--;
    else if (before[i] === ',' && !depth && !/\d/.test(before[i + 1] ?? '')) cut = i + 1;
  }
  if (cut) return cut;
  const det = /\s(?=(?:the|a|an)\s+(?:[\p{L}]+\s+){1,3}$)/iu.exec(before);
  if (det && /^(?:if|where|when)(?![\p{L}])/iu.test(text)) return det.index + 1;
  return refuse('Where the opening condition ends is not clear.');
}

const VALUE_IS_RE = /^(?:if|where|when|whenever)\s+(?:the\s+|a\s+|an\s+)?(?:(?:total|estimated|contract)\s+)*(?:(?:value|cost|price|amount)(?:\s+of\s+(?<of>[^¤,]{1,80}?))?|(?<subject>[^¤,]{1,80}?))\s*(?:(?:is|are|will be|would be|is expected to be|will cost|costs?)\s*)?¤+[\s,]*$/iu;

function readLead(text, ctx) {
  const clean = text.replace(/[\s,]+$/u, '');
  if (!clean) return;
  if (/^(?:consequently|however|in addition|also)$/iu.test(clean)) { ctx.notes.push(clean); return; }
  if (/(?<![\p{L}])(?:attempts?|tries|try)(?![\p{L}])/iu.test(clean)) notARule();
  if (EXCEPT_RE.test(clean)) refuse('An "unless" or "except" in the opening condition cannot be resolved.');
  if (/^(?:in so far as|insofar as)\s+(?:practicable|possible)$/iu.test(clean)) { ctx.notes.push(clean); return; }
  if (/^for(?![\p{L}])/iu.test(clean)) { readPhrase(clean, ctx.scope, ctx); return; }
  const value = VALUE_IS_RE.exec(clean);
  if (value) {
    const what = value.groups.of ?? value.groups.subject;
    if (what) {
      if (NEGATION_RE.test(what)) refuse('A "not" in the condition on the amount cannot be resolved.');
      readPhrase(what, ctx.scope, ctx);
    }
    ctx.consumed.push(clean.replace(what ?? '', ' '));
    return;
  }
  if (/¤/u.test(clean)) refuse('The amount in the opening condition cannot be attached.');
  checkScope(clean);
  add(ctx.scope.scopeText, clean);
}

const isOptional = (modal) => /should|want|wish/i.test(modal);
const MODAL_PHRASE_RE = /^(?<modal>(?:(?:must|shall|should|will|may|can|cannot|needs?(?=\s+(?:not|never|to)(?![\p{L}]))|to)(?![\p{L}])\s*)?(?:(?:not|never)(?![\p{L}])\s*)?(?:(?:only|also|always|still|first)(?![\p{L}])\s*)?(?:(?:want|wish)\s+to\s+)?)/iu;

/* Each frame reads one predicate and returns { end } after filling ctx.actions. */
function readPredicate(text, at, subject, ctx) {
  const rest = text.slice(at);
  const modalMatch = MODAL_PHRASE_RE.exec(rest);
  const modal = modalMatch.groups.modal.trim().toLowerCase();
  const neg = /(?<![\p{L}])(?:not|never|cannot)(?![\p{L}])/u.test(modal);
  const only = /(?<![\p{L}])only(?![\p{L}])/u.test(modal) || /(?<![\p{L}])only(?![\p{L}])/iu.test(subject);
  let p = at + modalMatch[0].length;
  const match = (re) => {
    const m = re.exec(text.slice(p));
    if (m) p += m[0].length;
    return m;
  };
  match(/^(?:also|always|first|then)\s+/iu);
  const optional = isOptional(modal);
  const act = (type, extra = {}) => ctx.actions.push({ type, ...(optional && { optional: true }), ...extra });
  const approve = (names, mode) => ctx.actions.push({ type: 'approval', approvers: names, mode });
  const items = (list) => {
    for (const { type, approvers, mode, count, start, end, from } of list) {
      if (type === 'approval' && approvers) approve(approvers, mode);
      else act(type, { ...(count && { count }), ...(type === 'other' && { text: (from ?? text).slice(start, end).trim() }) });
    }
  };
  // Subject as a list of required things: "Three written quotes shall be sought."
  const subjectItems = () => {
    const found = itemsAt(subject, 0);
    if (found) return { list: found.items, rest: subject.slice(found.end) };
    const named = /^(?<what>\p{L}[\p{L}-]*(?:\s+\p{Ll}[\p{Ll}-]*){1,3})\s+(?:approval|authori[sz]ation)(?<rest>\s+for\s+.+)?$/u.exec(subject);
    if (!named || /^(?:no|not)(?![\p{L}])/iu.test(subject)) return null;
    readPhrase(named.groups.what, ctx.scope, ctx);
    return { list: [{ type: 'approval' }], rest: named.groups.rest ?? '', read: /approval|authori[sz]ation/iu.exec(subject)[0] };
  };
  const subjectAsItems = () => {
    const found = subjectItems();
    if (!found) return false;
    items(found.list.map((item) => ({ ...item, from: subject })));
    ctx.consumed.push(found.read ?? subject.slice(0, subject.length - found.rest.length));
    const after = found.rest.trim();
    if (after) {
      const from = /(?<![\p{L}])from\s+/iu.exec(after);
      const who = from && rolesAt(after, from.index + from[0].length);
      const approval = found.list.length === 1 && found.list[0].type === 'approval' && !found.list[0].approvers;
      if (approval && who) {
        ctx.actions.pop();
        approve(who.names, who.mode);
        if (from.index) readTail(after.slice(0, from.index).trim(), 0, ctx);
        readTail(after, who.end, ctx);
      } else readTail(after, 0, ctx);
    }
    ctx.subjectUsed = true;
    return true;
  };

  if (/^(?:may|can)$/u.test(modal) && /^(?:require|need)/iu.test(text.slice(p))) refuse('"May require" does not say when it is required.');

  // "No purchase may be made without prior approval."
  if (/^no(?![\p{L}])/iu.test(subject) && match(/^(?:be\s+)?(?:made|placed|raised|incurred|purchased|ordered)(?![\p{L}])[\s,]*without\s+/iu)) {
    const found = itemsAt(text, p);
    if (!found || neg) refuse('This "no ... without" sentence was not understood.');
    items(found.items);
    ctx.subjectText = subject.replace(/^no\s+/iu, '');
    return found.end;
  }
  // "No approval is required for ..."
  if (/^no\s+(?:(?:prior|written|further|additional)\s+)?approval$/iu.test(subject)) {
    if (!neg && match(/^(?:is\s+|are\s+|be\s+)?(?:required|needed)(?![\p{L}])/iu)) {
      ctx.auto = true;
      ctx.subjectUsed = true;
      return p;
    }
  }
  if (/^no(?![\p{L}])/iu.test(subject)) refuse('A sentence starting with "No" was not resolved.');

  // Permission relaxations: "certain goods are not required to be competitively bid".
  if ((neg || /^(?:is|are)$/u.test(modal) || !modal) && match(/^(?:(?:is|are|be)\s+)?(?:not\s+)?(?:required|needed)(?![\p{L}])/iu)) {
    const negated = neg || /(?<![\p{L}])not\s+(?:required|needed)/iu.test(text.slice(at, p));
    if (negated) {
      if (/approv|authori[sz]|sign[ -]?off/iu.test(subject) || /^\s*(?:to\s+be\s+)?(?:approved|authori[sz]ed)/iu.test(text.slice(p))) refuse('A statement that approval is not required is not applied. Write which purchases need no approval, such as "Purchases under $100 need no approval".');
      const toBid = match(/^\s+to\s+be\s+competitively\s+(?:bid|tendered)/iu);
      if (!toBid && !/^(?:competition|competitive\s+\p{L}+|quotes?|quotations?|bids?|tenders?|(?:a\s+)?purchase\s+orders?)$/iu.test(subject)) refuse('What is not required here was not understood.');
      if (EXCEPT_RE.test(text) || ctx.amounts.length > 1) refuse('A "not required" with an exception cannot be resolved.');
      if (!toBid) ctx.subjectUsed = true;
      else ctx.subjectText = subject;
      act('permission', { text: toBid ? 'not required to be competitively bid' : `not required: ${subject}` });
      return p;
    }
    // "X is required"
    if (!subjectAsItems()) refuse('What is required here was not understood.');
    return p;
  }

  // Limits and bans.
  if (/^¤/u.test(text.slice(p)) && neg) {
    const amount = ctx.amounts.find((a) => a.start === p);
    if (amount && /^exceed/.test(amount.op ?? '') && /^(?:(?:all|any|each|individual|single)\s+)*(?:purchases?|transactions?|orders?|requests?|expenses?)$/iu.test(subject)) {
      ctx.refused = true;
      match(/^¤+/u);
      return p;
    }
    refuse('This limit on an amount was not understood.');
  }
  const banWords = match(/^(?:(?:is|are|be)\s+)?(?:(?:strictly\s+)?(?:prohibited|forbidden|banned)|not\s+(?:be\s+)?(?:permitted|allowed))(?![\p{L}])/iu)
    ?? (neg ? match(/^be\s+(?:permitted|allowed|purchased|bought|reimbursed|reimbursable)(?![\p{L}])/iu) : null);
  if (banWords) {
    if (/(?<![\p{L}])(?:unless|without|except)(?![\p{L}])/iu.test(ctx.original) && /(?<![\p{L}])(?:without|approv|authori[sz]|quot)/iu.test(ctx.original)) {
      refuse('A ban that an approval or a quote can lift is not applied. Write it as what is required.');
    }
    const conduct = () => {
      if (MODAL_RE.test(text.slice(p))) refuse('This sentence has more than one "must" or "may" part that cannot be separated.');
      act('conduct', { text: ctx.original });
      ctx.whole = true;
      return text.length;
    };
    // Doing something is conduct; buying something is a refusal.
    if (/^\s+(?:to|from)(?![\p{L}])/iu.test(text.slice(p)) || /^(?:(?:the|any)\s+)?(?:use\s+of|\p{L}+ing|delegation|practice)(?![\p{L}])/iu.test(subject)) {
      if (!subject) refuse('What is banned here was not understood.');
      return conduct();
    }
    const what = subject.replace(/^(?:(?:the|all)\s+)?(?:purchases?|reimbursement)\s+(?:of|for)\s+/iu, '');
    if (!what || /^(?:it|this|these|that)(?![\p{L}])/iu.test(what)) refuse('What is banned here was not understood.');
    ctx.refused = true;
    ctx.subjectText = what;
    return p;
  }
  if (neg && match(/^(?:purchase|buy)(?![\p{L}])/iu)) {
    if (!ACTOR_RE.test(subject)) refuse('Who may not buy this was not understood.');
    ctx.notes.push(`applies to ${subject}`);
    ctx.subjectUsed = true;
    ctx.refused = true;
    const end = nextBreak(text, p + 1);
    readPhrase(text.slice(p, end), ctx.scope, ctx);
    return end;
  }
  // "May only be signed by the Dean" asks for the Dean's approval. It is left for the reader of whole duties.
  if (only && /^be\s+(?:approved|authori[sz]ed|signed)(?![\p{L}])/iu.test(text.slice(p))) refuse('Who approves here was not understood.');
  if (neg || (only && /^may|^can/u.test(modal) && !/^(?:approve|authori[sz]e)/iu.test(text.slice(p)))) {
    const usedFor = /^be\s+used\s+for(?![\p{L}])/iu.test(text.slice(p));
    if (neg && !CONDUCT_VERBS.test(text.slice(p)) && !usedFor) refuse('A "not" in this sentence cannot be resolved.');
    if (MODAL_RE.test(text.slice(p))) refuse('This sentence has more than one "must" or "may" part that cannot be separated.');
    if (ANAPHORA_RE.test(ctx.original) || /(?<![\p{L}])(?:this|these|those|such)(?![\p{L}])/iu.test(ctx.original)) refuse('A word such as "this" or "such" points to something outside the sentence.');
    act('conduct', { text: ctx.original });
    ctx.whole = true;
    return text.length;
  }

  // "will be denied at the point of sale"
  if (match(/^be\s+(?:denied|declined|refused|rejected)(?![\p{L}])/iu)) {
    if (!ctx.amounts.length || !/^(?:(?:all|any)\s+)?(?:purchases?|transactions?|orders?|requests?)\s*¤*$/iu.test(subject)) refuse('What is refused here was not understood.');
    ctx.refused = true;
    return p;
  }

  // Delegated authority: "has delegated award authority up to $50,000 to each Department Head".
  const delegated = match(/^(?:has|have)\s+delegated\s+(?<what>(?:[\p{L}]+\s+){0,2}?)authority\s+/iu);
  if (delegated) {
    match(/^¤+\s*/u);
    if (!match(/^to\s+/iu)) refuse('To whom authority is delegated was not understood.');
    const who = rolesAt(text, p);
    if (!who || !ctx.amounts.length) refuse('This delegation was not understood.');
    approve(who.names, who.mode);
    if (delegated.groups.what.trim()) add(ctx.scope.scopeText, `${delegated.groups.what.trim()} authority`);
    ctx.notes.push(`delegated by ${subject}`);
    ctx.subjectUsed = true;
    return who.end;
  }
  // "The CFO may approve purchases up to $X", "is responsible for approving".
  const approves = match(/^(?:approve|authori[sz]e)(?![\p{L}])\s*/iu)
    ?? match(/^(?:has|have)\s+(?:the\s+)?authority\s+to\s+(?:approve|authori[sz]e)(?![\p{L}])\s*/iu)
    ?? match(/^(?:(?:is|are|be)\s+)?(?:authori[sz]ed\s+to\s+(?:approve|authori[sz]e)|responsible\s+for\s+(?:approving|authori[sz]ing))(?![\p{L}])\s*/iu);
  if (approves) {
    const who = rolesAt(subject.replace(/^only\s+/iu, ''), 0);
    if (!who || subject.replace(/^only\s+/iu, '').slice(who.end).trim()) refuse('Who approves here was not understood.');
    approve(who.names, who.mode);
    ctx.subjectUsed = true;
    const end = nextBreak(text, p + 1);
    readPhrase(text.slice(p, end), ctx.scope, ctx);
    return end;
  }
  // "be approved by X"
  if (match(/^(?:(?:is|are|be)\s+)?(?:(?:reviewed\s+and\s+)?(?:pre-?)?(?:approved|authori[sz]ed|signed(?:\s+off)?|agreed)|accepted)(?![\p{L}])(?:\s+in\s+advance)?\s*/iu)) {
    if (match(/^by\s+/iu)) {
      const who = rolesAt(text, p);
      if (!who) refuse('The approver named after "by" is not a role this reader knows.');
      approve(who.names, who.mode);
      return who.end;
    }
    if (/accepted/iu.test(text.slice(at, p))) refuse('Who accepts this was not understood.');
    act('approval');
    return p;
  }
  // "require / obtain / be subject to" things.
  if (match(/^(?:require[ds]?|needs?|obtain|seek|get|secure|gather|receive|have|(?:(?:is|are|be)\s+)?(?:subject\s+to|required\s+to\s+(?:have|obtain|seek|get))|proceed\s+with|undergo|follow|go\s+to|raise|issue|complete|provide|produce|submit|attach|retain|keep)(?![\p{L}])\s*/iu)) {
    if (/^\s*(?:formal,\s*)?(?:written\s+)?bids\s+to\s+be\s+submitted/iu.test(text.slice(p))) {
      match(/^\s*(?:formal,\s*)?(?:written\s+)?bids\s+to\s+be\s+submitted(?:\s+by\s+(?:potential\s+)?(?:vendors|suppliers))?/iu);
      act('competitive_bid');
      const forward = match(/^\s+and\s+for\s+this\s+documentation\s+to\s+be\s+forwarded(?:\s+to\s+[\p{Lu}][\p{L}]*(?:\s+[\p{Lu}][\p{L}]*){0,3})?/u);
      if (forward) act('documentation', { text: forward[0].trim() });
      return p;
    }
    const found = itemsAt(text, p);
    if (!found) refuse('What must be obtained here was not understood.');
    items(found.items);
    p = found.end;
    match(/^\s+subject\s+to\s+(?:the\s+)?(?:agreement|approval)\s+of\s+/iu);
    if (/(?:agreement|approval)\s+of\s+$/iu.test(text.slice(found.end, p))) {
      const who = rolesAt(text, p);
      if (!who) refuse('Whose agreement is needed was not understood.');
      approve(who.names, who.mode);
      return who.end;
    }
    return p;
  }
  if (match(/^be\s+made\s+on\s+the\s+basis\s+of\s+competitive\s+(?:prices|bids|quotations|quotes|tenders)/iu)) { act('competitive_bid'); return p; }
  if (match(/^be\s+(?:competitively\s+(?:bid|tendered)|tendered|advertised)(?![\p{L}])/iu)) { act('competitive_bid'); return p; }
  if (match(/^be\s+consulted(?![\p{L}])/iu)) { act('other', { text: `${subject} must be consulted` }); ctx.subjectUsed = true; return p; }
  if (match(/^be\s+(?:documented|recorded|logged|scanned(?:\s+and\s+attached)?|attached|retained)(?![\p{L}])/iu)) {
    if (!subjectAsItems()) {
      act('documentation', { text: `${subject} ${text.slice(at, p).trim()}` });
      ctx.subjectUsed = true;
    }
    match(/^\s+to\s+the\s+corresponding\s+transaction\s+in\s+[\p{Lu}][\p{L}]*/u);
    return p;
  }
  if (match(/^be\s+used\s+(?=for(?![\p{L}]))/iu)) {
    if (!/^may|^can/u.test(modal)) refuse('This use was not understood.');
    act('permission', { text: ctx.original });
    ctx.whole = true;
    return text.length;
  }
  if (match(/^be\s+(?:obtained|sought|secured|received|gathered|raised|issued|created|produced|submitted|undertaken|used|completed|followed)(?![\p{L}])/iu)) {
    if (!subjectAsItems()) refuse('What must be done here was not understood.');
    for (;;) {
      if (match(/^\s+and\s+approved(?![\p{L}])/iu)) { act('approval'); continue; }
      break;
    }
    return p;
  }
  return refuse('What must happen here was not understood.');
}

const IMPERATIVE_RE = /^(?:fill\s+in|provide|obtain|submit|attach|retain)(?![\p{L}])/iu;

function readClause(text, ctx) {
  // A leading range: "£1001 – £10,000 – ..."
  let start = 0;
  const opening = /^¤+\s*[–—:-]\s*/u.exec(text);
  if (opening) start = opening[0].length;
  const established = /^(?:the\s+)?[\p{Lu}][\p{L}]*(?:\s+[\p{Lu}][\p{L}]*){0,4}\s+has\s+(?:established|determined|decided)\s+that\s+/u.exec(text.slice(start));
  if (established) {
    ctx.notes.push(established[0].trim());
    start += established[0].length;
  }
  if (/^never\s+\p{L}+ing(?![\p{L}])/iu.test(text) || /^under no circumstances(?![\p{L}])/iu.test(text)) {
    if (EXCEPT_RE.test(text) || ANAPHORA_RE.test(text)) refuse('This ban was not resolved.');
    if (/¤/u.test(text) && /(?<![\p{L}])(?:made|purchased|bought|placed|ordered)(?![\p{L}])/iu.test(text)) refuse('A ban on buying above an amount was not resolved. Write it as which purchases are refused.');
    ctx.actions.push({ type: 'conduct', text: ctx.original });
    ctx.whole = true;
    return;
  }
  const body = text.slice(start);
  let anchor = null;
  for (const m of body.matchAll(ANCHOR_RE)) {
    const before = body.slice(0, m.index);
    if (/(?<![\p{L}])(?:that|which|who|as)\s+$/iu.test(before)) continue;
    if ((before.match(/\(/g)?.length ?? 0) > (before.match(/\)/g)?.length ?? 0)) continue;
    if (lead(body) && !/,|^(?:if|where|when)(?![\p{L}])/iu.test(before)) { if (!/^for(?![\p{L}])/iu.test(body)) continue; }
    // The verb inside the opening condition is not the main one.
    if (/^(?:if|where|when|whenever|in the event)(?![\p{L}])/iu.test(body) && !before.includes(',') && /^(?:is|are|has|have|needs?|to)$/iu.test(m[0])) continue;
    if (/^(?:if|where|when|whenever|in the event)(?![\p{L}])/iu.test(body) && !before.includes(',') && !/\s(?:the|a|an)\s+(?:[\p{L}]+\s+){1,3}$/iu.test(before)) continue;
    anchor = m.index;
    break;
  }
  if (anchor === null) {
    // "If ..., fill in Sections A and B and provide ..."
    const comma = lead(body) ? body.indexOf(',') + 1 : 0;
    const after = body.slice(comma).trimStart();
    if (!IMPERATIVE_RE.test(after) || MODAL_RE.test(after)) {
      if (!OBLIGATION_RE.test(body)) notARule();
      refuse('The part saying what must happen was not found.');
    }
    readLead(body.slice(0, comma), ctx);
    if (EXCEPT_RE.test(after) || /[$€£¤]/u.test(after) || NEGATION_RE.test(after)) refuse('This instruction was not resolved.');
    if (!/(?<![\p{L}])(?:sections?|forms?|justification|receipts?|documentation|invoices?|statement)(?![\p{L}])/iu.test(after)) refuse('What must be done here was not understood.');
    ctx.actions.push({ type: 'documentation', text: after.replace(/[\s.]+$/u, '') });
    return;
  }
  const leadEnd = splitLead(body, anchor);
  readLead(body.slice(0, leadEnd), ctx);
  let subject = body.slice(leadEnd, anchor).replace(/[\s,]+$/u, '').replace(/^[\s,]+/u, '');
  // ", regardless of amount," inside the subject.
  subject = subject.replace(/,?\s*(?<![\p{L}])((?:regardless|irrespective)\s+of\s+(?:(?:the|their)\s+)?(?:amount|value|cost))\s*,?/iu, (m, words) => { ctx.notes.push(words); return ' '; }).trim();
  if (/^(?:this|these|those|such|it|they|he|she)(?![\p{L}])/iu.test(subject) && !/^this\s+requirement/iu.test(subject)) refuse('A word such as "this" or "it" says what the sentence is about, and it points outside the sentence.');
  if (/^only(?![\p{L}])/iu.test(subject) && !/(?:approve|authori[sz]e|use\s)/iu.test(body.slice(anchor))) refuse('A sentence starting with "Only" was not resolved.');
  const main = subject.replace(/(?<![\p{L}])(?:that|which|who|where|if|when)\s.*$/iu, '');
  if (/(?<![\p{L}])(?:is|are|was|were|be|been|has|have|refused|prohibited|allowed|permitted)(?![\p{L}])|(?<![\p{L}])(?:auto|pre)[ -]?approved/iu.test(main)) refuse('This sentence has more than one "must" or "may" part that cannot be separated.');
  const end = readPredicate(text, start + anchor, subject, ctx);
  // "may be issued" allows something; it does not require it.
  if (!ctx.whole && !ctx.refused && /^(?:may|can)(?:\s+(?:also|only))?\s/iu.test(body.slice(anchor)) && !/^(?:may|can)\s+(?:want|wish)/iu.test(body.slice(anchor))
    && !ctx.actions.some((a) => a.approvers)) {
    if (!ctx.actions.length || ANAPHORA_RE.test(ctx.original)) refuse('What is allowed here was not understood.');
    ctx.actions = [{ type: 'permission', text: ctx.original }];
    ctx.whole = true;
  }
  if (ctx.whole) return;
  ctx.consumed.push(ctx.original.slice(start + anchor, end).replace(/¤/g, ' '));
  if (/^no(?![\p{L}])/iu.test(subject)) ctx.consumed.push(subject);
  if (!ctx.subjectUsed) {
    let what = ctx.subjectText ?? subject;
    const actor = what.replace(/¤+/g, '').trim();
    if (ACTOR_RE.test(actor)) ctx.notes.push(`applies to ${actor}`);
    else if (/^(?:the\s+)?(?:formal\s+)?bid\s+process$/iu.test(actor)) add(ctx.scope.scopeText, actor);
    else if (/^lead\s+trustee$/iu.test(actor) || (roleAt(actor, 0)?.end === actor.length && actor)) ctx.notes.push(`done by ${actor}`);
    else readPhrase(what, ctx.scope, ctx);
  }
  readRest(text, end, ctx);
}

/* What follows the predicate: more actions joined by "and", then trailing phrases. */
function readRest(text, pos, ctx) {
  let at = pos;
  const optional = () => (ctx.actions.some((a) => a.optional) ? { optional: true } : {});
  for (let guard = 0; guard < 6; guard++) {
    const rest = text.slice(at);
    const listed = /^\s*(?:,[^$€£¤]{0,60}?,)?\s*,?\s*and\s+listed(?=\s+in\s+)/iu.exec(rest);
    if (listed) {
      const inner = listed[0].replace(/,?\s*and\s+listed$/iu, '').replace(/^\s*,\s*|,\s*$/gu, '').trim();
      if (inner) readTail(inner, 0, ctx);
      ctx.actions.push({ type: 'documentation', ...optional() });
      ctx.consumed.push('and listed');
      at += listed[0].length;
      continue;
    }
    const vote = /^\s*,?\s*(?:and\s+)?present\s+the\s+summary\s+to\s+(?=(?:the\s+)?[\p{L}]+\s+for\s+(?:a\s+)?(?:vote|approval))/iu.exec(rest);
    if (vote) {
      const who = rolesAt(text, at + vote[0].length);
      const tail = who && /^\s+for\s+(?:a\s+)?(?:vote|approval)/iu.exec(text.slice(who.end));
      if (!tail) refuse('Who votes on this was not understood.');
      ctx.consumed.push(vote[0], tail[0]);
      ctx.actions.push({ type: 'approval', approvers: who.names, mode: who.mode });
      at = who.end + tail[0].length;
      continue;
    }
    const logged = /^\s*,?\s*and\s+this\s+will\s+be\s+(?:logged|recorded)(?![\p{L}])[^$€£¤]*$/iu.exec(rest);
    if (logged && !NEGATION_RE.test(logged[0]) && !EXCEPT_RE.test(logged[0])) {
      ctx.notes.push(logged[0].trim().replace(/^,?\s*and\s+/iu, ''));
      return;
    }
    break;
  }
  // "detailing why" keeps running up to "and this will be logged".
  const logged = /\s+and\s+this\s+will\s+be\s+(?:logged|recorded)(?![\p{L}])[^$€£¤]*$/iu.exec(text.slice(at));
  if (logged && !NEGATION_RE.test(logged[0]) && !EXCEPT_RE.test(logged[0])) {
    ctx.notes.push(logged[0].trim().replace(/^and\s+/iu, ''));
    text = text.slice(0, at + logged.index);
  }
  readTail(text, at, ctx);
}

// ---------- entry ----------

const money = (value, currency) => `${{ USD: '$', EUR: '€', GBP: '£' }[currency] ?? `${currency} `}${value.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
export function amountWords(a) {
  if (!a) return '';
  const c = a.currency ?? 'USD';
  const parts = [];
  if (a.min !== null) parts.push(`${a.minInclusive ? 'of at least' : 'over'} ${money(a.min, c)}`);
  if (a.max !== null) parts.push(`${a.maxInclusive ? 'up to' : 'under'} ${money(a.max, c)}`);
  return `${parts.join(' and ')}${a.per ? ` per ${a.per}` : ''}`;
}
export const DUTY = {
  quotes: (r) => (r.count ? `${r.count} ${r.count === 1 ? 'quote' : 'quotes'}` : 'quotes'),
  competitive_bid: () => 'a competitive bid or tender', purchase_order: () => 'a purchase order', contract: () => 'a written contract',
  documentation: () => 'written documentation', approval: () => 'an approval (no approver is named)',
};
function conditionWords(c) {
  const what = [
    ...c.teams.map((t) => `${t} team`), ...c.categories.map((x) => x.replaceAll('_', ' ')), ...c.vendorStatus.map((v) => `${v} vendors`),
    ...(c.recurring ? ['recurring'] : []), ...(c.emergency ? ['emergency'] : []), ...(c.scopeText ?? []).map((s) => `“${s}”`),
  ].join(', ');
  return `${what ? ` for ${what}` : ''}${c.amount ? ` ${amountWords(c.amount)}` : ''}`;
}
function readingOf(body) {
  const about = `Purchases${conditionWords(body.conditions)}`;
  const except = body.exceptions.map((x) => `, except${conditionWords(x.conditions)}`).join('');
  const who = body.approvers ? body.approvers.join(body.approversMode === 'any' ? ' or ' : ' and ') : body.approver ?? (body.verdict === 'NEEDS_VP' ? 'a VP' : 'Finance');
  const duties = (body.requires ?? []).map((r) => (DUTY[r.type] ? `${r.optional ? 'optionally ' : ''}${DUTY[r.type](r)}` : `${r.type === 'conduct' ? 'a rule of conduct' : r.type === 'permission' ? 'a permission' : 'a duty'}: “${r.text}”`)).join('; ');
  let line;
  if (body.verdict === 'REFUSED') line = `${about}${except} are refused.`;
  else if (body.verdict === 'AUTO_APPROVED') line = `${about}${except} need no approval.`;
  else if (body.verdict) line = `${about}${except} need approval from ${who}${duties ? `, and also ${duties}` : ''}.`;
  else line = `${about}${except} carry ${duties}. This decides nothing by itself.`;
  if (body.deadline) line += ` Deadline: ${body.deadline.value} ${body.deadline.unit.replace('_', ' ')}.`;
  if (body.notes?.length) line += ` Also noted: ${body.notes.join('; ')}.`;
  return line;
}

/* Every word of the sentence, counted, must land in a field, a kept phrase, the verb the grammar read or
   the short harmless lists. */
function account(raw, body, ctx) {
  const c = body.conditions;
  const kept = [
    ...c.scopeText ?? [], ...body.exceptions.map((x) => raw.slice(x.start, x.end)), ...ctx.notes,
    ...ctx.actions.map((r) => r.text ?? ''), ...ctx.approverNames, ctx.deadline?.text ?? '', ...ctx.consumed,
    ...ctx.amounts.map((a) => raw.slice(a.start, a.end)),
  ];
  const have = new Map();
  for (const w of kept.flatMap(words)) have.set(w.toLowerCase(), (have.get(w.toLowerCase()) ?? 0) + 1);
  const known = new Set();
  const know = (re) => { for (const m of raw.matchAll(re)) for (const w of words(m[0])) known.add(w.toLowerCase()); };
  for (const [value, pattern] of ctx.categories) if (c.categories.includes(value)) know(new RegExp(pattern.source, 'giu'));
  if (c.teams.length) know(/(?<![\p{L}])(?:teams?|departments?|made|placed|raised|submitted)(?![\p{L}])/giu);
  for (const t of c.teams) for (const [lower, name] of ctx.teams) if (name === t) for (const w of words(lower)) known.add(w);
  if (c.vendorStatus.length) know(/(?<![\p{L}])(?:new|existing|approved|unverified|vendors?|suppliers?)(?![\p{L}])/giu);
  if (c.recurring) know(/(?<![\p{L}])(?:recurring|subscriptions?)(?![\p{L}])/giu);
  if (c.emergency) know(/(?<![\p{L}])emergenc(?:y|ies)(?![\p{L}])/giu);
  const lost = words(raw).filter((w) => {
    const l = w.toLowerCase();
    if (HARMLESS.has(l) || GENERIC.has(l) || known.has(l)) return false;
    const n = have.get(l) ?? have.get(l.replace(/['’]s$/u, '')) ?? 0;
    if (!n) return true;
    have.set(have.has(l) ? l : l.replace(/['’]s$/u, ''), n - 1);
    return false;
  });
  if (lost.length) refuse(`The words "${lost.join(' ')}" could not be placed.`);
}

/* Reads one sentence. Returns { body } or { reason, code }. `categories` is [[name, RegExp]], `teams` a
   Map from lower-case name to the name. */
export function readSentence(raw, { categories, teams }) {
  try {
    return { body: read(raw, categories, teams) };
  } catch (error) {
    if (error instanceof Refusal) return { reason: error.reason, code: error.code };
    throw error;
  }
}

function read(raw, categories, teams) {
  if (raw.length > 1200) refuse('This sentence is too long to read safely. Split it into shorter sentences.');
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F¤]/u.test(raw)) refuse('This sentence contains characters that cannot be read.');
  const original = raw.replace(/[\s.!?;:]+$/u, '');
  if (NEVER_A_RULE_RE.test(original)) notARule();
  if (!OBLIGATION_RE.test(original) && !new RegExp(MONEY_RE.source, 'iu').test(original)) notARule();
  if (/\?\s*$/u.test(raw)) notARule();
  if (/(?<![\p{L}])(?:should|may|can|must|shall)\s+(?:also\s+)?be\s+(?:consulted|referred\s+to)(?!\s+(?:before|prior|about|on)(?![\p{L}]))/iu.test(original) && /(?<![\p{L}])(?:manual|guide|guidance|guidelines|handbook|regulations?|act|website|policy|appendix|schedule)(?![\p{L}])/iu.test(original)) notARule();
  const amounts = findAmounts(original);
  // Running totals and billing periods have their own strict wording; here they would be misread as one price.
  if (amounts.length && (/(?<![\p{L}])(?:spend|spending|combined|weekly|daily|monthly|quarterly|yearly|annual|annually|(?:per|a|each|every)\s+(?:day|week|month|quarter|year|annum)|cumulative(?<!single\s+(?:or|and)\s+cumulative))(?![\p{L}])|\/\s?(?:week|month|mo|quarter|year|yr)(?![\p{L}])/iu.test(original))) {
    refuse('A total over a period, or a monthly or yearly price, is not read from this wording.');
  }
  if (/(?![$€£])\p{Sc}/u.test(original) || /(?<![\p{L}])(?!US\$)\p{L}{1,3}\$/u.test(original)
    || /(?<![\p{L}])(?:AUD|CAD|NZD|CHF|JPY|CNY|INR|HKD|SGD|SEK|NOK|DKK|ZAR|BRL|MXN|PLN|yen|francs?|rupees?|yuan|rand)(?![\p{L}])/iu.test(original)) {
    refuse('Only US dollars, euros and pounds are read.');
  }
  for (const a of amounts) {
    if (/^\s*(?:\/|(?:per|each|every)(?![\p{L}])|an?\s+(?:day|night|week|month|quarter|year|person|head|time)(?![\p{L}]))/iu.test(original.slice(a.end))) refuse('An amount here is per something this wording does not support.');
    if (/^\s*(?:€|£|\$|(?:USD|EUR|GBP|dollars?|euros?|pounds?)(?![\p{L}]))/iu.test(original.slice(a.end))) refuse('An amount here is written in two currencies.');
  }
  // "Prior Director" or "Written approval" mid-sentence may be a name this reader does not know.
  if (/[\p{Ll}\d,]\s+(?:Prior|Written|Full|Additional|Special|Explicit|Formal|Further|Extra|Manual)\s+(?:\p{L}+\s+){0,2}?(?:approval|sign[ -]?off|review)(?!\p{L})/u.test(original)) refuse('The word before "approval" is not a role this reader knows.');
  let text = original;
  for (const a of amounts) text = `${text.slice(0, a.start)}${'¤'.repeat(a.end - a.start)}${text.slice(a.end)}`;
  // Spaces around a masked amount stay readable.
  text = text.replace(/¤(?=\s)/g, '¤');
  if (/[$€£]/u.test(text)) refuse('A money amount here was not understood.');
  const ctx = {
    original, amounts, categories, teams, scope: emptyPart(), exceptions: [], notes: [], actions: [],
    deadline: null, approverNames: [], consumed: [],
  };
  if (/(?<![\p{L}])(?:could|might|would|ought)(?![\p{L}])/iu.test(original)) refuse('"Could", "might", "would" and "ought" do not say what is required.');
  if (/(?<![\p{L}])may\s+require(?![\p{L}])/iu.test(original)) refuse('"May require" does not say when it is required.');
  readClause(text, ctx);
  if (!ctx.actions.length && !ctx.auto && !ctx.refused) refuse('What must happen here was not understood.');

  if (ctx.whole) {
    // A lifted ban is for the duty reader, which shows the exception or the approval beside it.
    if (/(?<![\p{L}])(?:unless|except|without)(?![\p{L}])/iu.test(original)) refuse('A ban that an exception can lift was not resolved.');
    const body = blankBody('requirement');
    body.requires = ctx.actions;
    body.reading = readingOf(body);
    return body;
  }
  // "and", "or" between two amounts, or between an amount and another condition.
  const free = amounts.filter((a) => a.used !== 'exception');
  if (free.length > 1) refuse('Two amounts cannot be attached to the right parts of this sentence.');
  const joined = text.replace(GENERIC_PAIR_RE, (m) => ' '.repeat(m.length));
  if (free.length && /(?<![\p{L}])or(?![\p{L}])\s*(?:(?:all|any)\s+)?(?:[\p{L}-]+\s+){0,3}¤|¤\s*or(?![\p{L}])|(?<![\p{L}])(?:and|or)\s+(?:(?:all|any)\s+)?(?:purchases|requests|orders|anything)\s*¤/iu.test(joined)) {
    refuse('This sentence joins different conditions with "or" or "and", so which amount applies is not clear.');
  }
  if (free.length && /¤\s*(?:and\s*)?\/\s*or|(?<![\p{L}])and\s*\/\s*or\s+¤/iu.test(joined)) refuse('"And/or" beside an amount cannot be resolved.');
  if (ctx.scope.scopeText.length && free.length && /¤\s*(?:and|or)\s+[\p{L}]|(?<![\p{L}])(?:and|or)\s+¤/iu.test(joined)) refuse('Which words the amount belongs to is not clear.');

  const approvals = ctx.actions.filter((a) => a.type === 'approval' && a.approvers);
  const duties = ctx.actions.filter((a) => !(a.type === 'approval' && a.approvers));
  let verdict = null;
  let approver;
  let approvers;
  let mode;
  if (approvals.length) {
    const any = approvals.filter((a) => a.mode === 'any');
    if (any.length && approvals.length > 1) refuse('Approvers joined by both "and" and "or" cannot be read.');
    const names = [...new Set(approvals.flatMap((a) => a.approvers))];
    ctx.approverNames = names;
    const tiers = names.map(tierOf);
    verdict = any.length ? (tiers.includes('NEEDS_FINANCE') ? 'NEEDS_FINANCE' : 'NEEDS_VP') : (tiers.includes('NEEDS_VP') ? 'NEEDS_VP' : 'NEEDS_FINANCE');
    if (names.length > 1) { approvers = names; mode = any.length ? 'any' : undefined; }
    else if (!/^(?:finance|vp)$/iu.test(names[0])) [approver] = names;
    else verdict = /^vp$/iu.test(names[0]) ? 'NEEDS_VP' : 'NEEDS_FINANCE';
  }
  if (ctx.refused) {
    if (verdict || duties.length) refuse('A ban together with another duty cannot be split.');
    verdict = 'REFUSED';
  }
  if (ctx.auto) {
    if (verdict || duties.length) refuse('This sentence both asks for and waives approval.');
    verdict = 'AUTO_APPROVED';
  }

  const body = blankBody(verdict ? 'rule' : 'requirement');
  const c = body.conditions;
  for (const k of ['teams', 'vendorStatus', 'categories']) c[k] = ctx.scope[k];
  c.recurring = ctx.scope.recurring;
  c.emergency = ctx.scope.emergency;
  if (ctx.scope.scopeText.length) c.scopeText = ctx.scope.scopeText;
  if (free.length) c.amount = amountCondition(free[0]);
  body.verdict = verdict;
  body.absolute = verdict === 'REFUSED';
  if (approver) body.approver = approver;
  if (approvers) body.approvers = approvers;
  if (mode) body.approversMode = mode;
  if (duties.length) body.requires = duties.map(({ type, count, optional, text: words }) => ({ type, ...(count && { count }), ...(optional && { optional }), ...(words && { text: words }) }));
  // "lead trustee may want to get 2 quotes": the advice is optional.
  body.exceptions = ctx.exceptions.map((x) => {
    const conditions = { ...x.conditions };
    if (!conditions.scopeText.length) delete conditions.scopeText;
    return { conditions, start: x.start, end: x.end };
  });
  // A waiver or a ban must not rest on words that cannot be tested.
  if (verdict === 'AUTO_APPROVED' && (body.exceptions.some((x) => x.conditions.scopeText) || /(?<![\p{L}])e\.g\./iu.test(original))) refuse('An exception to "no approval" must name a category, a vendor status, a team or an amount.');
  if (verdict === 'REFUSED' && !c.amount && !c.categories.length && !c.vendorStatus.length && !c.scopeText && !c.teams.length) refuse('A ban on everything was not applied.');
  if (ctx.deadline) body.deadline = ctx.deadline;
  if (amounts.length && SIZE_OF_RE.test(original)) refuse('The amount here is the size of a company or a person, not the price of a purchase.');
  checkKept([...c.scopeText ?? [], ...body.exceptions.flatMap((x) => x.conditions.scopeText ?? [])], amounts.length > 0);
  const notes = [...new Set([...ctx.notes, ...amounts.flatMap((a) => a.notes)])];
  if (notes.length) body.notes = notes;
  for (const a of amounts) {
    for (const part of a.parts) {
      body.tokens.push({
        type: 'amount', value: part.value, start: part.numberStart, end: part.numberEnd, field: part.field,
        ...(a.currency !== 'USD' && { currency: a.currency }), ...(a.per && { per: a.per }), ...(a.used === 'exception' && { scope: 'exception' }),
      });
    }
  }
  account(original, body, ctx);
  body.reading = readingOf(body);
  return body;
}

export function blankBody(kind) {
  return {
    kind, absolute: false, verdict: null,
    conditions: { amount: null, teams: [], vendorStatus: [], categories: [], recurring: null, emergency: null },
    exceptions: [], tokens: [],
  };
}

/* "No more than $200 without approval" asks for approval above $200. Read as "up to $200" it would say the opposite. */
export const liftedLimit = (sentence, body) => {
  const { amount } = body.conditions;
  return Boolean(amount && amount.min === null && amount.max !== null && body.requires.some((r) => r.type === 'approval')
    && /(?<![\p{L}])(?:no|not|cannot|never)(?![\p{L}])|n['’]t(?![\p{L}])/iu.test(sentence) && /(?<![\p{L}])(?:without|unless)(?![\p{L}])/iu.test(sentence));
};
