// Jira purchase requests, read as the signed-in user.
import { route } from '@forge/api';
import { httpHint, needsConsent, RESERVED_KEYS } from './http.js';
import { SAMPLE_ISSUES, SAMPLE_LABEL, SAMPLE_NOTICE, SAMPLE_PREFIX } from './sample-data.js';
import { readIssueText } from './issue-text.js';
import { canonicalJson, sha256 } from '../engine/receipt.js';
import { Q4_FINANCE_LEDGER, LEDGER_LABEL } from '../data/q4-finance-ledger.js';

export const MAX_RESULTS = 300;
// What counts as a purchase request: the preview's default search and the weekly record both use this.
const PURCHASE_LABELS = ['purchase-request', 'purchase'];
const PROJECT_WORD = 'purchas';
const TYPE_WORD = /purchase/i;
const LABEL_CLAUSE = `labels in (${PURCHASE_LABELS.map((l) => `"${l}"`).join(', ')})`;

export function isPurchaseRequest(fields = {}) {
  return (fields.labels ?? []).some((l) => PURCHASE_LABELS.includes(String(l).toLowerCase()))
    || [fields.project?.key, fields.project?.name].some((s) => String(s ?? '').toLowerCase().includes(PROJECT_WORD))
    || TYPE_WORD.test(fields.issuetype?.name ?? '');
}
const CATEGORIES = ['software', 'hardware', 'travel', 'events', 'contractors', 'gift_cards', 'office', 'training',
  'discounts', 'offsites', 'leave', 'access'];

// Documented mapping from a "Decision:" line, resolution name or status name to a past verdict.
// A bare "Approved" or "Done" does not say who approved, so it maps to nothing.
export const OUTCOME_NAMES = {
  'auto approved': 'AUTO_APPROVED', 'auto': 'AUTO_APPROVED',
  'finance approved': 'NEEDS_FINANCE', 'approved by finance': 'NEEDS_FINANCE', 'needs finance': 'NEEDS_FINANCE',
  'vp approved': 'NEEDS_VP', 'approved by vp': 'NEEDS_VP', 'needs vp': 'NEEDS_VP',
  'refused': 'REFUSED', 'rejected': 'REFUSED', 'declined': 'REFUSED'
};
const DECIDED_STATUSES = new Set([
  'auto approved', 'finance approved', 'approved by finance', 'vp approved', 'approved by vp',
  'refused', 'rejected', 'declined', 'approved', 'done'
]);

