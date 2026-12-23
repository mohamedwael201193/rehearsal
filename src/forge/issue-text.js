// Facts a person wrote in ordinary words in a Jira issue: summary, description, comments. Pure.
// Fixed patterns only. When the words allow two answers the fact stays unknown, and a mention of an approval
// is shown as a mention; it is never taken as a decision.

const CODES = 'USD|EUR|GBP|CAD|AUD|NZD|CHF|JPY|INR|SGD|HKD|SEK|NOK|DKK|ZAR';
const SYMBOLS = { $: 'USD', '€': 'EUR', '£': 'GBP', us$: 'USD', ca$: 'CAD', c$: 'CAD', a$: 'AUD', au$: 'AUD', nz$: 'NZD', s$: 'SGD', hk$: 'HKD' };
const NUMBER = String.raw`(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2}(?!\d)|\.\d(?=\s?[km](?![\p{L}])))?\s?(k|m|thousand|million)?(?![\p{L}\d])`;
const MONEY = new RegExp(String.raw`(?:(?<![\p{L}$])((?:US|CA|AU|NZ|HK|C|A|S)?\$|€|£)|(?<![\p{L}])(${CODES}))\s?${NUMBER}(?:\s?(${CODES})(?![\p{L}]))?|(?<![\p{L}\d.,$€£-])${NUMBER}\s?(${CODES}|euros?|pounds|dollars|€|£)(?![\p{L}])`, 'giu');
// 3.400,00 and 3.400 EUR mean different amounts in different countries.
const UNCLEAR_NUMBER = /(?:[$€£]\s?|(?<![\p{L}\d.,]))\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?(?![\d])\s?(?:€|£|EUR|GBP|USD)?|[$€£]\s?\d+,\d{1,2}(?!\d)/giu;

