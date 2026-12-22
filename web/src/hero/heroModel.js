/* Pure data for the replay machine: the bed, the facts, the 9 second timeline and the stage layout. */
import { project } from './iso.js';
import { stateAfter } from '../story/storyModel.js';

export const BED = { cols: 8, rows: 6, size: 0.78 };

/* Cube heights in bed cells. `pending` has not been reached by the sweep yet. */
export const HEIGHT = {
  pending: 0.5, unchanged: 0.5, loosened: 1.05, tightened: 1.05, refused: 0.13, undecided: 0.72,
};

const KIND = { LOOSENED: 'loosened', TIGHTENED: 'tightened', NEWLY_BLOCKED: 'refused', UNCHANGED: 'unchanged' };
const byKey = (a, b) => String(a.key).localeCompare(String(b.key), 'en', { numeric: true });

export function kindOf(entry) {
  if (!entry || entry.rehearsedOutcome === 'UNDECIDED') return 'undecided';
  return KIND[entry.flipDirection] ?? 'unchanged';
}

/* Request order fills the bed one column at a time, so the sweep plane meets it in order. */
export const cellOf = (index, rows = BED.rows) => ({ col: Math.floor(index / rows), row: index % rows });

/* One cube per request, in key order. More than 48 requests widen the bed. */
export function cubesOf(result, requests) {
  const traces = new Map(result.traces.map((t) => [t.requestId, t]));
  return [...requests].sort(byKey).map((request, index) => ({
    index, id: request.id, key: request.key, kind: kindOf(traces.get(request.id)), ...cellOf(index),
  }));
}

export function factsOf({ result, requests, ast, title }) {
  const ordered = [...requests].sort(byKey);
  const teams = new Set(ordered.flatMap((q) => q.teams ?? []));
  const unknown = new Set(ordered.filter((q) => !q.teams?.length).map((q) => q.requester?.accountId ?? q.id));
  const end = stateAfter(result, ordered, ordered.length);
  return {
    title,
    rules: ast.clauses.filter((c) => c.enabled !== false && c.kind !== 'unparsed' && c.kind !== 'setting').length,
    teams: teams.size,
    unknown: unknown.size,
    total: ordered.length,
    first: ordered[0]?.key ?? null,
    last: ordered[ordered.length - 1]?.key ?? null,
    changed: end.changed,
    undecided: result.summary.undecided,
  };
}

/* How many answers have changed after each number of answered requests. */
export function changedSteps(result, requests) {
  return Array.from({ length: requests.length + 1 }, (_, n) => stateAfter(result, requests, n).changed);
}

/*
  The loop, in seconds. It starts, and rests, at REST: everything answered and printed.
  Draft, teams, bed sweep, receipt, then a three second hold.
*/
export const LOOP = 9;
export const REST = 6;
/* First paint of an animated machine: mid-sweep, most of the bed answered. */
export const OPENING = 4.2;
export const PHASES = {
  draft: [0.35, 1.05],
  teams: [0.95, 1.65],
  sweep: [1.6, 5],
  send: [5, 5.6],
  print: [5.45, REST],
  retract: [0, 0.45],
};
export const PAPER_STUB = 0.18;

const share = (t, [from, to]) => Math.min(1, Math.max(0, (t - from) / (to - from)));
const during = (t, [from, to]) => (t >= from && t < to ? share(t, [from, to]) : null);

export function frameAt(time, total) {
  const t = ((time % LOOP) + LOOP) % LOOP;
  let paper = 1;
  if (t < PHASES.retract[1]) paper = 1 - (1 - PAPER_STUB) * share(t, PHASES.retract);
  else if (t < PHASES.print[0]) paper = PAPER_STUB;
  else if (t < PHASES.print[1]) paper = PAPER_STUB + (1 - PAPER_STUB) * share(t, PHASES.print);
  return {
    time: t,
    playhead: share(t, PHASES.sweep) * total,
    sweeping: t >= PHASES.sweep[0] && t < PHASES.sweep[1],
    pulses: { draft: during(t, PHASES.draft), teams: during(t, PHASES.teams), send: during(t, PHASES.send) },
    paper,
  };
}

export const answeredIn = (frame) => Math.floor(frame.playhead + 0.5);

/* ---- The machine on the ground plane, in bed cells. ---- */

