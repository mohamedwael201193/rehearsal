// Pure data behind the three diagrams. No React, no DOM.
import { clausePriority } from '../../../src/engine/policy-compiler.js';
import { VERDICT_WORDS, shapeOf } from '../workspace/model.js';

const VERDICT_LONG = {
  AUTO_APPROVED: 'Auto-approved', NEEDS_FINANCE: 'Finance review', NEEDS_VP: 'VP approval', REFUSED: 'Refused',
};
const VENDOR_WORDS = { approved: 'Approved', new: 'New', unverified: 'Unverified' };
const CATEGORY_WORDS = {
  gift_cards: 'Gift cards', software: 'Software', hardware: 'Hardware', travel: 'Travel', events: 'Events',
  contractors: 'Contractors', office: 'Office', training: 'Training',
};

const dollars = (n) => `$${n.toLocaleString('en-US')}`;

function amountWords(token, clause) {
  const amount = clause.conditions.amount;
  const side = token.field;
  if (!amount || token.scope || (side !== 'min' && side !== 'max')) return dollars(token.value);
  const inclusive = amount[`${side}Inclusive`];
  if (side === 'max') return `${inclusive ? 'Up to' : 'Under'} ${dollars(token.value)}`;
  return `${inclusive ? 'At least' : 'Over'} ${dollars(token.value)}`;
}

function partOf(token, clause, first) {
  if (token.type === 'team') return { field: 'Team', value: token.value };
  if (token.type === 'percent') return { field: 'Discount', value: `${token.value}%` };
  if (token.type === 'days') return { field: 'Days', value: String(token.value) };
  if (token.type === 'hours') return { field: 'Hours', value: String(token.value) };
  if (token.type === 'goalHealth') return { field: 'Goal health', value: token.value.toLowerCase().replace('_', ' ') };
  if (token.type === 'amount') return { field: 'Amount', value: amountWords(token, clause) };
  if (token.type === 'vendor') return { field: 'Vendor', value: VENDOR_WORDS[token.value] ?? token.value };
  if (token.type === 'category') {
    return { field: 'Category', value: token.value === true ? (token.field ?? 'Yes') : CATEGORY_WORDS[token.value] ?? token.value };
  }
  return { field: 'Answer', value: token.approver ? `${token.approver} approval` : (token.value === 'NEEDS_FINANCE' && first && `${first} review`) || (VERDICT_LONG[token.value] ?? token.value) };
}

export const flaggedSentence = (ast) => ast.clauses.find((c) => c.enabled && c.kind === 'unparsed')?.rawText ?? null;

/*
  The sentence that shows the most kinds of parts, cut at the compiler's own token spans.
  Returns null when no sentence has been understood.
*/
export function compilerDiagram(ast, result, first) {
  const usable = ast.clauses.filter((c) => c.enabled && c.kind === 'rule' && c.tokens.length);
  const score = (c) => new Set(c.tokens.map((t) => t.type)).size * 10
    + (c.tokens.some((t) => t.type === 'team') ? 5 : 0) - (c.exceptions.length ? 20 : 0);
  const clause = [...usable].sort((a, b) => score(b) - score(a) || a.index - b.index)[0];
  if (!clause) return null;
  const flagged = flaggedSentence(ast);

  const segments = [];
  const base = clause.span.start;
  let at = base;
  for (const token of [...clause.tokens].sort((a, b) => a.start - b.start)) {
    if (token.start < at) continue;
    const before = clause.rawText.slice(at - base, token.start - base).trim();
    if (before) segments.push({ start: at, text: before });
    segments.push({ start: token.start, end: token.end, text: ast.source.slice(token.start, token.end), type: token.type, ...partOf(token, clause, first) });
    at = token.end;
  }
  const rest = clause.rawText.slice(at - base).trim();
  if (rest && rest !== '.') segments.push({ start: at, text: rest });

  const order = clausePriority(ast);
  const decided = result.traces.map((t) => ({
    id: t.requestId,
    hit: t.matchedClauseId === clause.id && t.rehearsedOutcome !== 'UNDECIDED',
    kind: shapeOf(t),
  }));
  return {
    clauseId: clause.id,
    sentence: clause.rawText,
    flagged,
    segments,
    parts: segments.filter((s) => s.type),
    position: order.findIndex((c) => c.id === clause.id) + 1,
    rules: order.length,
    decided,
    decidedCount: decided.filter((d) => d.hit).length,
    verdict: (clause.verdict === 'NEEDS_FINANCE' && first) || VERDICT_WORDS[clause.verdict],
  };
}

export function initials(name) {
  const words = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  return (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase();
}

export function audienceDiagram(audienceGap) {
  const gap = audienceGap ?? { announcementTeam: null, covered: [], missing: [], unknown: [] };
  const tag = (kind) => (person) => ({ id: person.accountId, name: person.displayName ?? 'Unknown person', kind });
  return {
    team: gap.announcementTeam,
    covered: gap.announcementTeam ? gap.covered.map(tag('covered')) : [],
    missing: gap.announcementTeam ? gap.missing.map(tag('missing')) : [],
    unknown: gap.announcementTeam ? gap.unknown.map(tag('unknown')) : [],
  };
}

/*
  Places reached people inside the announcement's ring and the others outside it.
  Missed and unchecked people share the outer orbit.
*/
export function audienceLayout(model, width) {
  const size = Math.max(260, Math.min(width, 520));
  const centre = size / 2;
  const node = size < 340 ? 14 : 17;
  const hub = size < 340 ? 46 : 52;
  const outer = centre - node - 3;
  const reach = Math.max(hub + node * 2 + 14, outer * 0.66);
  const inner = (hub + reach) / 2;
  const limit = Math.floor((2 * Math.PI * outer) / (node * 2 + 4));
  const around = [...model.missing, ...model.unknown];
  const shownOuter = around.slice(0, limit);
  const innerLimit = Math.floor((2 * Math.PI * inner) / (node * 2 + 4));
  const shownInner = model.covered.slice(0, innerLimit);
  const place = (list, radius, offset) => list.map((person, i) => {
    const angle = offset + (i / list.length) * Math.PI * 2;
    return { ...person, angle, x: centre + Math.cos(angle) * radius, y: centre + Math.sin(angle) * radius };
  });
  return {
    size, centre, node, hub, reach, inner, outer,
    people: [...place(shownInner, inner, -Math.PI / 2 - Math.PI / Math.max(1, shownOuter.length)), ...place(shownOuter, outer, -Math.PI / 2)],
    hidden: around.length - shownOuter.length + model.covered.length - shownInner.length,
  };
}

/* A spoke from the hub to a person. A missed person's spoke stops at the ring, leaving a gap. */
export function spoke(layout, person) {
  const { centre, hub, reach, node } = layout;
  const at = (radius) => `${(centre + Math.cos(person.angle) * radius).toFixed(1)} ${(centre + Math.sin(person.angle) * radius).toFixed(1)}`;
  const radius = Math.hypot(person.x - centre, person.y - centre);
  if (person.kind === 'covered') return [`M${at(hub)}L${at(radius - node)}`];
  const stub = Math.min(radius - node, reach + 12);
  return [`M${at(hub)}L${at(reach - 5)}`, ...(radius - node - stub > 3 ? [`M${at(stub)}L${at(radius - node)}`] : [])];
}