export class JiraError extends Error {
  constructor(message, status, code = 'JIRA_SEARCH_FAILED') {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
export const outcomeFor = (name) => OUTCOME_NAMES[norm(name)] ?? null;

export function adfToText(node) {
  if (typeof node === 'string') return node;
  if (!node || typeof node !== 'object') return '';
  if (node.type === 'text') return node.text || '';
  if (node.type === 'hardBreak') return '\n';
  const inner = (node.content || []).map(adfToText).join('');
  return ['paragraph', 'heading', 'codeBlock', 'tableRow'].includes(node.type) ? `${inner}\n` : inner;
}

export function parseAmount(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? { amount: value, currency: 'USD' } : null;
  const m = /^\s*(\$|€|£|USD|EUR|GBP)?\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?\s*(USD|EUR|GBP|CAD|AUD|INR)?\s*$/i.exec(String(value ?? ''));
  if (!m) return null;
  const symbols = { '$': 'USD', '€': 'EUR', '£': 'GBP' };
  const prefix = m[1] ? symbols[m[1]] || m[1].toUpperCase() : null;
  const suffix = m[4]?.toUpperCase() || null;
  return {
    amount: Number(m[2].replace(/,/g, '') + (m[3] || '')),
    currency: suffix && (!prefix || m[1] === '$') ? suffix : prefix || 'USD'
  };
}

// An amount written in the summary itself, e.g. "Quarterly vendor renewal — $25,000".
// Used only when neither the description nor a custom field states an amount, and only when
// the summary names exactly one distinct amount with a currency sign or code.
const SUMMARY_AMOUNT = /(?:[$€£]|(?<![A-Za-z])(?:USD|EUR|GBP)(?![A-Za-z]))\s?(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?(?![\d,])|(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?\s?(?:USD|EUR|GBP)(?![A-Za-z])/gi;
export function amountFromSummary(summary) {
  const found = new Map();
  for (const m of String(summary ?? '').matchAll(SUMMARY_AMOUNT)) {
    const whole = (m[1] ?? m[3] ?? '').replace(/,/g, '');
    const frac = m[2] ?? m[4] ?? '';
    if (!whole) continue;
    const value = Number(whole + frac);
    if (Number.isFinite(value)) found.set(value, m[0].trim());
  }
  if (found.size !== 1) return null;
  return parseAmount([...found.values()][0].replace(/^(USD|EUR|GBP)\s?/i, (x) => x).replace(/[$€£]\s/, (x) => x.trim()));
}

function fieldValue(v) {
  if (v == null) return null;
  if (Array.isArray(v)) return v.length === 1 ? fieldValue(v[0]) : null;
  if (typeof v === 'object') return v.type === 'doc' ? adfToText(v).trim() : fieldValue(v.value ?? v.name ?? null);
  return v;
}

const FIELD_NAMES = {
  'amount': 'amount', 'vendor': 'vendor', 'vendor status': 'vendor', 'category': 'category',
  'emergency': 'emergency', 'recurring': 'recurring', 'decision': 'decision',
  'discount': 'percent', 'discount percent': 'percent', 'days': 'days', 'leave days': 'days', 'attendees': 'attendees',
  'hours': 'hours', 'weeks': 'weeks', 'cadence': 'cadence', 'billing': 'cadence'
};

// Strict readings: anything else is malformed and leaves the fact unknown.
export function parsePercent(value) {
  const m = /^\s*(\d{1,3}(?:\.\d+)?)\s*(?:%|percent)?\s*$/i.exec(String(value ?? ''));
  return m && Number(m[1]) <= 100 ? Number(m[1]) : null;
}
export function parseDays(value) {
  const m = /^\s*(\d{1,4}(?:\.\d+)?)\s*(?:days?)?\s*$/i.exec(String(value ?? ''));
  return m ? Number(m[1]) : null;
}
export function parseAttendees(value) {
  const m = /^\s*(\d{1,6})\s*(?:people|attendees)?\s*$/i.exec(String(value ?? ''));
  return m && Number(m[1]) >= 1 ? Number(m[1]) : null;
}

export function parseHours(value) {
  const m = /^\s*(\d{1,5}(?:\.\d+)?)\s*(?:hours?|hrs?)?\s*$/i.exec(String(value ?? ''));
  return m ? Number(m[1]) : null;
}
// Weeks are carried as days.
export function parseWeeks(value) {
  const m = /^\s*(\d{1,3}(?:\.\d+)?)\s*(?:weeks?)?\s*$/i.exec(String(value ?? ''));
  return m ? Number(m[1]) * 7 : null;
}

const CADENCE_WORDS = {
  month: 'month', monthly: 'month', 'per month': 'month', year: 'year', yearly: 'year', annual: 'year', annually: 'year',
  'per year': 'year', 'one time': 'one-time', 'one off': 'one-time'
};
export const parseCadence = (value) => CADENCE_WORDS[norm(value)] ?? null;

// Beside an amount ("$50/month", "$600 a year", "$50 monthly"), or the words one-time and one-off.
// A word such as "monthly" describing something else ("Monthly report tool") states no cadence.
const AFTER_AMOUNT = /(?:[$€£]\s?|(?:USD|EUR|GBP)\s?)\d[\d,]*(?:\.\d+)?(?:\s?(?:USD|EUR|GBP))?\s*(\/\s?(?:month|mo|year|yr)|(?:per|a|an|each)\s+(?:month|year)|monthly|yearly|annually)(?![\p{L}])/giu;
export function cadenceFromSummary(summary) {
  const text = String(summary ?? '');
  const found = new Set([...text.matchAll(AFTER_AMOUNT)].map((m) => (/mo/i.test(m[1]) ? 'month' : 'year')));
  if (/(?<![\p{L}])one[- ](?:time|off)(?![\p{L}])/iu.test(text)) found.add('one-time');
  return found.size === 1 ? [...found][0] : null;
}

// A duration written in the summary; several different ones state nothing.
function durationFromSummary(summary, unit) {
  const re = new RegExp(`(?<![\\d.,$€£])(\\d{1,4}(?:\\.\\d+)?)[\\s-]?(?:${unit})(?![\\p{L}])`, 'giu');
  const found = new Set([...String(summary ?? '').matchAll(re)].map((m) => Number(m[1])));
  return found.size === 1 ? [...found][0] : null;
}

// An "Amount:" line may carry its cadence, as in "$50 per month".
const CADENCE_SUFFIX = /\s*(?:\/\s?(month|mo|year|yr)|(?:per|a|each)\s+(month|year)|(monthly|yearly|annually|one[- ](?:time|off)))\s*$/i;
function splitCadence(value) {
  const m = typeof value === 'string' ? CADENCE_SUFFIX.exec(value) : null;
  if (!m) return { value, cadence: null };
  const word = m[1] ?? m[2] ?? m[3];
  const cadence = /^mo/i.test(word) ? 'month' : /^(year|yr|annu)/i.test(word) ? 'year' : parseCadence(word);
  return { value: value.slice(0, m.index), cadence };
}

// All values offered for one fact, from description lines and name-matched custom fields.
function candidates(text, fields, fieldMap) {
  const out = {};
  for (const line of text.split('\n')) {
    const m = /^\s*(amount|vendor status|vendor|category|emergency|recurring|decision|discount percent|discount|leave days|days|attendees|hours|weeks|cadence|billing)\s*:\s*(.+?)\s*$/i.exec(line);
    if (m) (out[FIELD_NAMES[norm(m[1])]] ??= []).push(m[2]);
  }
  for (const [id, fact] of Object.entries(fieldMap)) {
    const v = fieldValue(fields[id]);
    const key = fact === 'vendorName' ? 'vendor' : fact;
    if (v !== null && v !== '') (out[key] ??= []).push(v);
  }
  return out;
}

// The vendor's name, only from an explicit "Vendor: X" line or a field called Vendor. Status words are not names.
const NOT_A_NAME = new Set(['approved', 'new', 'unverified', 'yes', 'no', 'none', 'n/a', 'na', 'tbd', 'unknown', '-']);
function vendorName(text, fields, fieldMap) {
  const offered = [...text.matchAll(/^[ \t]*vendor[ \t]*:[ \t]*(.+?)[ \t]*$/gim)].map((m) => m[1]);
  for (const [id, fact] of Object.entries(fieldMap)) {
    if (fact === 'vendorName') offered.push(fieldValue(fields[id]));
  }
  const names = new Map(offered.map((v) => String(v ?? '').trim())
    .filter((v) => v && v.length <= 100 && !NOT_A_NAME.has(v.toLowerCase()))
    .map((v) => [v.toLowerCase(), v]));
  return names.size === 1 ? [...names.values()][0] : null;
}

// One agreed value, or null when there is none or they disagree.
const single = (list, map) => {
  const values = new Set((list || []).map(map));
  return values.size === 1 ? [...values][0] : null;
};
const person = (u) => (u?.accountId ? { accountId: u.accountId, displayName: u.displayName || u.accountId } : null);
const yes = (v) => /^(yes|true)$/i.test(String(v).trim());

const ACCOUNT_ID = /^[a-zA-Z0-9:_-]{1,128}$/;
export const ISSUE_KEY = /^[A-Z][A-Z0-9_]{0,49}-\d{1,10}$/i;
export const PROJECT_KEY = /^[A-Z][A-Z0-9_]{0,49}$/i;

// The requester line counts only on issues carrying both sample marks; an ordinary issue keeps its reporter.
function sampleRequester(f, text) {
  if (!f.labels?.includes(SAMPLE_LABEL) || !String(f.summary).startsWith(SAMPLE_PREFIX)) return null;
  const ids = new Set([...text.matchAll(/^\s*requester account\s*:\s*(\S+)\s*$/gim)].map((m) => m[1]));
  const [id] = ids;
  return ids.size === 1 && ACCOUNT_ID.test(id) ? id : null;
}

// Comments limited to a role or group are left out: what they say could reach people who may not read them.
const openComments = (field) => (field?.comments ?? []).filter((c) => !c.visibility && c.jsdPublic !== false);
const commentTexts = (field) => openComments(field)
  .slice(-20).map((c) => adfToText(c.body).slice(0, 4000)).filter((t) => t.trim());

/* What a text says, for comparing it later: its words, and where its links, cards, files, mentions and dates point. Spacing does not count. */
export function substance(node) {
  const parts = [];
  const walk = (n) => {
    if (typeof n === 'string') { parts.push(n); return; }
    if (!n || typeof n !== 'object') return;
    const at = n.attrs ?? {};
    if (n.type === 'text') parts.push(n.text ?? '');
    for (const m of n.marks ?? []) if (m.type === 'link') parts.push(` <${m.attrs?.href ?? ''}> `);
    const target = at.url ?? at.timestamp ?? (['media', 'mention'].includes(n.type) ? at.id : null) ?? (['status', 'emoji'].includes(n.type) ? at.text ?? at.shortName : null);
    if (target != null) parts.push(` <${target}> `);
    (n.content ?? []).forEach(walk);
    if (n.type !== 'text') parts.push(' ');
  };
  walk(node);
  return parts.join('').normalize('NFC').replace(/\s+/g, ' ').trim();
}
/* The whole description and every comment open to all, so an approval stops counting when either is rewritten. */
export const contentDigest = (fields) => sha256(canonicalJson({
  description: substance(fields?.description), comments: openComments(fields?.comment).map((c) => substance(c.body)),
}));

// strict: for approvals. The requester is Jira's own reporter, whatever the text of the issue says.
export function mapIssue(issue, fieldMap = {}, { strict = false } = {}) {
  const f = issue?.fields || {};
  const description = adfToText(f.description);
  const assigned = strict ? null : sampleRequester(f, description);
  const requester = assigned ? { accountId: assigned, displayName: assigned } : person(f.reporter);
  if (!requester) return null;
  const facts = candidates(description, f, fieldMap);

  const amounts = facts.amount?.map(splitCadence);
  const money = single(amounts?.map((a) => a.value), (v) => JSON.stringify(parseAmount(v)));
  // Ordinary words are read only for facts that no field and no labelled line states.
  const vendor = vendorName(description, f, fieldMap);
  const stated = new Set([facts.amount && 'amount', vendor && 'vendor', facts.vendor && 'vendorStatus', facts.category && 'category'].filter(Boolean));
  const text = readIssueText({ summary: f.summary, description, comments: commentTexts(f.comment) }, stated);
  const said = (name) => text.facts[name]?.value ?? null;
  const parsed = (money ? JSON.parse(money) : null) ?? (facts.amount?.length ? null : said('amount'));
  // Added only when known, so a request without them is recorded exactly as before.
  // Days may be stated as days or as weeks; if both are given they must agree.
  const dayValues = [...(facts.days ?? []).map(parseDays), ...(facts.weeks ?? []).map(parseWeeks)];
  if (!dayValues.length) {
    const weeks = durationFromSummary(f.summary, 'weeks?');
    if (weeks !== null) dayValues.push(weeks * 7);
  }
  const cadences = [...(facts.cadence ?? []).map(parseCadence), ...(amounts ?? []).map((a) => a.cadence).filter(Boolean), ...(said('amount')?.cadence ? [said('amount').cadence] : [])];
  const extra = Object.fromEntries(Object.entries({
    percent: single(facts.percent, parsePercent),
    days: single(dayValues, (v) => v),
    hours: facts.hours ? single(facts.hours, parseHours) : durationFromSummary(f.summary, 'hours?|hrs?'),
    cadence: cadences.length ? single(cadences, (v) => v) : cadenceFromSummary(f.summary),
    attendees: single(facts.attendees, parseAttendees),
  }).filter(([, v]) => v !== null));
  const decision = (issue.changelog?.histories || [])
    .filter((h) => h.items?.some((i) => i.field === 'status' && DECIDED_STATUSES.has(norm(i.toString))))
    .sort((a, b) => Date.parse(a.created) - Date.parse(b.created))
    .at(-1);
  const createdAt = f.created ? new Date(f.created).toISOString() : null;
  const decidedAt = decision ? new Date(decision.created).toISOString() : null;

  const vendorStatus = facts.vendor ? single(facts.vendor, (v) => (['approved', 'new', 'unverified'].includes(norm(v)) ? norm(v) : null)) : said('vendorStatus');
  const category = facts.category ? single(facts.category, (v) => {
    const c = norm(v).replace(/ /g, '_');
    return CATEGORIES.includes(c) ? c : null;
  }) : said('category');
  const name = vendor ?? said('vendor');
  const known = { amount: parsed, vendor: name, vendorStatus, category, approverMention: said('approverMention') };
  const inField = (...ids) => Object.entries(fieldMap).some(([id, fact]) => ids.includes(fact) && fieldValue(f[id]) != null && fieldValue(f[id]) !== '');
  const fieldOf = { amount: ['amount'], vendor: ['vendorName'], vendorStatus: ['vendor', 'vendorName'], category: ['category'] };
  const factSources = Object.fromEntries(Object.entries(known).filter(([, v]) => v !== null).map(([fact]) => {
    const read = text.facts[fact];
    return [fact, read ? { from: read.from, quote: read.quote } : { from: inField(...fieldOf[fact]) ? 'field' : 'line' }];
  }));

  return {
    id: String(issue.id),
    key: issue.key,
    summary: f.summary || '',
    amount: parsed?.amount ?? null,
    currency: parsed?.currency ?? 'USD',
    ...extra,
    ...(name ? { vendor: name } : {}),
    requester,
    approver: person(decision?.author),
    teams: null,
    teamProvenance: 'UNKNOWN',
    vendorStatus,
    category,
    ...(known.approverMention ? { approverMention: known.approverMention } : {}),
    ...(Object.keys(factSources).length ? { factSources } : {}),
    ...(Object.keys(text.unclear).length ? { unclearFacts: text.unclear } : {}),
    recurring: single(facts.recurring, yes) === true,
    emergency: single(facts.emergency, yes) === true,
    createdAt,
    decidedAt,
    decisionHours: createdAt && decidedAt
      ? Math.round(((Date.parse(decidedAt) - Date.parse(createdAt)) / 3600000) * 100) / 100
      : null,
    previousOutcome: facts.decision
      ? single(facts.decision, outcomeFor)
      : outcomeFor(f.resolution?.name) ?? outcomeFor(f.status?.name),
    source: 'JIRA_LIVE',
    // Jira hides an issue with a security level from part of the project.
    ...(f.security ? { restricted: true } : {}),
    ...(f.labels?.includes(SAMPLE_LABEL) ? { sampleIssue: true } : {}),
    ...(assigned ? { requesterSource: 'SAMPLE_ASSIGNED' } : {})
  };
}

export function ledgerResult(extra = {}) {
  const requests = structuredClone(Q4_FINANCE_LEDGER);
  return { requests, source: 'DEMO_LEDGER', label: LEDGER_LABEL, fetched: 0, skipped: 0, truncated: false, ...extra };
}

export function createJiraAdapter({ requestJira, now = Date.now, budgetMs = 10000 }) {
  async function json(url, init) {
    const res = await requestJira(url, init);
    if (!res.ok) throw new JiraError(`Jira request failed with HTTP ${res.status}.${httpHint(res.status)}`, res.status);
    return res.json();
  }
  const get = (url) => json(url, { headers: { Accept: 'application/json' } });
  const send = (url, method, body) => requestJira(url, {
    method, headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  // Null for anything that fails, except a consent request, which Forge must see.
  const optional = async (promise) => {
    try { return await promise; } catch (err) {
      if (needsConsent(err)) throw err;
      return null;
    }
  };
  const fieldsFor = (fieldMap) => ['summary', 'description', 'reporter', 'created', 'status', 'resolution', 'labels', 'comment', 'security', ...Object.keys(fieldMap)];

  // Reads issues one by one, so it does not wait for the search index. Missing ones are null.
  async function getIssues(keys, fields) {
    return Promise.all(keys.map(async (key) => {
      const res = await requestJira(route`/rest/api/3/issue/${key}?fields=${fields.join(',')}&expand=changelog`, {
        headers: { Accept: 'application/json' }
      });
      if (res.status === 404) return null;
      if (!res.ok) throw new JiraError(`Jira request failed with HTTP ${res.status}.${httpHint(res.status)}`, res.status);
      return res.json();
    }));
  }

  // Sample requesters are stored as account ids; show their names.
  async function nameSampleRequesters(requests) {
    const sample = requests.filter((r) => r.requesterSource);
    if (!sample.length) return;
    const query = new URLSearchParams([...new Set(sample.map((r) => r.requester.accountId))].map((id) => ['accountId', id]));
    query.set('maxResults', '200');
    const page = await optional(get(route`/rest/api/3/user/bulk?${query}`));
    const names = new Map((page?.values || []).map((u) => [u.accountId, u.displayName]));
    for (const r of sample) r.requester.displayName = names.get(r.requester.accountId) || r.requester.displayName;
  }

  async function listProjects() {
    const page = await get(route`/rest/api/3/project/search?action=create&orderBy=name&maxResults=50`);
    return (page?.values || []).slice(0, 50).map(({ key, id, name }) => ({ key, id: String(id), name }));
  }

  let site = null;
  async function siteUrl() {
    const base = site ?? (await optional(get(route`/rest/api/3/serverInfo`)))?.baseUrl;
    site = typeof base === 'string' && /^https:\/\/[^\s]+$/.test(base) ? base.replace(/\/$/, '') : null;
    return site;
  }

  async function currentUserName() {
    const me = await optional(get(route`/rest/api/3/myself`));
    return me?.displayName || null;
  }

  // Fails closed: any error means no.
  async function canEditTeams(projectKey) {
    const has = async (url, name) => (await optional(get(url)))?.permissions?.[name]?.havePermission === true;
    if (await has(route`/rest/api/3/mypermissions?permissions=ADMINISTER`, 'ADMINISTER')) return true;
    if (typeof projectKey !== 'string' || !PROJECT_KEY.test(projectKey)) return false;
    return has(route`/rest/api/3/mypermissions?permissions=ADMINISTER_PROJECTS&projectKey=${projectKey}`, 'ADMINISTER_PROJECTS');
  }

  const failed = (message) => new JiraError(message, undefined, 'SAMPLE_FAILED');

  async function pickIssueType(projectKey) {
    const meta = await optional(get(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?maxResults=100`));
    const rank = (t) => (/^task$/i.test(t.name) ? 0 : t.hierarchyLevel > 0 ? 2 : 1);
    const types = (meta?.issueTypes || meta?.values || []).filter((t) => !t.subtask).sort((a, b) => rank(a) - rank(b));
    if (!types.length) throw failed('No issue type is available for you to create in this project.');
    const supplied = new Set(['project', 'issuetype', 'summary', 'description', 'labels', 'reporter']);
    const id = (x) => x.fieldId || x.key;
    const blockers = new Set();
    for (const type of types.slice(0, 5)) {
      const page = await optional(get(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes/${type.id}?maxResults=200`));
      const fields = page?.fields || page?.values;
      if (!fields) continue;
      const missing = fields.filter((x) => x.required && !x.hasDefaultValue && !supplied.has(id(x))).map((x) => x.name);
      for (const name of ['description', 'labels']) if (!fields.some((x) => id(x) === name)) missing.push(`${name} (not on the create screen)`);
      if (!missing.length) return type.id;
      missing.forEach((m) => blockers.add(m));
    }
    throw failed(blockers.size
      ? `Sample issues cannot be created in this project because of these fields: ${[...blockers].join(', ')}. Choose another project.`
      : 'The fields needed to create issues in this project could not be read.');
  }

  async function samplePeople(projectKey, viewerId) {
    const users = await optional(get(route`/rest/api/3/user/assignable/search?project=${projectKey}&maxResults=50`));
    const others = (Array.isArray(users) ? users : [])
      .filter((u) => u.active && u.accountType === 'atlassian' && u.accountId !== viewerId).map((u) => u.accountId);
    return [viewerId, ...others];
  }

  // knownKeys covers samples the search index does not show yet.
  async function seedSamples({ projectId, projectKey, viewerId, knownKeys = async () => [] }) {
    const project = await optional(get(route`/rest/api/3/project/${projectId || projectKey}`));
    if (!project?.key) throw failed('That project was not found or you cannot see it.');
    const key = project.key;
    const jql = `project = "${key}" AND labels = "${SAMPLE_LABEL}" ORDER BY created ASC`;
    const done = (status, keys, message, extra = {}) =>
      ({ status, projectKey: key, keys, jql, message, failed: 0, unassigned: [], ...extra });

    const stored = (await getIssues((await knownKeys(key)).filter((k) => ISSUE_KEY.test(k)), ['labels']))
      .filter((i) => i?.fields?.labels?.includes(SAMPLE_LABEL));
    const searched = await json(route`/rest/api/3/search/jql`, {
      method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ jql, fields: ['labels'], maxResults: 50 })
    });
    if (!Array.isArray(searched?.issues)) throw new JiraError('Jira search returned an unexpected response.');
    const existing = [...new Set([...stored, ...searched.issues].map((i) => i.key))];
    if (existing.length) return done('EXISTING', existing, 'Sample issues already exist in this project. Nothing was created.');

    const issuetype = await pickIssueType(key);
    const people = await samplePeople(key, viewerId);
    const paragraph = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
    const owners = SAMPLE_ISSUES.map((_, i) => people[i % people.length]);
    const issueUpdates = SAMPLE_ISSUES.map((s, i) => ({ fields: {
      project: { key }, issuetype: { id: issuetype }, labels: [SAMPLE_LABEL], summary: `${SAMPLE_PREFIX} ${s.title}`,
      description: { type: 'doc', version: 1, content: [
        SAMPLE_NOTICE, `Amount: ${s.amount}`, `Vendor: ${s.vendor}`, `Category: ${s.category}`, `Decision: ${s.decision}`,
        `Requester account: ${owners[i]}`
      ].map(paragraph) }
    } }));
    // write:jira-work: only for creating sample issues, after the person confirms.
    const res = await send(route`/rest/api/3/issue/bulk`, 'POST', { issueUpdates });
    const body = await res.json().catch(() => null);
    const created = body?.issues || [];
    if (!created.length) throw failed(`Jira did not create any sample issues (HTTP ${res.status}).${httpHint(res.status)}`);

    // Created issues come back in request order, with the failed positions left out.
    const lost = new Set((body.errors || []).map((e) => e.failedElementNumber));
    const sent = owners.filter((_, i) => !lost.has(i));
    const unassigned = [];
    for (const [i, issue] of created.entries()) {
      // write:jira-work: assigns only the sample issues created just above.
      const assigned = await optional(send(route`/rest/api/3/issue/${issue.key}/assignee`, 'PUT', { accountId: sent[i] }));
      if (!assigned?.ok) unassigned.push(issue.key);
    }
    const keys = created.map((i) => i.key);
    const short = SAMPLE_ISSUES.length - keys.length;
    return done(short ? 'PARTIAL' : 'CREATED', keys,
      short ? `Only ${keys.length} of ${SAMPLE_ISSUES.length} sample issues were created.` : `Created ${keys.length} sample issues.`,
      { failed: short, unassigned });
  }

  // Naming a project or issue type that does not exist makes JQL fail, so look them up first.
  async function defaultJql(projectKey = null) {
    const clauses = [LABEL_CLAUSE];
    const list = (ids) => ids.map((id) => String(id).replace(/[^0-9]/g, '')).filter(Boolean).join(', ');
    try {
      const page = await get(route`/rest/api/3/project/search?query=${PROJECT_WORD}&maxResults=20`);
      const ids = list((page?.values || []).map((p) => p.id));
      if (ids) clauses.push(`project in (${ids})`);
    } catch { /* the label clause still applies */ }
    try {
      const types = await get(route`/rest/api/3/issuetype`);
      const ids = list((types || []).filter((t) => TYPE_WORD.test(t.name)).map((t) => t.id));
      if (ids) clauses.push(`issuetype in (${ids})`);
    } catch { /* the label clause still applies */ }
    const any = clauses.join(' OR ');
    return `${projectKey ? `project = "${projectKey}" AND (${any})` : any} ORDER BY created DESC`;
  }

  // strict: a gate must not go on without knowing which fields hold the amount.
  async function customFields({ strict = false } = {}) {
    try {
      const fields = await get(route`/rest/api/3/field`);
      return Object.fromEntries(
        fields.filter((f) => f.custom && FIELD_NAMES[norm(f.name)]).map((f) => [f.id, norm(f.name) === 'vendor' ? 'vendorName' : FIELD_NAMES[norm(f.name)]])
      );
    } catch (err) {
      if (strict) throw err;
      return {};
    }
  }

  async function fetchByKeys(issueKeys) {
    const fieldMap = await customFields();
    const found = (await getIssues(issueKeys, fieldsFor(fieldMap))).filter(Boolean);
    const requests = found.map((i) => mapIssue(i, fieldMap)).filter(Boolean);
    // Named issues are never replaced with sample ledger data.
    if (!requests.length) throw new JiraError('None of the requested issues could be read.');
    await nameSampleRequesters(requests);
    return {
      requests, source: 'JIRA_LIVE', label: `Live Jira: ${requests.length} purchase requests`,
      fetched: found.length, skipped: issueKeys.length - requests.length, truncated: false
    };
  }

  async function fetchRequests({ jql, issueKeys, projectKey, maxResults = MAX_RESULTS } = {}) {
    if (issueKeys?.length) return fetchByKeys(issueKeys);
    const started = now();
    const limit = Math.min(Math.max(1, Math.trunc(maxResults) || MAX_RESULTS), MAX_RESULTS);
    const search = typeof jql === 'string' && jql.trim() ? jql.trim().slice(0, 2000) : await defaultJql(PROJECT_KEY.test(projectKey ?? '') ? projectKey.toUpperCase() : null);
    const fieldMap = await customFields();
    const fields = fieldsFor(fieldMap);
    const issues = [];
    let nextPageToken;
    let truncated = false;
    do {
      const body = { jql: search, fields, expand: 'changelog', maxResults: Math.min(100, limit - issues.length) };
      if (nextPageToken) body.nextPageToken = nextPageToken;
      const page = await json(route`/rest/api/3/search/jql`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (!Array.isArray(page?.issues)) throw new JiraError('Jira search returned an unexpected response.');
      issues.push(...page.issues);
      nextPageToken = page.isLast ? undefined : page.nextPageToken;
      if (issues.length >= limit) {
        truncated = Boolean(nextPageToken) || issues.length > limit;
        break;
      }
      if (nextPageToken && (!page.issues.length || now() - started > budgetMs)) {
        truncated = true;
        break;
      }
    } while (nextPageToken);

    const kept = issues.slice(0, limit);
    const requests = kept.map((i) => mapIssue(i, fieldMap)).filter(Boolean);
    const counts = { fetched: kept.length, skipped: kept.length - requests.length, truncated, jql: search };
    // Nothing matched: stay in live Jira mode and report the search, so the screen can explain it.
    if (!requests.length) {
      return { requests, source: 'JIRA_LIVE', label: 'Live Jira: 0 purchase requests', ...counts };
    }
    // Newest first: mark where the reading stopped, so period totals reaching further back are "at least".
    if (truncated) requests[requests.length - 1] = { ...requests.at(-1), historyStart: true };
    await nameSampleRequesters(requests);
    return { requests, source: 'JIRA_LIVE', label: `Live Jira: ${requests.length} purchase requests`, ...counts };
  }

  // purchaseOnly: null for an issue the default search would not select.
  async function fetchSingleRequest(issueKey, { purchaseOnly = false } = {}) {
    if (typeof issueKey !== 'string' || !ISSUE_KEY.test(issueKey)) return null;
    const fieldMap = await customFields();
    const [issue] = await getIssues([issueKey], [...fieldsFor(fieldMap), 'project', 'issuetype']);
    if (!issue || (purchaseOnly && !isPurchaseRequest(issue.fields))) return null;
    const mapped = mapIssue(issue, fieldMap);
    if (!mapped) return null;
    await nameSampleRequesters([mapped]);
    return mapped;
  }

  // For the workflow gate. `changes` are the fields typed on the transition screen, not yet saved.
  async function fetchGateIssue(issueKey, changes = {}) {
    if (typeof issueKey !== 'string' || !ISSUE_KEY.test(issueKey)) return null;
    const fieldMap = await customFields({ strict: true });
    const [issue] = await getIssues([issueKey], [...fieldsFor(fieldMap), 'creator']);
    if (!issue) return null;
    const typed = Object.fromEntries(Object.entries(changes ?? {}).filter(([k]) => !RESERVED_KEYS.has(k) && k !== 'comment'));
    const fields = { ...issue.fields, ...typed };
    const mapped = mapIssue({ ...issue, fields }, fieldMap, { strict: true });
    // The creator never changes, so handing the reporter field to a colleague does not make someone else the requester.
    // The description and the comments go along, so that a sentence limited to "weapons" sees the word wherever it stands.
    const details = [adfToText(typed.description ?? issue.fields?.description), ...commentTexts(issue.fields?.comment)].join('\n');
    return mapped ? { ...mapped, details, contentDigest: contentDigest(fields), creator: issue.fields?.creator?.accountId ?? null } : null;
  }

  return { fetchRequests, fetchSingleRequest, fetchGateIssue, listProjects, siteUrl, currentUserName, canEditTeams, seedSamples };
}
