// Jira purchase requests, read as the signed-in user.
import { route } from '@forge/api';
import { httpHint } from './http.js';
import { Q4_FINANCE_LEDGER, LEDGER_LABEL } from '../data/q4-finance-ledger.js';

export const MAX_RESULTS = 300;
const LABEL_CLAUSE = 'labels in ("purchase-request", "purchase")';
const CATEGORIES = ['software', 'hardware', 'travel', 'events', 'contractors', 'gift_cards', 'office', 'training'];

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
  constructor(message, status) {
    super(message);
    this.code = 'JIRA_SEARCH_FAILED';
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

function fieldValue(v) {
  if (v == null) return null;
  if (Array.isArray(v)) return v.length === 1 ? fieldValue(v[0]) : null;
  if (typeof v === 'object') return v.type === 'doc' ? adfToText(v).trim() : fieldValue(v.value ?? v.name ?? null);
  return v;
}

const FIELD_NAMES = {
  'amount': 'amount', 'vendor': 'vendor', 'vendor status': 'vendor', 'category': 'category',
  'emergency': 'emergency', 'recurring': 'recurring', 'decision': 'decision'
};

// All values offered for one fact, from description lines and name-matched custom fields.
function candidates(text, fields, fieldMap) {
  const out = {};
  for (const line of text.split('\n')) {
    const m = /^\s*(amount|vendor status|vendor|category|emergency|recurring|decision)\s*:\s*(.+?)\s*$/i.exec(line);
    if (m) (out[FIELD_NAMES[norm(m[1])]] ??= []).push(m[2]);
  }
  for (const [id, fact] of Object.entries(fieldMap)) {
    const v = fieldValue(fields[id]);
    if (v !== null && v !== '') (out[fact] ??= []).push(v);
  }
  return out;
}

// One agreed value, or null when there is none or they disagree.
const single = (list, map) => {
  const values = new Set((list || []).map(map));
  return values.size === 1 ? [...values][0] : null;
};
const person = (u) => (u?.accountId ? { accountId: u.accountId, displayName: u.displayName || u.accountId } : null);
const yes = (v) => /^(yes|true)$/i.test(String(v).trim());

export function mapIssue(issue, fieldMap = {}) {
  const f = issue?.fields || {};
  const requester = person(f.reporter);
  if (!requester) return null;
  const facts = candidates(adfToText(f.description), f, fieldMap);

  const money = single(facts.amount, (v) => JSON.stringify(parseAmount(v)));
  const parsed = money ? JSON.parse(money) : null;
  const decision = (issue.changelog?.histories || [])
    .filter((h) => h.items?.some((i) => i.field === 'status' && DECIDED_STATUSES.has(norm(i.toString))))
    .sort((a, b) => Date.parse(a.created) - Date.parse(b.created))
    .at(-1);
  const createdAt = f.created ? new Date(f.created).toISOString() : null;
  const decidedAt = decision ? new Date(decision.created).toISOString() : null;

  return {
    id: String(issue.id),
    key: issue.key,
    summary: f.summary || '',
    amount: parsed?.amount ?? null,
    currency: parsed?.currency ?? 'USD',
    requester,
    approver: person(decision?.author),
    teams: null,
    teamProvenance: 'UNKNOWN',
    vendorStatus: single(facts.vendor, (v) => (['approved', 'new', 'unverified'].includes(norm(v)) ? norm(v) : null)),
    category: single(facts.category, (v) => {
      const c = norm(v).replace(/ /g, '_');
      return CATEGORIES.includes(c) ? c : null;
    }),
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
    source: 'JIRA_LIVE'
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

  // Naming a project or issue type that does not exist makes JQL fail, so look them up first.
  async function defaultJql() {
    const clauses = [LABEL_CLAUSE];
    const list = (ids) => ids.map((id) => String(id).replace(/[^0-9]/g, '')).filter(Boolean).join(', ');
    try {
      const page = await get(route`/rest/api/3/project/search?query=${'purchas'}&maxResults=20`);
      const ids = list((page?.values || []).map((p) => p.id));
      if (ids) clauses.push(`project in (${ids})`);
    } catch { /* the label clause still applies */ }
    try {
      const types = await get(route`/rest/api/3/issuetype`);
      const ids = list((types || []).filter((t) => /purchase/i.test(t.name)).map((t) => t.id));
      if (ids) clauses.push(`issuetype in (${ids})`);
    } catch { /* the label clause still applies */ }
    return `${clauses.join(' OR ')} ORDER BY created DESC`;
  }

  async function customFields() {
    try {
      const fields = await get(route`/rest/api/3/field`);
      return Object.fromEntries(
        fields.filter((f) => f.custom && FIELD_NAMES[norm(f.name)]).map((f) => [f.id, FIELD_NAMES[norm(f.name)]])
      );
    } catch {
      return {};
    }
  }

  async function fetchRequests({ jql, maxResults = MAX_RESULTS } = {}) {
    const started = now();
    const limit = Math.min(Math.max(1, Math.trunc(maxResults) || MAX_RESULTS), MAX_RESULTS);
    const search = typeof jql === 'string' && jql.trim() ? jql.trim().slice(0, 2000) : await defaultJql();
    const fieldMap = await customFields();
    const fields = ['summary', 'description', 'reporter', 'created', 'status', 'resolution', ...Object.keys(fieldMap)];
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
    const counts = { fetched: kept.length, skipped: kept.length - requests.length, truncated };
    if (!requests.length) return ledgerResult(counts);
    return { requests, source: 'JIRA_LIVE', label: `Live Jira: ${requests.length} purchase requests`, ...counts };
  }

  return { fetchRequests };
}
