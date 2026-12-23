import { sha256Hex } from './sha256.js';
import { replay, usesGoalHealth } from './replay-engine.js';
import { fxNote } from './fx.js';
import { factSourcesOf } from './fact-sources.js';

const SCHEMA = 'rehearsal-receipt/1';
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function canonicalJson(value) {
  const open = new Set();
  const encode = (item) => {
    if (item === null || typeof item === 'boolean' || typeof item === 'string') return JSON.stringify(item);
    if (typeof item === 'number') {
      if (!Number.isFinite(item)) throw new TypeError('canonicalJson cannot encode NaN or Infinity');
      return JSON.stringify(item);
    }
    if (typeof item !== 'object') throw new TypeError(`canonicalJson cannot encode ${typeof item}`);
    if (typeof item.toJSON === 'function') return encode(item.toJSON());
    if (open.has(item)) throw new TypeError('canonicalJson cannot encode a cycle');
    open.add(item);
    const text = Array.isArray(item)
      ? `[${Array.from(item, (entry) => (entry === undefined ? 'null' : encode(entry))).join(',')}]`
      : `{${Object.keys(item).filter((key) => item[key] !== undefined).sort()
        .map((key) => `${JSON.stringify(key)}:${encode(item[key])}`).join(',')}}`;
    open.delete(item);
    return text;
  };
  if (value === undefined) throw new TypeError('canonicalJson cannot encode undefined');
  return encode(value);
}

/* Strings are hashed as they are; everything else is hashed as canonical JSON. */
export function sha256(value) {
  return sha256Hex(typeof value === 'string' ? value : canonicalJson(value));
}

const stripGoalFields = (r) => {
  const { goalLinked: _gl, goals: _g, goalProvenance: _gp, ...rest } = r;
  return rest;
};
const datasetHashOf = (requests) => sha256([...requests].sort((a, b) => compare(a.id, b.id)).map(stripGoalFields));

function ruleUsesGoals(ast) {
  if (!ast || !Array.isArray(ast.clauses)) return false;
  return ast.clauses.some((c) => c.enabled !== false && (
    c.conditions?.cap?.scope === 'goal' ||
    c.conditions?.goalLinked !== null && c.conditions?.goalLinked !== undefined
    || (c.exceptions ?? []).some((e) => e.conditions?.goalLinked !== null && e.conditions?.goalLinked !== undefined)
  ));
}

function twgSnapshotHashOf(requests, ast = null) {
  const includeGoals = ruleUsesGoals(ast);
  // Goal health is part of the snapshot only when a rule reads it.
  const goalKey = usesGoalHealth(ast)
    ? (g) => `${g.id || g.key || g.name}:${g.state ?? 'UNREAD'}`
    : (g) => g.id || g.key || g.name;
  const entries = new Set(requests.map((request) => canonicalJson(includeGoals
    ? {
        accountId: request.requester?.accountId ?? null,
        teams: request.teams ? [...request.teams].sort(compare) : null,
        provenance: request.teamProvenance ?? 'UNKNOWN',
        requestId: request.id ?? null,
        goalLinked: request.goalLinked ?? null,
        goals: Array.isArray(request.goals) ? request.goals.map(goalKey).sort(compare) : [],
      }
    : {
        accountId: request.requester?.accountId ?? null,
        teams: request.teams ? [...request.teams].sort(compare) : null,
        provenance: request.teamProvenance ?? 'UNKNOWN',
      })));
  return sha256(`[${[...entries].sort(compare).join(',')}]`);
}

