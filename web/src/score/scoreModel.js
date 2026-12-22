import { VERDICTS, VERDICT_LABEL } from '../format.js';

const SHAPES = { LOOSENED: 'circle', TIGHTENED: 'diamond', NEWLY_BLOCKED: 'square', UNDECIDED: 'question', UNCHANGED: 'dot' };
const byKey = (a, b) => String(a.key).localeCompare(String(b.key), 'en', { numeric: true });
const crisp = (value) => Math.round(value) + 0.5;

/* Pure layout: one column per request in key order. A note is answered once the playhead reaches its centre. */
export function scoreModel({ requests = [], traces = [], width = 960, playhead, compact = false }) {
  const narrow = width < 560;
  const gap = narrow ? 34 : compact ? 36 : 44;
  const left = narrow ? 2 : 128;
  const right = narrow ? 2 : 8;
  const top = narrow ? 30 : 22;
  const sorted = [...requests].sort(byKey);
  const count = sorted.length;
  const room = Math.max(1, width - left - right);
  const slot = count ? Math.max(5, room / count) : room;
  const fullWidth = Math.max(width, Math.ceil(left + right + slot * count - 0.001));
  const head = playhead === undefined || playhead === null ? count : Math.min(count, Math.max(0, playhead));
  // The dashed line sits apart from the four answers.
  const ys = VERDICTS.map((v, i) => crisp(top + i * gap + (v === 'UNDECIDED' ? gap * 0.35 : 0)));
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
      id: request.id, key: request.key, summary: request.summary ?? '', amount: request.amount, currency: request.currency,
      index, x: left + slot * (index + 0.5), y: yOf[line], line, outcome, previous, answered, changed, direction,
      shape: SHAPES[direction] ?? 'dot',
      fromY: changed && known ? yOf[previous] : null, pending: !answered && !known,
    };
  });

  return {
    narrow, gap, left, right, slot,
    width: fullWidth,
    height: Math.round(yOf.UNDECIDED + 18),
    size: Math.max(8, Math.min(13, slot + 2)),
    dot: Math.max(1.75, Math.min(3, slot * 0.3)),
    playheadX: head < count ? crisp(left + slot * head) : null,
    lines: VERDICTS.map((v) => ({ verdict: v, label: VERDICT_LABEL[v], y: yOf[v], count: totals[v], dashed: v === 'UNDECIDED' })),
    notes,
  };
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
