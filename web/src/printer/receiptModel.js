/* Pure receipt layout: replay result + receipt -> printed rows, .txt, .json. */
import { LEDGER_LABEL } from '../../../src/data/q4-finance-ledger.js';

import { approverOf, fxLines, periodLine, periodTotals } from '../workspace/cw33.js';
import { sourceRows } from '../../../src/engine/fact-sources.js';
import { fxNote } from '../../../src/engine/fx.js';

export const COLUMNS = 42;
export const DIGEST_LABEL = 'Tamper-evident SHA-256 digest';

const PROVENANCE = {
  TEAMWORK_GRAPH_LIVE: 'Teamwork Graph',
  MANUAL_OVERRIDE: 'Set by hand',
  DEMO_LEDGER: 'Sample data',
  UNKNOWN: 'Unknown',
};
const LINE_OF = { REFUSED: 0, NEEDS_VP: 1, NEEDS_FINANCE: 2, AUTO_APPROVED: 3, UNDECIDED: 4 };
const MARK_OF = { LOOSENED: 'loosened', TIGHTENED: 'tightened', NEWLY_BLOCKED: 'refused' };

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

export function money(value) {
  const cents = Math.round(Math.abs(value) * 100);
  const digits = cents % 100 ? 2 : 0;
  return `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

/* Loosened minus (tightened plus refused). Negative means more is held back. */
export function netChange(summary) {
  const cents = (name) => Math.round((summary.byDirection[name]?.amount ?? 0) * 100);
  const net = (cents('LOOSENED') - cents('TIGHTENED') - cents('NEWLY_BLOCKED')) / 100;
  if (net === 0) return { net: 0, amount: money(0), words: 'change in amount approved' };
  return { net, amount: money(net), words: net < 0 ? 'less approved' : 'more approved' };
}

export function formatTime(iso, { timeZone } = {}) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    second: '2-digit', hourCycle: 'h23', timeZoneName: 'short', timeZone,
  }).format(date);
}

export function digestLines(hash) {
  const groups = String(hash).match(/.{1,8}/g) ?? [];
  const lines = [];
  for (let i = 0; i < groups.length; i += 4) lines.push(groups.slice(i, i + 4).join(' '));
  return lines;
}

/* A digest in groups of eight, each character flagged when it differs from the earlier digest. */
export function digestGroups(hash, earlier = null) {
  const compare = earlier && earlier !== hash ? earlier : null;
  return (String(hash).match(/.{1,8}/g) ?? []).map((group, g) => [...group].map((char, i) => ({
    char, changed: compare !== null && compare[g * 8 + i] !== char,
  })));
}

function provenanceRows(requests) {
  const counts = {};
  for (const request of requests) {
    const known = Array.isArray(request.teams) && request.teams.length > 0;
    const source = known && PROVENANCE[request.teamProvenance] ? request.teamProvenance : 'UNKNOWN';
    counts[source] = (counts[source] ?? 0) + 1;
  }
  return Object.keys(PROVENANCE).filter((source) => counts[source])
    .map((source) => ({ type: 'pair', label: PROVENANCE[source], value: plural(counts[source], 'request', 'requests') }));
}

function peopleRows(gap) {
  if (!gap || gap.status === 'NOT_REQUESTED') return [{ type: 'text', text: 'People outside the announcement: not checked' }];
  // With unknown teams, a count of zero would read as "nobody is missing".
  if (!gap.missing.length && gap.status !== 'COMPLETE') {
    const rows = [{ type: 'text', text: 'Could not tell who is outside the announcement team' }];
    if (gap.unknown.length) rows.push({ type: 'text', text: `${gap.unknown.length} could not be checked` });
    return rows;
  }
  const rows = [{
    type: 'text',
    text: `${plural(gap.missing.length, 'person', 'people')} outside the announcement team${gap.announcementTeam ? ` (${gap.announcementTeam})` : ''}`,
  }];
  if (gap.unknown.length) rows.push({ type: 'text', text: `${gap.unknown.length} could not be checked` });
  return rows;
}

export function scoreNotes(traces = [], requests = []) {
  const keys = new Map(requests.map((request) => [request.id, request.key ?? request.id]));
  const sorted = [...traces].sort((a, b) => String(keys.get(a.requestId) ?? a.requestId)
    .localeCompare(String(keys.get(b.requestId) ?? b.requestId), 'en', { numeric: true }));
  return sorted.map((trace, index) => ({
    at: (index + 0.5) / sorted.length,
    from: trace.flipped ? LINE_OF[trace.previousOutcome] : null,
    to: LINE_OF[trace.rehearsedOutcome],
    mark: trace.rehearsedOutcome === 'UNDECIDED' ? 'undecided' : MARK_OF[trace.flipDirection] ?? 'same',
  }));
}

export function buildReceipt({
  result, receipt, title, requests = [], source, sourceLabel, run = null,
  ownerDecisions = {}, publication = null, timeZone,
}) {
  /* A published receipt is computed on the server. If it differs from the local
     replay, only its own counts are printed, so nothing contradicts the digest. */
  const published = publication?.receipt ?? null;
  const used = published ?? receipt;
  const differs = Boolean(published) && published.contentHash !== receipt.contentHash;
  const summary = differs ? published.summaryCounts : result.summary;
  const net = netChange(summary);
  const direction = (name) => summary.byDirection[name] ?? { count: 0, amount: 0 };
  const decided = differs ? 0 : (result.traces ?? []).filter(
    (trace) => trace.rehearsedOutcome === 'UNDECIDED' && ownerDecisions[trace.requestId],
  ).length;
  const sample = (source ?? run?.source) === 'DEMO_LEDGER';
  // Without any US dollar amount the receipt counts answers and prints no money.
  const dollars = !requests.length || requests.some((q) => q.currency === 'USD' && Number.isFinite(q.amount));
  const approvers = {};
  for (const trace of differs ? [] : result.traces ?? []) {
    const who = approverOf(trace);
    if (who) approvers[who] = (approvers[who] ?? 0) + 1;
  }
  const dataLabel = sample ? LEDGER_LABEL : sourceLabel || run?.label || 'Jira requests';

  const rows = [
    { type: 'title', text: title || 'Untitled policy' },
    { type: 'time', text: formatTime(used.timestamp, { timeZone }) },
    { type: 'rule' },
    { type: 'big', label: 'Answers changed', value: `${summary.flipped} of ${summary.total}`, note: dollars ? `${money(summary.flippedAmount)} affected` : 'requests replayed' },
    ...(dollars ? [{ type: 'big', label: 'Net change', value: net.amount, note: net.words }] : []),
    { type: 'rule', dashed: true },
    ...[['Loosened', 'LOOSENED'], ['Tightened', 'TIGHTENED'], ['Refused', 'NEWLY_BLOCKED']].map(([label, name]) => ({
      type: 'pair', label: dollars ? `${label} ${direction(name).count}` : label, value: dollars ? money(direction(name).amount) : String(direction(name).count),
    })),
    { type: 'pair', label: dollars ? `Undecided ${summary.undecided}` : 'Undecided', value: dollars ? money(summary.undecidedAmount) : String(summary.undecided) },
  ];
  const others = Object.entries(summary.otherCurrencies ?? {});
  if (others.length) {
    rows.push({ type: 'text', text: 'Dollar figures count US dollars only' });
    for (const [code, o] of others) rows.push({ type: 'pair', label: `${code} requests changed`, value: `${o.flipped} of ${o.requests}` });
  }
  if (summary.undecided && !differs) {
    rows.push({ type: 'text', text: `Owner decided ${decided} of ${summary.undecided} undecided` });
  }
  if (Object.keys(approvers).length) {
    rows.push({ type: 'rule', dashed: true }, { type: 'heading', text: 'Named approvers' });
    for (const [who, count] of Object.entries(approvers).sort()) rows.push({ type: 'pair', label: who, value: plural(count, 'request', 'requests') });
  }
  const totals = differs ? [] : periodTotals(result.traces);
  if (totals.length) {
    rows.push({ type: 'rule', dashed: true }, { type: 'heading', text: 'Period totals' });
    for (const p of totals) rows.push({ type: 'text', text: periodLine(p) });
  }
  const rates = differs ? [] : fxLines(result.traces);
  if (rates.length) rows.push({ type: 'rule', dashed: true }, { type: 'heading', text: 'Currency' }, ...[...rates, fxNote(result.traces.map((t) => t.fx).filter(Boolean))].map((text) => ({ type: 'text', text })));
  rows.push({ type: 'rule', dashed: true }, { type: 'heading', text: 'People' });
  rows.push(...peopleRows(differs ? null : result.audienceGap));
  if (!differs) rows.push({ type: 'heading', text: 'Teams came from' }, ...provenanceRows(requests));
  const facts = differs ? [] : sourceRows(requests);
  if (facts.length) rows.push({ type: 'heading', text: 'Facts came from' }, ...facts.map(([label, count]) => ({ type: 'pair', label, value: plural(count, 'request', 'requests') })));
  rows.push({ type: 'rule', dashed: true }, { type: 'heading', text: 'Data source' }, { type: 'text', text: dataLabel });
  if (run?.skipped) rows.push({ type: 'text', text: `${plural(run.skipped, 'issue', 'issues')} skipped` });
  if (run?.truncated) rows.push({ type: 'text', text: 'The search was cut off at its limit' });
  if (publication?.simulated) rows.push({ type: 'text', text: 'Simulated: no Confluence page was created.' });
  rows.push({ type: 'rule' }, { type: 'digest', label: DIGEST_LABEL, lines: digestLines(used.contentHash) });

  return {
    rows,
    digest: used.contentHash,
    receipt: used,
    title: title || 'Untitled policy',
    ownerDecisions,
    score: differs ? [] : scoreNotes(result.traces, requests),
    /* Everything printed except the time: a change here means the print is out of date. */
    signature: JSON.stringify(rows.filter((row) => row.type !== 'time')),
  };
}

export function wrap(text, width = COLUMNS) {
  const lines = [];
  let line = '';
  for (let word of String(text).split(/\s+/).filter(Boolean)) {
    if (line && line.length + 1 + word.length <= width) { line += ` ${word}`; continue; }
    if (line) lines.push(line);
    while (word.length > width) { lines.push(word.slice(0, width)); word = word.slice(width); }
    line = word;
  }
  if (line) lines.push(line);
  return lines;
}

function pairLines(label, value) {
  const gap = COLUMNS - label.length - value.length;
  if (gap >= 1) return [`${label}${' '.repeat(gap)}${value}`];
  return [...wrap(label), ...wrap(value).map((line) => line.padStart(COLUMNS))];
}

export function toText(model) {
  const out = ['Rehearsal receipt', ''];
  for (const row of model.rows) {
    if (row.type === 'rule') out.push((row.dashed ? '-' : '=').repeat(COLUMNS));
    else if (row.type === 'pair') out.push(...pairLines(row.label, row.value));
    else if (row.type === 'big') {
      out.push(...pairLines(row.label, row.value), ...wrap(row.note).map((line) => line.padStart(COLUMNS)));
    } else if (row.type === 'digest') out.push(...wrap(row.label), ...row.lines);
    else out.push(...wrap(row.text));
  }
  return `${out.join('\n')}\n`;
}

/* `receipt` is the object verifyReceipt expects. It does not cover owner decisions. */
export function toJson(model) {
  return `${JSON.stringify({ title: model.title, receipt: model.receipt, ownerDecisions: model.ownerDecisions }, null, 2)}\n`;
}

export function teethPolygon(width, height, { depth = 5, pitch = 10, flatTop = false } = {}) {
  const teeth = Math.max(1, Math.round(width / pitch));
  const edge = (odd, even) => Array.from({ length: teeth * 2 + 1 }, (_, i) => [
    Math.round((i * width * 50) / teeth) / 100, i % 2 ? odd : even,
  ]);
  const top = flatTop ? [[0, 0], [width, 0]] : edge(0, depth);
  const points = [...top, ...edge(height, height - depth).reverse()];
  return `polygon(${points.map(([x, y]) => `${x}px ${y}px`).join(', ')})`;
}
