// Reads long policy sentences the sentence reader refuses, as duties kept in their own words. Pure and browser-safe.
// It takes out what is plainly stated (amount, approver, quotes, tender, order, papers, ban, exception) and always
// keeps the whole sentence beside it. The result is a requirement: it is shown, and it never decides a request.
// A sentence that turns, waives or doubts an approval or a limit is left unread.
import { DUTY, NOT_A_RULE_MESSAGE, Refusal, amountCondition, amountWords, blankBody, findAmounts, liftedLimit } from './sentence-reader.js';

const refuse = (reason, code) => { throw new Refusal(reason, code); };
const W = (source, flags = 'iu') => new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${source})(?![\p{L}\p{N}])`, flags);

// ---------- what is left alone ----------

// Definitions, pointers, contact details and explanations.
const NOT_A_RULE = [
  W(String.raw`is defined as|are defined as|means|refers to|can be found|please contact|if you have any|questions|for (?:further|more) (?:information|assistance|guidance)|is designed to|are designed to|purpose of this|intended to|disciplinary|construed|deemed|jurisdiction|indemni\w+|policy\s+(?:should|shall|must)|public\s+bodies|(?:seller|buyer|bidder|tenderer)s?\s+(?:shall|must|should|may)|may result in|will result in|can result in|may lead to|expected to|(?:may|can)\s+require`),
  /^for example/iu,
  /^[^.]{0,80}\bis (?:a|an|the)(?! (?:minimum|maximum))\s/iu,
  /^(?:This|These|It|They|He|She)\s/u,
  // How a value is worked out or an offer is judged, and general responsibility for one's own papers.
  // Pointers to where more is written, a body that keeps its own rules in order, and aims that name no act.
  W(String.raw`(?:should|may|can|must|shall)\s+(?:also\s+)?(?:be\s+(?:consulted|referred\s+to|read\s+(?:with|alongside|in\s+conjunction))|refer\s+to|consult)|(?:adopt|establish)\s+(?:\p{L}+\s+)?(?:policies|procedures|a\s+policy)|(?:must|shall|should)\s+be\s+(?:both\s+|fully\s+)?(?:achieved|necessary|appropriate|proportionate|fair|transparent|open)`),
  W(String.raw`(?:value|values|thresholds?|cost|price|limits?)\s+(?:[\p{L}-]+\s+){0,6}?(?:must|shall|should|will|are\s+to|is\s+to)\s+(?:be\s+(?:applied|calculated|determined|based|inclusive|evaluated)|include|encompass)|be\s+(?:evaluated|judged|scored|assessed)|responsible\s+for\s+(?:his|her|their)\s+(?:or\s+(?:his|her)\s+)?own`),
];
const HYPOTHETICAL = W('could|might|would|ought');
// Words that turn an approval or a limit around, or make it hold only now and then.
const TURNS = W(String.raw`usually|generally|normally|typically|rarely|seldom|sometimes|often|occasionally|mostly|half|majority|besides|outside|instead|rather than|exempt\w*|waiv\w*|no longer|until|till|last|formerly|previously|proposal to|proposal that|rejected|otherwise|refunds?|budgets? (?:over|of|above|under)|budgets? for|earning|revenues?|salar\w*|turnover|savings?|increases?|worth|shipping|before tax`);
const VAGUE = W('reasonabl[ey]|significant(?:ly)?|substantial(?:ly)?|large|small|major|minor|expensive|approximately|approx|around|about|roughly|some');
// Purchasing words: a duty about something else is not a spending rule.
const TOPIC = W(String.raw`purchas\w*|procure\w*|procuring|orders?|requisitions?|quot(?:e|es|ation|ations)|bid(?:s|ding)?|tender(?:s|ing)?|spend(?:ing)?|expenditures?|expenses?|costs?|invoices?|p?-?cards?|contracts?|suppliers?|vendors?|reimburs\w*|receipts?|payments?|travel|lodging|goods|solicitations?|proposals?|exceptions?`);
const DRAFT_WORDS = 13;
const APPROVES = W(String.raw`approv\w*|sign[ -]?offs?|review`);
const MODAL_NOT = String.raw`(?:must|shall|should|will|may|can|do|does|is|are|need)\s*(?:not|never)|cannot|can['’]t|don['’]t|mustn['’]t`;
const WAIVES = W(String.raw`(?:(?:${MODAL_NOT}|no longer)\s+(?:be\s+)?(?:required?s?|needed|need|necessary|subject)|no\s+(?:\p{L}+\s+){0,5}(?:is|are|be)?\s*(?:required|needed|necessary)|not\s+(?:required|needed|necessary)|no\s+(?:\p{L}+\s+){1,5}?needs?\s+to\s+be|never\s+(?:needs?|requires?))`);
const UNBANS = W(String.raw`not\s+(?:strictly\s+)?(?:prohibited|forbidden|banned|limited|restricted)|auto(?:matically)?[ -]?approved`);

// ---------- who ----------

const ROLE = `officers?|directors?|managers?|leads?|heads?|administrators?|partners?|controllers?|comptroller|counsel|owners?|chair(?:man|person)?|presidents?|supervisors?|principals?|treasurers?|architect|accountants?|buyers?|boards?|committees?|council|cabinet|trustees?|members?|deans?|provosts?|chancellors?|bursar|registrar|secretary|holders?|officials?|signator(?:y|ies)|departments?|office|coordinators?|superintendents?|mayor|governors|commission(?:ers?)?|signers?|foundation|college|university|institute|company|agency|trust|society|association|attorney|agents?|executives?|cardholders?|authority|approvers?|governing body|clerk|engineer|team|services|designee|delegate|staff|chiefs?|regents|legislature|division`;
const ROLE_RE = new RegExp(`^(?:${ROLE})$`, 'iu');
const SHORT_ROLE = /^(?:c\p{L}{1,3}o|finance|legal|procurement|purchasing|hr|it|cfo|ceo|coo|cto|cio|ciso|cpo|cro|cfoo|vp|vps|slt|smt|smc|pi|md|cao|cma|gsa|csbo|sbo|lgb|dof|payables|trustees)$/iu;
const BEFORE_ROLE = new Set(`department departmental line budget general deputy assistant associate senior executive managing vice lead elected appointed designated appropriate applicable relevant respective authorised authorized direct immediate next chief finance financial purchasing procurement project program programme grant grants unit division section cost centre center city town county district school college university state contracts contract contracting facilities accounts audit business operations operating governing full entire whole two one three all supervising requesting approving area building site regional delegated`.split(' '));
const JOINER = /^(?:and|or|&|of|for|the|a|an|its|their|his|her|\/)$/iu;
const NEVER_ROLE = new Set(`prior written purchase order orders form section policy procedure procedures purchases quotes quote bids bid must shall should will may the this before`.split(' '));

/* A role or a list of roles at the start of `text`: { names, mode, length } or null. */
export function whoAt(text) {
  const tokens = [...text.matchAll(/\s*([\p{L}][\p{L}\p{N}’'.&-]*|[&/,()])/guy)];
  let at = 0;
  const parts = [];
  let part = [];
  let end = 0;
  let depth = 0;
  for (const m of tokens) {
    const word = m[1];
    if (word === '(') { depth++; at = m.index + m[0].length; continue; }
    if (word === ')') { depth = 0; at = m.index + m[0].length; if (part.length) end = at; continue; }
    if (depth) { at = m.index + m[0].length; continue; }
    const plain = word.replace(/['’]s$|['’]$/u, '').replace(/\.$/, '');
    const lower = plain.toLowerCase();
    const possessive = /['’]s?$/u.test(word);
    const role = ROLE_RE.test(plain) || SHORT_ROLE.test(plain);
    const named = role || BEFORE_ROLE.has(lower) || (/^\p{Lu}/u.test(plain) && !NEVER_ROLE.has(lower));
    if (named) {
      part.push({ word: plain, role, start: m.index + m[0].indexOf(word), end: m.index + m[0].indexOf(word) + plain.length });
      end = m.index + m[0].length;
      at = end;
      if (possessive && role && !/^\s*(?:\p{Lu}|office|designee|delegate|supervisor|manager|director|board|council|head)/u.test(text.slice(end))) break;
      if (/\.$/.test(word)) break;
      continue;
    }
    if (word === ',' || JOINER.test(word)) {
      const list = word === ',' || /^(?:and|or|&|\/)$/iu.test(word);
      part.push({ word, join: true, list, start: m.index, end: m.index + m[0].length });
      at = m.index + m[0].length;
      continue;
    }
    break;
  }
  while (part.length && part.at(-1).join) part.pop();
  while (part.length && part[0].join && !part[0].list) part.shift();
  if (!part.length || !part.some((p) => p.role)) return null;
  if (part[0].join) return null;
  // Split at "and", "or" and commas, but only where both sides name a role of their own.
  let current = [];
  const joins = [];
  for (let i = 0; i < part.length; i++) {
    const p = part[i];
    if (p.list && current.some((x) => x.role)) {
      let j = i;
      while (part[j]?.join) j++;
      const next = [];
      for (let k = j; k < part.length && !part[k].list; k++) next.push(part[k]);
      if (next.some((x) => x.role)) {
        parts.push(current);
        joins.push(...part.slice(i, j).filter((x) => x.list).map((x) => x.word.toLowerCase()));
        current = [];
        i = j - 1;
        continue;
      }
    }
    current.push(p);
  }
  parts.push(current);
  const names = parts.map((list) => {
    const inner = [...list];
    while (inner[0]?.join) inner.shift();
    while (inner.at(-1)?.join) inner.pop();
    return text.slice(inner[0].start, inner.at(-1).end).replace(/\s+/g, ' ').trim();
  }).filter(Boolean);
  if (joins.includes('or') && joins.some((j) => j === 'and' || j === '&')) return { names: [names.join(' / ')], mode: 'all', length: end, mixed: true };
  if (names.some((n) => n.split(' ').length > 9 || /^\p{Lu}{4,}\s\p{Lu}{4,}/u.test(n))) return null;
  return { names, mode: joins.includes('or') || joins.includes('/') ? 'any' : 'all', length: end };
}

/* The role that ends where `text` ends, as in "the superintendent's" + "approval". */
function whoBefore(text) {
  const words = [...text.matchAll(/[\p{L}][\p{L}\p{N}’'.&-]*|[,/&()]/gu)];
  for (let i = Math.max(0, words.length - 9); i < words.length; i++) {
    const start = words[i].index;
    if (JOINER.test(words[i][0]) && !/^(?:the|a|an|their|its)$/iu.test(words[i][0])) continue;
    const found = whoAt(text.slice(start));
    if (found && !text.slice(start + found.length).trim()) return found;
  }
  return null;
}

// ---------- what ----------

const NUMBER = { a: 1, an: 1, single: 1, one: 1, two: 2, three: 3, four: 4, five: 5 };
const COUNT = String.raw`(?<count>one|two|three|four|five|a single|a|\d{1,2})(?:\s*\(\s*(?:\d{1,2}|one|two|three|four|five)\s*\))?`;
const ADJ = String.raw`(?:(?:or more|separate|written|verbal|competitive|competing|informal|formal|valid|oral|telephone|phone|independent|price|comparable|documented|bona fide|current|different|itemi[sz]ed|signed|sealed|electronic|firm|and|or|/|,)\s*,?\s*)*`;
const QUOTES = new RegExp(String.raw`(?<![\p{L}\p{N}-])(?:${COUNT}\s+)?${ADJ}(?:bids?\s*(?:/|or|and)\s*)?(?:quotes?|quotations?|price\s+comparisons|estimates)(?![\p{L}])`, 'giu');
const PLAIN_COUNT = new RegExp(String.raw`(?<![\p{L}\p{N}-])${COUNT}\s+${ADJ}(?:bids|proposals|offers)(?![\p{L}])`, 'giu');
const BID = W(String.raw`(?:competitive(?:ly)?|formal|sealed|public(?:ly)?|open)\s+(?:(?:sealed|written|formal|public|competitive)\s+)*(?:bid(?:s|ding)?|tender(?:s|ing|ed)?|solicitations?|procurement|process|selection|proposals?|advertis\w+)(?:\s+process)?|(?:a|the|to|formal|full)\s+(?:formal\s+)?(?:tender|bid|bidding|tendering|solicitation|RFP|ITT)(?:\s+(?:process|exercise|procedure))?|tendered|put out to (?:tender|bid)|go(?:es)? (?:out )?to (?:tender|bid)|requests? for (?:proposals?|tenders?|bids?)|invitations? (?:to|for) (?:tenders?|bids?)|RFPs?|ITTs?|IFBs?|competitively|advertised|(?:tender|bidding|tendering|bid) (?:process|procedures?|exercise)|sealed bids|bids`);
const ORDER = W(String.raw`(?:approved\s+|official\s+|valid\s+|written\s+|electronic\s+)?(?:purchase\s+orders?|purchase\s+requisitions?|requisitions?|official\s+orders?|POs?)`, 'u');
const ORDER_I = new RegExp(ORDER.source, 'iu');
const CONTRACT = W(String.raw`(?:a|an|the)?\s*(?:written|signed|formal|fully executed)\s+(?:contracts?|agreements?)`);
const PAPERS = W(String.raw`(?:written\s+)?copies|(?:hard|written)\s+copy|documentation|documents?|receipts?|invoices?|justifications?|statements?|business\s+cases?|forms?|reports?|records?|logs?|evidence|explanations?|specifications?|proof|certificates?|paperwork|memo(?:randum)?|reasons?|reconciliations?|voucher|vouchers|packing slips?|W-?9s?|checklist|rationale`);
const PAPER_VERB = String.raw`document(?:ed)?|record(?:ed)?|logged|log|itemi[sz]ed|retain(?:ed)?|listed|filed|file|kept|scanned|uploaded`;
const APPROVAL = String.raw`(?:pre-?)?(?:approvals?|authori[sz]ations?|sign[ -]?offs?|consent|permission|agreement(?=\s+(?:of|from|by)))(?!\s+(?:forms?|levels?|limits?|matrix|requests?|process|procedures?))`;
const APPROVED = String.raw`(?:pre-?|counter-?)?(?:approved|granted|accepted|authori[sz]ed|sanctioned|signed(?:\s+off|(?!\s+out))|agreed|ratified|countersigned|awarded)`;
const MUST = String.raw`(?:must|shall|should|will|needs?\s+to|(?:is|are)\s+to|has\s+to|have\s+to|(?:is|are|(?:will|shall|must)\s+be)\s+required\s+to)`;
const BAN = W(String.raw`(?:strictly\s+|expressly\s+|also\s+)?(?:prohibited|forbidden|banned|unallowable|disallowed)|(?:is|are|be)\s+not\s+(?:\p{L}+\s+)?(?:permitted|allowed|allowable|authori[sz]ed|reimbursable|acceptable|eligible|to\s+be)|(?:must|shall|should|may|can)\s+(?:not|never)|will\s+(?:not|never)\s+(?:be\s+(?:accepted|reimbursed|paid|approved|permitted|allowed|processed|used|honou?red)|reimburse|pay|accept|approve|authori[sz]e|process|enter|be\s+responsible)|cannot|no\s+one\s+(?:may|shall|should|must|can)|no\s+(?:\p{L}+\s+)?(?:employees?|persons?|individuals?|staff|officers?|cardholders?|members?|officials?)\s+[^,;]{1,90}?\s(?:may|shall|should|must|can|will)|under\s+no\s+circumstances?|never|no\s+(?:\p{L}+\s+){1,5}?(?:may|shall|should|must|can|will|is\s+to|are\s+to)|in\s+no\s+(?:instance|event|case)|(?:is|are)\s+(?:un)?authori[sz]ed\s+only`);
const ONLY = W(String.raw`(?:may|shall|must|can|should|will)\s+only|only\s+(?:be|to|if|when|for|by|the|authori[sz]ed|employees|those)|(?:is|are)\s+(?:limited|restricted)\s+to|be\s+(?:limited|restricted)\s+to|(?:must|shall|should|may|can)\s+[^,;]{0,40}?\s+only|solely`);
const STRONG = W(String.raw`must|shall|require[sd]?(?!\s+by(?!\s+the\s+end))|(?:is|are)\s+(?:mandatory|responsible\s+for|subject\s+to|needed|necessary|to\s+be)|needs?\s+to|(?:has|have)\s+to|should|mandatory|obligated`);
const PLAIN = W(String.raw`must|shall|mandatory|obligated|needs?\s+to|(?:has|have)\s+to|(?:is|are)\s+(?:required\s+to|responsible\s+for|to\s+be)`);
const ALLOW = W(String.raw`(?:may|can)\s+(?:be\s+(?:used|made|purchased|authori[sz]ed|awarded|waived|solicited|reimbursed|paid|charged|issued|obtained|approved|granted|accepted|requested)|approve|authori[sz]e|waive|delegate|use|purchase|request|grant|award|claim|make|obtain|solicit|enter)|(?:is|are)\s+(?:also\s+)?(?:authori[sz]ed|permitted|allowed|delegated|empowered)\s+to|(?:is|are)\s+(?:permitted|allowed|allowable|reimbursable)|(?:has|have)\s+(?:the\s+)?(?:delegated\s+)?(?:authority|discretion)`);
// "will" says what is required only beside one of these; alone it often describes what an office does.
const WILL_DUTY = W(String.raw`(?:will|are|is)\s+(?:be\s+)?(?:(?:${APPROVED})|required|subject\s+to|reviewed|obtained|submitted|documented|used|supported)|will\s+(?:require|need|follow)|(?:quotes|quotations|bids)\s+(?:are|is|will\s+be)\s+obtained|for\s+(?:a\s+|final\s+)?(?:vote|approval)`);

const unique = (list) => [...new Set(list)];

/* Splits off "unless ..." and "except ..." parts. They stay in the kept sentence and are shown as exceptions. */
const EXCEPT = /(?<![\p{L}])(?:unless|except(?:\s+(?:for|in|when|where|as|that|if))?|excluding|other\s+than|with\s+the\s+exception\s+of|save\s+(?:for|where))(?![\p{L}])[^,;]*/giu;

/* Every approval asked for: { who, how }. `who` null means none is named; a name that cannot be read refuses. */
function approvalsIn(text) {
  const found = [];
  const take = (re, read) => { for (const m of text.matchAll(re)) read(m); };
  const after = (m, extra = 0) => text.slice(m.index + m[0].length + extra);
  take(new RegExp(String.raw`(?<![\p{L}-])(?:(?<review>reviewed|checked|verified)\s*(?:,|and|/|&)\s+)?${APPROVED}(?:\s*(?:,|and|/|&)\s+(?:${APPROVED}|dated|completed|submitted))*(?:\s+(?:in\s+advance|in\s+writing|for\s+payment|before\s+[^,]{1,40}?|prior\s+to\s+[^,]{1,60}?))*\s*,?\s+by\s+`, 'giu'), (m) => {
    // "approved by" inside "a format approved by purchasing" describes a thing; it asks for nothing.
    const before = text.slice(0, m.index);
    const asked = new RegExp(String.raw`(?:${MUST}|may|can|(?:is|are))\s+(?:(?:only|also|first|then|always|initially|formally)\s+)*(?:be\s+)?(?:[\p{L}-]+(?:\s+\p{L}+){0,2}\s*(?:,|and|&)\s+)?(?:be\s+)?$`, 'iu').test(before)
      || (new RegExp(MUST, 'iu').test(before) && /(?:and|or|,)\s+(?:(?:then|be|\p{L}+ly)\s+)*$/iu.test(before))
      || new RegExp(String.raw`(?:completed|initiated|submitted|signed|reviewed)[^.]{0,40}(?:and|,)\s+$`, 'iu').test(before);
    if (!asked) return;
    const who = whoAt(after(m));
    if (!who) refuse('The approver named after "by" is not a role this reader knows.');
    // "staff with the right level of authority", "Head of Purchase": the name goes on past what was read.
    if (/^\s*(?:with|having|of\s+(?:the\s+)?\p{Lu})/u.test(after(m, who.length))) refuse('The name of this approver was read only in part.');
    found.push({ who, at: m.index });
  });
  take(new RegExp(String.raw`(?<![\p{L}-])${APPROVAL}\s+(?:(?:in\s+writing|in\s+advance|is|are|must|shall|be|obtained|required|needed|should)\s+)*(?:from|by|of)\s+`, 'giu'), (m) => {
    const who = whoAt(after(m));
    // "authorisation of office costs" names what is approved, not who approves it.
    const thing = who && /of\s+$/iu.test(m[0]) && /^\s*\p{Ll}/u.test(after(m, who.length)) && !/^\s*(?:is|are|must|shall|should|will|may|before|prior|for|in|and|or|to|if|when|where|at|on|by|has|having|who|as|with|under|unless|except|upon|after|over)(?![\p{L}])/iu.test(after(m, who.length));
    if (who && !thing) found.push({ who, at: m.index });
    else if (/(?:from|by)\s+$/iu.test(m[0])) refuse('The approver named after "approval" is not a role this reader knows.');
  });
  take(new RegExp(String.raw`\s+(?:(?:prior|written|advance|advanced|express|explicit|formal|final|signed|documented|direct)\s*,?\s+(?:and\s+)?)*${APPROVAL}(?![\p{L}])`, 'giu'), (m) => {
    const who = whoBefore(text.slice(0, m.index));
    // "bids by the department and Council approval": the first name goes with "by".
    const start = who ? text.slice(0, m.index).lastIndexOf(who.names[0]) : 0;
    if (who?.names.length > 1 && who.mode === 'all' && /(?<![\p{L}])by\s+(?:the\s+)?$/iu.test(text.slice(0, start))) who.names = who.names.slice(-1);
    if (who && !new RegExp(String.raw`(?<![\p{L}])(?:from|to)\s+(?:the\s+)?$`, 'iu').test(text.slice(0, m.index))) found.push({ who, at: m.index });
  });
  take(new RegExp(String.raw`(?:${MUST}|is|are)\s+(?:be\s+)?(?:first\s+)?reviewed\s+by\s+`, 'giu'), (m) => {
    const who = whoAt(after(m));
    if (who) found.push({ who, at: m.index, review: true });
  });
  // "present the summary to the board for vote", "submit it to the City Council for approval"
  take(/(?<![\p{L}])(?:to|before|through|via)\s+(?=\S)/giu, (m) => {
    const who = whoAt(after(m));
    if (who && /^\s*(?:in\s+[^,;]{1,30}?\s+)?for\s+(?:a\s+|its\s+|their\s+|final\s+|formal\s+|prior\s+)*(?:vote|approval|authori[sz]ation|ratification)(?![\p{L}])/iu.test(after(m, who.length))) found.push({ who, at: m.index });
  });
  // "The Board shall approve ..."
  take(new RegExp(String.raw`(?<![\p{L}])(?:${MUST}|may|can|(?:is|are)\s+(?:authori[sz]ed|permitted|responsible)\s+(?:to|for)|(?:has|have)\s+(?:the\s+)?authority\s+to)\s+(?:(?:also|then|first|only|review\s+and|reviewing\s+and)\s+)*(?:approv(?:e|ing)|authori[sz](?:e|ing)|sign\s+off|ratify)(?![\p{L}])`, 'giu'), (m) => {
    const who = whoBefore(text.slice(0, m.index).replace(/^.*[,;:]\s+(?=[^,;:]*$)/su, ''));
    if (!who) refuse('Who approves here was not understood.');
    found.push({ who, at: m.index });
  });
  // "the administrator having authority for the account, the Director and the President": the list goes on.
  for (const { who, at } of found) {
    const rest = text.slice(text.indexOf(who.names.at(-1), at) + who.names.at(-1).length);
    const more = /^\s+(?:having|with|who|whose|responsible|in\s+charge|for|of)\s[^;]*?(?:,|(?<![\p{L}])(?:and|or))\s+(?:by\s+)?(?=(?:the\s+)?\p{Lu})/u.exec(rest);
    if (more && whoAt(rest.slice(more[0].length))) refuse('Another approver may be named later in this sentence.');
  }
  return found;
}

function quotesIn(text) {
  const list = [];
  const numberOf = (m) => {
    const w = m.groups.count?.toLowerCase().replace('a single', 'single');
    return w ? NUMBER[w] ?? Number(w) : null;
  };
  for (const re of [QUOTES, PLAIN_COUNT]) {
    for (const m of text.matchAll(re)) list.push({ count: numberOf(m), at: m.index, end: m.index + m[0].length, text: m[0] });
  }
  return list.sort((a, b) => a.at - b.at);
}

/* The part of the sentence that says what must happen: opening conditions and purposes are set aside. */
function mainPart(text) {
  let main = text.replace(/\((?!s\))[^()]*\)/gu, (m) => ' '.repeat(m.length));
  const should = /^should(?![\p{L}])[^,]*,/iu.exec(main);
  if (should) main = `${' '.repeat(should[0].length)}${main.slice(should[0].length)}`;
  const opening = /^(?:if|where|when|whenever|once|in\s+(?:the\s+)?(?:event|case|cases|order|so\s+far)|for|prior\s+to|before|after|upon|depending|regardless|while|although|should|with|under|as|by|on|due\s+to|to)(?![\p{L}])/iu;
  if (opening.test(main) && !/^(?:in\s+no|under\s+no)/iu.test(main)) {
    let depth = 0;
    let cut = -1;
    for (let i = 0; i < main.length; i++) {
      if (main[i] === '(') depth++;
      else if (main[i] === ')') depth--;
      else if ((main[i] === ',' || main[i] === ':') && !depth && !/\d/.test(main[i + 1] ?? '')) {
        const rest = main.slice(i + 1);
        if (STRONG.test(rest) || BAN.test(rest) || ONLY.test(rest) || ALLOW.test(rest) || WILL_DUTY.test(rest)) cut = i + 1;
        if (cut > 0 && !/^\s*(?:and|or|including|such\s+as)(?![\p{L}])/iu.test(rest)) break;
      }
    }
    if (cut > 0) main = `${' '.repeat(cut)}${main.slice(cut)}`;
  }
  // A part is set aside only while something that must, may or must not happen is still left.
  const states = (t) => [STRONG, BAN, ONLY, ALLOW, WILL_DUTY, WAIVES].some((re) => re.test(t));
  const blank = (re) => {
    main = main.replace(re, (m, ...rest) => {
      const at = rest.findLast((x) => typeof x === 'number');
      return states(main.slice(0, at)) || states(main.slice(at + m.length)) ? ' '.repeat(m.length) : m;
    });
  };
  blank(EXCEPT);
  main = main.replace(/,\s*(?:which|who)(?![\p{L}])[^,;]*/giu, (m) => ' '.repeat(m.length));
  blank(/(?<![\p{L}])(?:prior\s+to|before|after|once|if|when|where|whenever|until|in\s+order\s+to|so\s+that|to\s+ensure|to\s+avoid|because|regardless\s+of|whether|in\s+accordance\s+with|according\s+to|pursuant\s+to|as\s+(?:defined|described|outlined|set\s+out|required))(?![\p{L}])[^,;]*/giu);
  return main;
}

export function readDuty(raw, before) {
  try {
    return { body: read(raw) };
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    return before.code === 'NOT_A_RULE' ? before : { reason: error.code === 'NOT_A_RULE' ? error.reason : before.reason, code: error.code };
  }
}

function read(raw) {
  if (raw.length > 700) refuse('This sentence is too long to read safely.');
  const original = raw.replace(/[\s.!;:]+$/u, '');
  if (/(?<![\p{L}\d.,$€£])\d+(?:\.\d+)?\s*(?:%|percent)/iu.test(raw) && /approv/iu.test(raw)) refuse('A share or percentage here was not understood.');
  if (/\?$/u.test(raw.trim()) || raw.trim().split(/\s+/).length < 5) refuse(NOT_A_RULE_MESSAGE, 'NOT_A_RULE');
  // A short label in front, such as "Obtain Best Value:", names the topic.
  const text = original.replace(/^(?:NOTE|[\p{Lu}][\p{L}/&’' -]{2,50}):\s+(?=\p{Lu})/u, (m) => (/(?<![\p{L}])(?:must|shall|for|if|when)(?![\p{L}])/iu.test(m) ? m : ' '.repeat(m.length)));
  if (NOT_A_RULE.some((re) => re.test(text.trim()))) refuse(NOT_A_RULE_MESSAGE, 'NOT_A_RULE');
  if (HYPOTHETICAL.test(text)) refuse('"Could", "might", "would" and "ought" do not say what is required.');

  if (!TOPIC.test(text)) refuse(NOT_A_RULE_MESSAGE, 'NOT_A_RULE');
  if (UNBANS.test(text)) refuse('What is allowed here was not understood.');

  const main = mainPart(text);
  const amounts = amountsOf(original);
  const without = /(?<![\p{L}])without\s+[^,;]*/iu.exec(text);
  const waives = WAIVES.test(main);
  const ban = !waives && BAN.test(main);
  // "No order may be placed without X" and "without X, nothing is paid" ask for X.
  const needed = ban && without ? ` ${without[0].replace(/^without/iu, 'requires')}` : '';
  const clauses = ban && !needed ? main.split(/(?:,?\s+(?:and|but)|[,;])\s+(?=[^,;]{0,80}?(?<![\p{L}])(?:must|shall|should|may|cannot|(?:is|are)\s+(?:required|not))(?![\p{L}]))/iu) : [needed || main];
  const asks = clauses.filter((c) => needed || !BAN.test(c));
  const approvals = asks.flatMap(approvalsIn);
  const weighs = amounts.length > 0 || approvals.length > 0 || new RegExp(APPROVAL, 'iu').test(main);
  // A short sentence that asks for approval is meant to decide requests. It is reported so its author can reword it.
  if (original.split(/\s+/).length <= DRAFT_WORDS && (approvals.length || APPROVES.test(text))) refuse('Write it as one amount or kind of purchase and who approves it.');
  if (weighs && TURNS.test(text)) refuse('A word here changes when or how far this rule holds, which cannot be applied.');
  if (weighs && VAGUE.test(main)) refuse('A vague word such as "large" or "approximately" has no precise meaning.');
  if (waives && new RegExp(APPROVAL, 'iu').test(text)) refuse('A statement that approval is not required is not applied. Write which purchases need no approval, such as "Purchases under $100 need no approval".');
  if (amounts.length && ban && !needed) refuse('A ban with an amount was not resolved. Write it as which purchases are refused.');
  const exceptions = [...original.matchAll(EXCEPT)].map((m) => ({ text: m[0].trim(), start: m.index, end: m.index + m[0].trimEnd().length }));
  if (exceptions.length && !ban && (weighs || waives)) refuse('The "unless" or "except" part changes who decides, which cannot be resolved.');

  const actions = [];
  const add = (type, extra = {}) => { if (!actions.some((a) => a.type === type)) actions.push({ type, ...extra }); };
  if (waives) add('permission');
  else {
    if (ban && !needed) add('conduct');
    const seen = new Set();
    for (const { who, review } of approvals) {
      if (who.mixed) refuse('Approvers joined by both "and" and "or" cannot be read.');
      const names = who.names.map((n) => n.replace(/^(?:every|each|all|any)\s+/iu, ''));
      const key = names.join('|').toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      if (review) add('other', { text: `review by ${names.join(' and ')}` });
      else actions.push({ type: 'approval', approvers: names, ...(who.mode === 'any' && names.length > 1 && { mode: 'any' }) });
    }
    if (approvals.length && /(?<![\p{L}])(?:can|may|must|shall|should)\s+be\s+(?:chosen|selected)\s+by\s/iu.test(main)) add('other');
    for (const part of asks) {
      if (!actions.some((a) => a.type === 'approval') && UNNAMED_APPROVAL.test(part)) add('approval');
      if (needed || STRONG.test(part) || WILL_DUTY.test(part)) things(part, add);
    }
    // Nothing plainly stated may be lost: a named approval or a number of quotes that was not picked up stops the reading.
    const has = (type) => actions.some((a) => a.type === type);
    const rest = asks.join(' ');
    if (!has('approval') && !needed && NAMES_APPROVAL.test(rest)) refuse('An approval named in this sentence could not be attached.');
    if (actions.length && !has('quotes') && !ban && quotesIn(rest).some((q) => q.count > 1)) refuse('A number of quotes in this sentence could not be attached.');
    if (needed && !actions.length) add('conduct');
    if (!actions.length) {
      if (ONLY.test(main)) add('conduct');
      // A duty of no known kind is claimed only on plain words. "Should" and a bare "required" are left to a person.
      else if (PLAIN.test(main)) add('other');
      else if (STRONG.test(main)) refuse('It was not clear whether this sentence asks for something.');
      else if (ALLOW.test(main)) add('permission');
      else refuse(NOT_A_RULE_MESSAGE, 'NOT_A_RULE');
    }
  }

  const body = blankBody('requirement');
  body.verbatim = true;
  body.requires = actions.map((a) => ({ ...a, ...(['conduct', 'other', 'permission'].includes(a.type) && !a.text && { text: original }) }));
  if (amounts.length) {
    const [a] = amounts;
    body.conditions.amount = amountCondition(a);
    if (a.notes.length) body.notes = unique(a.notes);
    body.tokens = a.parts.map((part) => ({
      type: 'amount', value: part.value, start: part.numberStart, end: part.numberEnd, field: part.field,
      ...(a.currency !== 'USD' && { currency: a.currency }), ...(a.per && { per: a.per }),
    }));
  }
  body.exceptions = exceptions.map((x) => {
    const { conditions } = blankBody('requirement');
    return { conditions: { ...conditions, scopeText: [x.text] }, start: x.start, end: x.end };
  });
  if (liftedLimit(original, body)) refuse('"No more than ... without approval" asks for approval above the amount. Write it that way, such as "Hotels over £200 need Manager approval".');
  body.reading = readingOf(original, body);
  return body;
}

const NAMES_APPROVAL = W(String.raw`(?:approved|authori[sz]ed|ratified)\s+by|approvals?\s+(?:of|from|by)|for\s+(?:\p{L}+\s+)?approval|(?:review|checking|evaluation)\s+and\s+approval|,\s*(?:and\s+)?approved(?:\s+and|,)|approved\s+and\s+(?:submitted|sent|forwarded|returned)`);
const UNNAMED_APPROVAL = new RegExp(String.raw`(?<![\p{L}-])(?:(?:prior|advance|written|appropriate|proper)\s+)*${APPROVAL}(?![\p{L}])[^,;]{0,40}?(?:must|shall|should|is|are)\s+(?:be\s+)?(?:required|obtained|sought|received|needed|secured)|(?:require[sd]?|obtain|obtaining|secure|receive|seek|subject\s+to|need)\s+(?:\p{L}+\s+){0,3}?${APPROVAL}(?![\p{L}])|${MUST}\s+be\s+(?:\p{L}+\s+and\s+)?(?:pre-?)?(?:approved|authori[sz]ed)(?![\p{L}])`, 'iu');

/* The one amount of the sentence. The same figure written twice counts once. */
function amountsOf(original) {
  const plain = original.replace(/(?<![\p{L}])(?:\p{Lu}\p{L}+\s+){1,5}(?:Dollars|Pounds|Euros)\s+\((?=[$£€])/gu, (m) => ' '.repeat(m.length));
  const amounts = findAmounts(plain).filter((a, i, all) => !all.slice(0, i).some((b) => ['min', 'max', 'minInclusive', 'maxInclusive', 'currency'].every((k) => a[k] === b[k])));
  if (amounts.length > 1) refuse('Two amounts cannot be attached to the right parts of this sentence.');
  if (!amounts.length && WORDED_MONEY.test(original)) refuse('An amount written in words is not read. Write it in figures, such as $5,000.');
  if (!amounts.length && OTHER_MONEY.test(original)) refuse('Only US dollars, euros and pounds are read.');
  if (/(?![$€£])\p{Sc}/u.test(original) || /(?<![\p{L}])(?!US\$)\p{L}{1,3}\$/u.test(original)) refuse('Only US dollars, euros and pounds are read.');
  if (amounts.length && PERIOD.test(original)) refuse('A total over a period is not read from this wording.');
  return amounts;
}
const WORDED_MONEY = W(String.raw`(?:hundred|thousand|million|ten|fifty|twenty|thirty|forty|sixty|seventy|eighty|ninety)\s+(?:US\s+)?(?:dollars|pounds|euros)`);
// "R10 million", "CHF 5,000", "3 million": money this app does not read, so the sentence must not lose it silently.
const OTHER_MONEY = /(?<![\p{L}\p{N}])(?:(?:R|Rs\.?|ZAR|INR|CHF|SEK|NOK|DKK|kr\.?|PLN|CZK|HUF|JPY|CNY|SGD|HKD|KES|NGN|AED|SAR|EGP|BRL|MXN)\s?\d[\d,. ]*\d|\d[\d,.]*\s(?:thousand|million|billion))(?![\p{L}\p{N}])/u;
const PERIOD = W(String.raw`spend(?!ing\s+limit)|combined|weekly|daily|monthly|quarterly|yearly|annual|annually|(?:per|a|each|every)\s+(?:day|week|month|quarter|year|annum|night|person)`);

// What an obligation verb is applied to.
const GET = String.raw`(?:obtain|solicit|seek|request|secure|get|gather|submit|provide|attach|include|complete|retain|keep|maintain|furnish|present|prepare|issue|raise|create|use|utili[sz]e|enter|forward|receive|have|sign|return|show|upload|produce|conduct|undertake|follow|initiate|contain|file|collect|fill\s+out|turn\s+in|undergo|supply|demonstrate|make|send|write|document|record|log|bring|place|award|carry\s+out)`;
const DONE = String.raw`(?:obtained|solicited|sought|requested|secured|gathered|submitted|provided|attached|included|completed|retained|kept|maintained|furnished|presented|prepared|issued|raised|created|used|entered|forwarded|received|signed|returned|uploaded|produced|conducted|undertaken|followed|initiated|filed|collected|documented|recorded|logged|sent|made|supported|accompanied|supplied|invited|placed|awarded|carried\s+out|let|handled|procured|purchased|processed|advertised|published|required|needed|mandatory|necessary|put\s+out|scanned|available|on\s+file)`;

const RAISED = W('required|needed|mandatory|necessary|obtained|solicited|sought|requested|secured|gathered|invited|undertaken|conducted|followed|initiated|completed|issued|raised|created|used|received|advertised|put\\s+out|provided');
const ACTIVE = new RegExp(String.raw`(?:${MUST}(?:\s+(?:also|first|then|always|still))?\s+(?<verb>${GET})|require[sd]?(?:\s+(?:\p{L}+\s+){1,4}?to\s+(?<asked>${GET}))?(?!\s+to(?![\p{L}]))|(?:is|are)\s+subject\s+to|needs?(?!\s+to(?![\p{L}])))(?![\p{L}])`, 'giu');
const PASSIVE = new RegExp(String.raw`(?:${MUST}|is|are)\s+(?:(?:also|first|then|always|only|still)\s+)*(?:be\s+)?(?:(?:clearly|fully|promptly|properly|competitively|publicly)\s+)?(?<done>${DONE})(?:\s+and\s+(?<also>${DONE}))?(?![\p{L}])`, 'giu');
// The thing named first: "three quotes from vendors" is about quotes, "a request for the bid award" is about a request.
const head = (phrase) => phrase.replace(/(?<![\p{L}])(all|each|any|both)\s+of\s+/giu, '$1 ')
  .replace(/(requests?|invitations?|minimum|number|cop(?:y|ies)|set|list)\s+(?:for|to|of)\s+/giu, '$1_')
  .replace(/(?<![\p{L}])(?:for|of|on|from|to|with|along|by|that|which|who|in|at(?!\s+least)|under|over|above|as|via|through|using|it|totall?ing|valued)(?![\p{L}]).*$/isu, '')
  .replaceAll('_', ' for ');

/* Quotes, tender, purchase order, contract and papers that the sentence asks for. */
function things(main, add) {
  const zones = [];
  for (const m of main.matchAll(PASSIVE)) {
    const before = main.slice(0, m.index).replace(/^.*[,;:]\s+(?=[^,;:]*\p{L}[^,;:]*$)/su, '');
    const done = `${m.groups.done} ${m.groups.also ?? ''}`;
    const rest = main.slice(m.index + m[0].length);
    zones.push({ text: head(before), whole: before, raised: RAISED.test(done), advertised: /advertised|put\s+out/iu.test(done) || /competitively|publicly/iu.test(m[0]) });
    const means = (/(?:accompanied|supported|initiated|provided|required)/iu.test(done) ? /^\s*(?:by|with)\s+/iu : /^\s*(?:by|through|via|using|as\s+a\s+result\s+of|following|on\s+the\s+basis\s+of)\s+/iu).exec(rest);
    if (means) zones.push({ text: head(rest.slice(means[0].length)), raised: true });
  }
  for (const m of main.matchAll(ACTIVE)) {
    const rest = main.slice(m.index + m[0].length);
    const verb = m.groups.verb ?? m.groups.asked ?? '';
    zones.push({ text: head(rest), whole: rest, raised: !/^(?:attach|include|forward|present|return|show|send|sign|retain|keep|maintain|record|log|document)/iu.test(verb) });
    for (const also of rest.matchAll(new RegExp(String.raw`(?:,|and)\s+(?:then\s+|also\s+)?(?<verb>${GET})\s+(?=(?:a|an|the|all|at|\p{L}+)\s)`, 'giu'))) {
      zones.push({ text: head(rest.slice(also.index + also[0].length)), raised: !/^(?:attach|include|forward|present|return|show|send|sign|retain|keep|maintain|record|log|document)/iu.test(also.groups.verb) });
    }
  }
  const raised = zones.filter((z) => z.raised);
  const has = (re, list = zones) => list.some((z) => re.test(z.text));
  const counts = [];
  let quotes = false;
  for (const z of raised) {
    for (const q of quotesIn(z.text)) { quotes = true; if (q.count) counts.push(q.count); }
  }
  // "Quotes shall be sought from at least 3 contractors": the number stands beside the suppliers.
  const from = /(?<![\p{L}])from\s+(?:(?:at\s+least|a\s+minimum\s+of|no\s+fewer\s+than|not\s+less\s+than)\s+)?(two|three|four|five|\d)\s+(?:(?:\p{L}+\s+){0,3}?)(?:suppliers?|vendors?|contractors?|sources|firms|companies|providers|bidders)/iu.exec(main);
  if (quotes && !counts.length && from) counts.push(NUMBER[from[1].toLowerCase()] ?? Number(from[1]));
  if (new Set(counts).size > 1) refuse('Two different numbers of quotes cannot be told apart.');
  if (quotes) add('quotes', counts.length ? { count: counts[0] } : {});
  const tender = quotes ? W('tender\\w*|bidding|RFPs?|sealed\\s+bids?|solicitations?') : BID;
  if (has(tender, raised) || zones.some((z) => z.advertised)) add('competitive_bid');
  if (has(ORDER_I, raised)) add('purchase_order');
  if (has(CONTRACT, raised)) add('contract');
  const titled = /^\s*(?:(?:a|an|the)\s+)?(?:\p{Lu}[\p{L}-]*\s+(?:(?:of|for|to|and|or)\s+)?){1,6}[Ff]orms?(?![\p{L}])/u;
  if (has(PAPERS) || zones.some((z) => titled.test(z.whole ?? '')) || new RegExp(String.raw`(?:${MUST})\s+(?:be\s+)?(?:\p{L}+ly\s+)?(?:\p{L}+\s+and\s+)?(?:${PAPER_VERB})(?![\p{L}])`, 'iu').test(main)) add('documentation');
}

function readingOf(original, body) {
  const duties = unique(body.requires.map((r) => {
    if (r.type === 'approval') return r.approvers ? `approval from ${r.approvers.join(r.mode === 'any' ? ' or ' : ' and ')}` : 'an approval';
    if (r.type === 'conduct') return 'a limit on what is allowed';
    if (r.type === 'permission') return 'a permission';
    return DUTY[r.type]?.(r) ?? 'a duty';
  }));
  const about = body.conditions.amount ? `, for purchases ${amountWords(body.conditions.amount)}` : '';
  return `This sentence states ${duties.join(', and ')}${about}. It is kept in its own words, for a person to check, and decides no request: “${original}”.`;
}