const NOT_THE_PRICE = /(?:budget(?:ed)?|limit|threshold|cap|sav(?:e|es|ed|ing|ings)|discount(?:ed)?|deposit|refund|credit|last\s+(?:year|time|quarter)|previous(?:ly)?|used\s+to|down\s+from|instead\s+of|rather\s+than|originally|compared\s+(?:to|with)|vs\.?|shipping|delivery|tax|vat|not|isn['’]t)(?:\s+(?:of|is|was|at|for|about|the|to|a|by|us|only|from|cost|price|than|over|under))*\s*[:=-]?\s*$/iu;
const PAST_AFTER = /^\s*(?:last\s+(?:year|time|quarter|month)|previously|before|in\s+20\d\d)(?![\p{L}])/iu;
const VAGUE = /(?:~|≈|about|around|approx(?:imately|\.)?|roughly|circa|up\s+to|under|over|more\s+than|less\s+than|at\s+least|at\s+most|between|from|maybe|somewhere|estimated?\s+at|ballpark(?:\s+of)?|ish)\s*$/iu;
const VAGUE_AFTER = /^\s*(?:-|–|to|or)\s*(?:[$€£]|\d)|^\s*(?:ish|or\s+so|\+|or\s+more|or\s+less|max(?:imum)?|range)(?![\p{L}])/iu;
const EACH_AFTER = /^\s*(?:\/|per|a|an|each|ea\.?|pp|every)\s*(?:seat|user|person|head|unit|item|licen[cs]e|piece|night|day|hour|hr|week|desk|laptop|device|month\s+per|year\s+per|employee|attendee|member|chair|ticket|pp|each|(?=[.,;)]|$))/iu;
const PERIOD_AFTER = /^\s*(?:\/\s?|per\s+|an?\s+|each\s+|every\s+)?(month|mo|monthly|year|yr|yearly|annum|annually|p\.?a\.?|pcm)(?![\p{L}])/iu;
const TOTAL = /(?:grand\s+total|total(?:s|\s+(?:cost|price|amount|value|is|comes\s+to))?|all[- ]in|altogether|in\s+total|comes\s+to|adds\s+up\s+to)\s*(?:is|of|=|:|-|will\s+be|for\s+[^.\n$€£]{0,40})?\s*(?:[:=-]\s*)?$/iu;
const TOTAL_AFTER = /^\s*(?:in\s+total|total|all[- ]in|altogether)(?![\p{L}])/iu;
const LABEL = /(?:amount|cost(?:s|ing)?|price[d]?|quote[ds]?|quotation|invoice[d]?|value|fee|spend|charge[ds]?)(?:\s+(?:is|of|at|came|back|in|us|for|to|be|will|would|now|the|from\s+\p{Lu}[\p{L}&.]*(?:\s+\p{Lu}[\p{L}&.]*){0,3}))*\s*(?:is|=|:|-|–|—)?\s*$/iu;
const REVISED = /(?:revised|updated?|new\s+(?:quote|price|total|amount|cost)|corrected|correction|final\s+(?:quote|price|cost|amount)|actual(?:ly)?|now|instead|increased|reduced|changed)(?![\p{L}])/iu;

const plain = (text) => String(text ?? '').replace(/\u00a0/g, ' ');
const quoteAt = (text, start, end) => {
  const from = Math.max(text.lastIndexOf('\n', start - 1) + 1, start - 50);
  const line = text.indexOf('\n', end);
  const to = Math.min(line === -1 ? text.length : line, end + 40);
  return `${from > 0 && text[from - 1] !== '\n' ? '…' : ''}${text.slice(from, to).trim()}${to < text.length && text[to] !== '\n' ? '…' : ''}`;
};

/* { value: { amount, currency, cadence }, quote, revised } | { unclear: reason } | null */
export function amountIn(source) {
  const text = plain(source);
  const found = [];
  let vague = false;
  let other = false;
  for (const m of text.matchAll(MONEY)) {
    const [, symbol, before, whole1, cents1, scale1, after1, whole2, cents2, scale2, after2] = m;
    const code = (after1 ?? before ?? after2 ?? '').toUpperCase();
    const named = { EURO: 'EUR', EUROS: 'EUR', POUNDS: 'GBP', DOLLARS: 'USD', '€': 'EUR', '£': 'GBP' }[code] ?? code;
    const currency = named || SYMBOLS[symbol.toLowerCase()];
    const scale = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6 }[(scale1 ?? scale2 ?? '').toLowerCase()] ?? 1;
    const amount = Math.round(Number(`${(whole1 ?? whole2).replace(/,/g, '')}${cents1 ?? cents2 ?? ''}`) * scale * 100) / 100;
    const lead = text.slice(Math.max(0, m.index - 90), m.index).split('\n').at(-1);
    const end = m.index + m[0].length;
    const tail = text.slice(end, end + 60).split('\n')[0];
    if (EACH_AFTER.test(tail)) continue;
    if (NOT_THE_PRICE.test(lead) || PAST_AFTER.test(tail)) { other = true; continue; }
    if (VAGUE.test(lead) || VAGUE_AFTER.test(tail)) { vague = true; continue; }
    const period = PERIOD_AFTER.exec(tail)?.[1];
    found.push({
      amount, currency, cadence: period ? (/^(?:mo|pcm)/iu.test(period) ? 'month' : 'year') : null, quote: quoteAt(text, m.index, end),
      total: TOTAL.test(lead) || TOTAL_AFTER.test(tail), label: LABEL.test(lead),
      revised: REVISED.test(text.slice(Math.max(0, m.index - 60), end + 30)),
    });
  }
  const unclear = [...text.matchAll(UNCLEAR_NUMBER)].some((m) => /[$€£]|EUR|GBP|USD/i.test(m[0]));
  if (unclear) return { unclear: 'an amount is written in a way that can be read as two different numbers' };
  const distinct = (list) => new Set(list.map((f) => `${f.amount} ${f.currency} ${f.cadence}`)).size;
  for (const list of [found.filter((f) => f.total), found.filter((f) => f.label), found]) {
    if (!list.length) continue;
    if (distinct(list) > 1) return { unclear: 'more than one amount is written' };
    // A labelled price beside a vague or different one is still a clear price; an unlabelled one is not.
    if (list === found && vague) return { unclear: 'an amount is only estimated' };
    if (list === found && other) return { unclear: 'more than one amount is written' };
    const { amount, currency, cadence, quote, revised } = list[0];
    return { value: { amount, currency, cadence }, quote, revised: list.some((f) => f.revised) || revised };
  }
  return vague ? { unclear: 'an amount is only estimated' } : null;
}