export const PAGE = { x: -3.85, y: 0.05, w: 2.25, d: 3.05, h: 0.26 };
export const HUB = { x: 2.1, y: -2.5, reach: 1.3, r: 0.38 };
export const PLATE = { x: -0.35, y: -0.35, w: 8.7, d: 6.7 };
export const PRINTER = { x: 10.15, y: 4.1, w: 2.2, d: 2.15, h: 0.85 };

/* The shared base, listed with rising angle. */
export const BASE = [
  [-4.3, -4.2], [4, -4.2], [4, -0.8], [8.8, -0.8], [8.8, 3.7], [12.75, 3.7], [12.75, 6.65],
  [8.8, 6.65], [8.8, 6.8], [-1.35, 6.8], [-1.35, 3.65], [-4.3, 3.65],
];
export const BASE_DEPTH = 0.42;

export const CONDUITS = {
  draft: [[-2.75, 0.05], [-2.75, -2.5], [0.55, -2.5]],
  teams: [[1.25, -1.45], [-0.95, -1.45], [-0.95, 0.5], [-0.35, 0.5]],
  send: [[8.35, 5.2], [10.15, 5.2]],
};

/* Disc places around the hub. The nearest one is kept for the unknown team. */
export function teamSpots(known, unknown) {
  const ring = [225, 285, 345, 165, 105, 0].map((deg) => {
    const a = (deg * Math.PI) / 180;
    return { x: HUB.x + HUB.reach * Math.cos(a), y: HUB.y + HUB.reach * Math.sin(a) };
  });
  const spots = [{ x: HUB.x, y: HUB.y }, ...ring].slice(0, 6).slice(0, known)
    .map((spot) => ({ ...spot, open: false }));
  const front = HUB.reach * Math.SQRT1_2;
  if (unknown > 0) spots.push({ x: HUB.x + front, y: HUB.y + front, open: true });
  return spots;
}

/* Screen extent of the whole machine at scale 1, cube tops and paper included. */
export const EXTENT = (() => {
  const points = BASE.flatMap(([x, y]) => [project(x, y, 0), project(x, y, -BASE_DEPTH)]);
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
})();

export const CARD_HEIGHT = 90;
export const COMPACT_BELOW = 560;
const INSET = 16;
const BUTTON_ROW = 56;

/*
  Where everything goes in a stage of the given size. Wide stages hold a card in each
  corner of the drawing, joined to its station by a leader. Narrow ones draw the machine
  alone and the cards sit under it.
*/
export function layoutStage(width, height) {
  const compact = width < COMPACT_BELOW;
  const pad = compact ? { x: 6, top: 34, bottom: 10 } : { x: 14, top: 64, bottom: 90 };
  const spanX = EXTENT.right - EXTENT.left;
  const spanY = EXTENT.bottom - EXTENT.top;
  const scale = Math.max(1, Math.min((width - 2 * pad.x) / spanX, (height - pad.top - pad.bottom) / spanY));
  const view = {
    scale,
    ox: (width - spanX * scale) / 2 - EXTENT.left * scale,
    oy: pad.top + (height - pad.top - pad.bottom - spanY * scale) / 2 - EXTENT.top * scale,
  };
  if (compact) return { compact, width, height, view, cards: null, leaders: [] };

  const w = Math.round(Math.min(224, Math.max(184, width * 0.31)));
  const right = width - INSET - w;
  const low = height - INSET - CARD_HEIGHT;
  const cards = {
    draft: { x: INSET, y: INSET, w: w + 60 },
    teams: { x: right, y: BUTTON_ROW + 8, w },
    requests: { x: INSET, y: low, w },
    receipt: { x: right, y: low, w },
  };
  const anchors = {
    draft: project(-3.45, 1.35, PAGE.h + 0.08, view),
    teams: project(HUB.x + 0.79, HUB.y - 0.79, 0.28, view),
    requests: project(1.7, PLATE.y + PLATE.d, 0, view),
    receipt: project(PRINTER.x + PRINTER.w, PRINTER.y + 1.1, 0.3, view),
  };
  const leaders = Object.entries(anchors).map(([name, [ax, ay]]) => {
    const card = cards[name];
    const x = Math.min(card.x + card.w - 18, Math.max(card.x + 18, ax));
    const y = card.y < ay ? card.y + CARD_HEIGHT : card.y;
    return { name, points: Math.abs(x - ax) < 0.5 ? [[x, y], [ax, ay]] : [[x, y], [x, ay], [ax, ay]] };
  });
  return { compact, width, height, view, cards, leaders };
}
