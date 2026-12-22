import { VERDICTS, VERDICT_LABEL } from '../format.js';

const SHAPES = { LOOSENED: 'circle', TIGHTENED: 'diamond', NEWLY_BLOCKED: 'square', UNDECIDED: 'question', UNCHANGED: 'dot' };
const byKey = (a, b) => String(a.key).localeCompare(String(b.key), 'en', { numeric: true });
const crisp = (value) => Math.round(value) + 0.5;

export const NARROW_BELOW = 600;
export const PHONE_SLOT = 14;

/*
  Pure layout: one column per request in key order. A note is answered once the playhead reaches its centre.
  `width` is the whole score. Answer names and counts take `labelWidth` of it; every x below is inside
  the plot to the right of that column, so a label can never share space with a note or stem.
  When narrow the slots are 14px and the plot (`width` in the result) scrolls.
*/
export function scoreModel({ requests = [], traces = [], width = 960, playhead, compact = false, firstReview }) {
  const narrow = width < NARROW_BELOW;
  const labelWidth = narrow ? 92 : 128;
  const gap = narrow ? 38 : compact ? 36 : 46;
  const pad = 8;
  const top = 20;
  const sorted = [...requests].sort(byKey);
  const count = sorted.length;
  const view = Math.max(1, width - labelWidth);
  const fit = count ? Math.max(1, view - pad * 2) / count : view;
  const slot = Math.max(narrow ? PHONE_SLOT : 5, fit);
  const plotWidth = Math.max(view, Math.ceil(pad * 2 + slot * count - 0.001));
  const head = playhead === undefined || playhead === null ? count : Math.min(count, Math.max(0, playhead));
  // The dashed line sits apart from the four answers.
  const ys = VERDICTS.map((v, i) => crisp(top + i * gap + (v === 'UNDECIDED' ? gap * 0.3 : 0)));
  const yOf = Object.fromEntries(VERDICTS.map((v, i) => [v, ys[i]]));
  const traceOf = new Map(traces.map((t) => [t.requestId, t]));
  const totals = Object.fromEntries(VERDICTS.map((v) => [v, 0]));

  const notes = sorted.map((request, index) => {
    const trace = traceOf.get(request.id);
    const outcome = trace?.rehearsedOutcome ?? 'UNDECIDED';
    const previous = trace?.previousOutcome ?? request.previousOutcome ?? null;
    const known = previous !== null && yOf[previous] !== undefined;
    const answered = head >= index + 0.5;
    const line = answered || !known ? outcome : previous;
    const changed = answered && (Boolean(trace?.flipped) || (known && outcome === 'UNDECIDED' && previous !== 'UNDECIDED'));
    let direction = 'UNCHANGED';
    if (answered && outcome === 'UNDECIDED') direction = 'UNDECIDED';
    else if (changed) direction = trace.flipDirection;
    totals[line] += 1;
    return {
      id: request.id, key: request.key, summary: request.summary ?? '', amount: request.amount, currency: request.currency, percent: request.percent, days: request.days, attendees: request.attendees,
      index, x: pad + slot * (index + 0.5), y: yOf[line], line, outcome, previous, answered, changed, direction,
      shape: SHAPES[direction] ?? 'dot',
      fromY: changed && known ? yOf[previous] : null, pending: !answered && !known,
    };
  });

  return {
    narrow, gap, slot, labelWidth,
    viewWidth: view,
    width: plotWidth,
    height: Math.round(yOf.UNDECIDED + 18),
    size: Math.max(8, Math.min(narrow ? 11 : 13, slot + 2)),
    dot: Math.max(1.75, Math.min(3, slot * 0.3)),
    playheadX: head < count ? crisp(pad + slot * head) : null,
    lines: VERDICTS.map((v) => ({ verdict: v, label: (v === 'NEEDS_FINANCE' && firstReview) || VERDICT_LABEL[v], y: yOf[v], count: totals[v], dashed: v === 'UNDECIDED' })),
    notes,
  };
}

/* Where the plot should scroll so that x is comfortably in view. Null means leave it alone. */
export function followScroll(x, scrollLeft, view, plotWidth, margin = 42) {
  if (plotWidth <= view) return null;
  if (x >= scrollLeft + margin && x <= scrollLeft + view - margin) return null;
  return Math.round(Math.max(0, Math.min(plotWidth - view, x - view / 2)));
}

/* The note nearest to a point: the column counts most, then the height, with changed notes slightly favoured. */
export function nearestNote(notes, x, y) {
  let best = null;
  let score = Infinity;
  for (const note of notes) {
    const dy = Math.min(Math.abs(note.y - y), note.fromY === null ? Infinity : Math.abs(note.fromY - y) + 4);
    const value = (note.x - x) ** 2 + (dy * 0.45) ** 2 - (note.changed ? 6 : 0);
    if (value < score) { best = note; score = value; }
  }
  return best;
}

export function describeScore(model) {
  const changed = model.notes.filter((n) => n.changed && n.outcome !== 'UNDECIDED').length;
  const lines = model.lines.map((l) => `${l.label} ${l.count}`).join(', ');
  return `${model.notes.length} past requests. ${changed} answers change. Now: ${lines}.`;
}