// A full stop ends a name, unless a letter follows it at once, as in "Monday.com".
const TOKEN = String.raw`\p{Lu}[\p{L}\p{N}&’'-]*(?:\.[\p{L}\p{N}]+)*`;
const NAME = String.raw`(${TOKEN}(?:[ \t]+(?:&[ \t]+|of[ \t]+)?${TOKEN}){0,4})`;
const VENDOR_RES = [
  new RegExp(String.raw`(?<![\p{L}])(?:[Vv]endor|[Ss]upplier)(?:\s+name)?\s*(?:is|=|:|will\s+be|would\s+be|-|–)\s*(?:the\s+)?${NAME}`, 'gu'),
  new RegExp(String.raw`(?<![\p{L}])(?:[Pp]urchas(?:e|ed|ing)|[Bb]uy(?:ing)?|[Bb]ought|[Oo]rder(?:ed|ing)?|[Qq]uot(?:e|ed|ation)|[Ii]nvoiced?|[Pp]roposal|[Rr]enew(?:al|ing)?|[Ss]ourced?|[Ll]icen[cs]es?|[Ss]ubscriptions?|[Cc]ontract)(?![\p{L}])[^.\n;?]{0,60}?(?<![\p{L}])(?:from|with|by)\s+${NAME}`, 'gu'),
];
const NOT_A_VENDOR = /^(?:the|this|our|we|i|it|finance|marketing|legal|hr|security|procurement|purchasing|engineering|sales|support|operations|design|product|people|january|february|march|april|may|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday|q[1-4]|fy\d*|usd|eur|gbp|new|approved|unverified|tbd|unknown|none|n\/a|jira|confluence|asap|ceo|cfo|cto|coo|vp|head|director|manager)(?![\p{L}])/iu;
const PERSON_AFTER = /^\s*,?\s*(?:in|on|over\s+in)\s+(?:the\s+)?(?:[\p{L}]+\s+)?(?:team|department|dept|finance|marketing|legal|hr|security|procurement|engineering|sales|support|operations|design|it)(?![\p{L}])|^\s+(?:said|says|told|asked|mentioned|approved|signed)/iu;