/* Extra evidence, each key present only when the replay used it. */
function evidenceOf(result, requests) {
  const sources = factSourcesOf(requests);
  const traces = result.traces ?? [];
  const totals = traces.filter((t) => t.periodSpend).map((t) => ({ requestId: t.requestId, ...t.periodSpend }));
  const named = traces.filter((t) => t.approver || t.approvers)
    .map((t) => ({ requestId: t.requestId, approvers: t.approvers ?? [t.approver], ...(t.approversMode && { approversMode: t.approversMode }) }));
  const rates = new Map(traces.filter((t) => t.fx).map((t) => [`${t.fx.from}>${t.fx.to}`, t.fx]));
  return {
    ...(sources && { factSources: sources }),
    ...(totals.length && { periodTotals: totals }),
    ...(named.length && { routing: result.routing, approvers: named }),
    ...(rates.size && { exchangeRates: { note: fxNote([...rates.values()]), rates: [...rates.keys()].sort(compare).map((k) => rates.get(k)) } }),
  };
}

function contentHashOf(receipt) {
  const { timestamp, contentHash, receiptHash, ...content } = receipt;
  return sha256(content);
}

function receiptHashOf(receipt) {
  const { receiptHash, ...body } = receipt;
  return sha256(body);
}

export function createReceipt({ ast, requests, result, timestamp, mode } = {}) {
  if (!ast || typeof ast.source !== 'string') throw new TypeError('ast must be a compiled policy');
  if (!Array.isArray(requests)) throw new TypeError('requests must be an array');
  if (!result?.summary) throw new TypeError('result must be a replay result');
  if (typeof timestamp !== 'string' || !timestamp) throw new TypeError('timestamp must be a non-empty string');
  if (typeof mode !== 'string' || !mode) throw new TypeError('mode must be a non-empty string');
  const receipt = {
    schema: SCHEMA,
    policyDraft: ast.source,
    astHash: sha256(ast),
    datasetHash: datasetHashOf(requests),
    twgSnapshotHash: twgSnapshotHashOf(requests, ast),
    summaryCounts: JSON.parse(canonicalJson(result.summary)),
    ...JSON.parse(canonicalJson(evidenceOf(result, requests))),
    mode,
    timestamp,
  };
  receipt.contentHash = contentHashOf(receipt);
  receipt.receiptHash = receiptHashOf(receipt);
  return receipt;
}

/* payload: {ast, requests, baseline?, announcementTeam?, peopleTeams?} */
export function verifyReceipt(receipt, payload) {
  if (!receipt || typeof receipt !== 'object') return { valid: false, failures: ['receipt is missing'] };
  if (!payload?.ast || !Array.isArray(payload.requests)) {
    return { valid: false, failures: ['payload is missing ast or requests'] };
  }
  const { ast, requests, baseline = null, announcementTeam = null, peopleTeams = null } = payload;
  const failures = [];
  const check = (field, test) => {
    try {
      if (!test()) failures.push(`${field} does not match`);
    } catch (error) {
      failures.push(`${field} could not be checked: ${error.message}`);
    }
  };
  check('schema', () => receipt.schema === SCHEMA);
  check('policyDraft', () => receipt.policyDraft === ast.source);
  check('astHash', () => receipt.astHash === sha256(ast));
  check('datasetHash', () => receipt.datasetHash === datasetHashOf(requests));
  check('twgSnapshotHash', () => receipt.twgSnapshotHash === twgSnapshotHashOf(requests, ast));
  check('mode', () => typeof receipt.mode === 'string' && receipt.mode !== '');
  check('timestamp', () => typeof receipt.timestamp === 'string' && receipt.timestamp !== '');
  let replayed = null;
  const again = () => (replayed ??= replay({ draft: ast, requests, baseline, announcementTeam, peopleTeams }));
  check('summaryCounts', () => canonicalJson(receipt.summaryCounts) === canonicalJson(again().summary));
  for (const field of ['factSources', 'periodTotals', 'routing', 'approvers', 'exchangeRates']) {
    check(field, () => canonicalJson(receipt[field] ?? null) === canonicalJson(evidenceOf(again(), requests)[field] ?? null));
  }
  check('contentHash', () => receipt.contentHash === contentHashOf(receipt));
  check('receiptHash', () => receipt.receiptHash === receiptHashOf(receipt));
  return { valid: failures.length === 0, failures };
}