/* { value, quote } | { unclear } | null */
export function vendorIn(source) {
  const text = plain(source);
  const found = new Map();
  for (const re of VENDOR_RES) {
    for (const m of text.matchAll(re)) {
      const name = m[1].replace(/['’]s$/u, '').trim();
      if (name.length < 2 || name.length > 80 || NOT_A_VENDOR.test(name) || PERSON_AFTER.test(text.slice(m.index + m[0].length))) continue;
      found.set(name.toLowerCase().replace(/[.,]|\s+(?:inc|ltd|llc|gmbh|corp|co)\.?$/giu, ''), { value: name, quote: quoteAt(text, m.index, m.index + m[0].length) });
    }
  }
  if (found.size > 1) return { unclear: 'more than one supplier is named' };
  return [...found.values()][0] ?? null;
}

export function vendorStatusIn(source) {
  const text = plain(source);
  const found = new Map();
  for (const m of text.matchAll(/(?<![\p{L}-])(new|unverified|approved)\s+(?:vendor|supplier)(?![\p{L}])/giu)) {
    const lead = text.slice(Math.max(0, m.index - 40), m.index);
    const sentence = text.slice(m.index).split(/(?<=[.!?\n])/u)[0];
    // "not a new supplier", "is this an approved vendor?", "if it is a new vendor", "find a new vendor"
    if (/(?:\bnot|n['’]t|\bno|\bnever|\bif|\bwhether|\bfind|\bneeds?|\bneed\s+to|\bbecome|\bonly|\bany|\bour)\s+(?:\p{L}+\s+){0,3}$/iu.test(lead) || /\?\s*$/u.test(sentence)) return { unclear: 'whether the supplier is approved is not said plainly' };
    found.set(m[1].toLowerCase(), { value: m[1].toLowerCase(), quote: quoteAt(text, m.index, m.index + m[0].length) });
  }
  if (found.size > 1) return { unclear: 'the supplier is described in two ways' };
  return [...found.values()][0] ?? null;
}

const CATEGORY_WORDS = [
  ['software', 'software|saas|licen[cs]es?|app\\s+subscription'],
  ['hardware', 'hardware|laptops?|macbooks?|monitors?|keyboards?|servers?|docking\\s+stations?|headsets?|printers?|webcams?'],
  ['travel', 'flights?|airfare|hotels?|train\\s+tickets?|travel|mileage|car\\s+hire|rental\\s+car'],
  ['events', 'conference|trade\\s*show|sponsorship|exhibition|booth'],
  ['contractors', 'contractors?|freelancers?|consultants?|agency\\s+staff'],
  ['gift_cards', 'gift\\s*cards?|gift\\s+vouchers?'],
  ['office', 'office\\s+(?:supplies|furniture|chairs?)|stationery|standing\\s+desks?|desks?|snacks'],
  ['training', 'training|workshop|certification|course'],
  ['offsites', 'off-?sites?|team\\s+retreat'],
].map(([name, words]) => [name, new RegExp(`(?<![\\p{L}-])(?:${words})(?![\\p{L}])`, 'giu')]);

export function categoryIn(source) {
  const text = plain(source);
  const found = new Map();
  for (const [name, re] of CATEGORY_WORDS) {
    for (const m of text.matchAll(re)) {
      if (/(?:\bnot|n['’]t|\bno|\bwithout|\bexcluding)\s+(?:\p{L}+\s+){0,2}$/iu.test(text.slice(Math.max(0, m.index - 30), m.index))) continue;
      if (!found.has(name)) found.set(name, { value: name, quote: quoteAt(text, m.index, m.index + m[0].length) });
    }
  }
  if (found.size > 1) return { unclear: 'words for more than one category are used' };
  return [...found.values()][0] ?? null;
}

const WHO = String.raw`(?:the\s+)?(${TOKEN}(?:[ \t]+(?:of[ \t]+)?${TOKEN}){0,3}|finance|legal|procurement|(?:my|our|the|line|department|budget)?\s*(?:manager|director|budget\s+holder|department\s+head))`;
const APPROVED_RE = new RegExp(String.raw`(?<![\p{L}-])(?:[Aa]pproved|[Ss]igned\s+off|[Aa]uthori[sz]ed|[Oo]k(?:ay)?(?:ed|['’]d))\s+by\s+${WHO}(?![\p{L}])`, 'gu');
const ASKED_RE = new RegExp(String.raw`(?<![\p{L}-])(?:(?:[Nn]eeds?|[Rr]equires?|[Aa]waiting|[Pp]ending|[Ww]aiting\s+(?:on|for)|get|want)\s+(?:\p{L}+\s+)?(?:approval|sign[ -]?off)\s+(?:from|by|of)|(?:to\s+be|must\s+be|needs?\s+to\s+be)\s+approved\s+by)\s+${WHO}(?![\p{L}])`, 'gu');

/* Who is mentioned beside an approval: { value: { who, state: 'approved' | 'asked' }, quote } | { unclear } | null */
export function approverIn(source) {
  const text = plain(source);
  const found = new Map();
  const add = (m, state) => {
    const who = m[1].trim().replace(/[.]$/u, '');
    if (/(?:\bnot|n['’]t|\bnever|\bno|\bif|\bonce|\bunless|\buntil|\bwhen|\bbe)\s+(?:\p{L}+\s+){0,2}$/iu.test(text.slice(Math.max(0, m.index - 30), m.index)) && state === 'approved') return;
    if (/^[^.\n]*\?/u.test(text.slice(m.index + m[0].length))) return;
    found.set(who.toLowerCase(), { value: { who, state }, quote: quoteAt(text, m.index, m.index + m[0].length) });
  };
  for (const m of text.matchAll(ASKED_RE)) add(m, 'asked');
  for (const m of text.matchAll(APPROVED_RE)) add(m, 'approved');
  if (found.size > 1) return { unclear: 'more than one approver is mentioned' };
  return [...found.values()][0] ?? null;
}

const READERS = { amount: amountIn, vendor: vendorIn, vendorStatus: vendorStatusIn, category: categoryIn, approverMention: approverIn };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/*
  The first place that states a fact plainly wins: summary, then description, then comments. `known` lists facts
  a field or a labelled line already gave. A place that is unclear stops the search, and so does a later comment
  that gives a changed amount. Returns { facts: { name: { value, from, quote } }, unclear: { name: reason } }.
*/
export function readIssueText({ summary = '', description = '', comments = [] }, known = new Set()) {
  const facts = {};
  const unclear = {};
  // Labelled lines are read elsewhere; here they would be read a second time.
  const prose = plain(description).split('\n').filter((line) => !/^\s*[\p{L} ]{3,20}\s*:\s*\S.{0,60}$/u.test(line) || /^\s*(?:total|cost|price|quote|supplier)\s*:/iu.test(line)).join('\n');
  for (const [name, read] of Object.entries(READERS)) {
    if (known.has(name)) continue;
    const said = [];
    for (const comment of comments) {
      const got = read(comment);
      if (got) said.push(got);
    }
    const written = read(summary);
    const place = written && !(written.unclear && name !== 'amount') ? ['summary', written] : [null, null];
    const body = place[0] ? null : read(prose);
    let [from, got] = place[0] ? place : body ? ['description', body] : [null, null];
    if (!got && said.length) {
      const clear = said.filter((s) => s.value);
      if (clear.length !== said.length || clear.some((s) => !same(s.value, clear[0].value))) got = { unclear: said.find((s) => s.unclear)?.unclear ?? 'the comments disagree' };
      else got = clear[0];
      from = 'comment';
    } else if (name === 'amount' && got?.value && said.some((s) => s.revised && s.value && !same(s.value, got.value))) {
      got = { unclear: 'a comment gives a changed amount' };
    }
    if (got?.value) facts[name] = { value: got.value, from, quote: got.quote };
    else if (got?.unclear) unclear[name] = got.unclear;
  }
  return { facts, unclear };
}
