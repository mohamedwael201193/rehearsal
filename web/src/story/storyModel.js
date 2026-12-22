/* Pure scroll story state. Everything follows from the position, so scrolling back rewinds exactly. */

export const HOLD = 0.08;

const FLIPS = new Set(['TIGHTENED', 'NEWLY_BLOCKED', 'LOOSENED']);
const clamp = (n) => (n > 0 ? Math.min(n, 1) : 0);
const byKey = (a, b) => String(a.key).localeCompare(String(b.key), 'en', { numeric: true });

/* Progress 0..1 through a section of the given height holding a sticky stage. */
export function progressOf(top, height, stageHeight, stageTop = 0) {
  const travel = height - stageHeight;
  return travel > 0 ? clamp((stageTop - top) / travel) : 1;
}

/* Fractional number of requests answered; the first and last 8 percent are held. */
export function playheadAt(total, progress) {
  return clamp((clamp(progress) - HOLD) / (1 - 2 * HOLD)) * total;
}

export const answeredAt = (total, progress) => Math.floor(playheadAt(total, progress) + 1e-9);

/* The stage after a whole number of requests has been answered. */
export function stateAfter(result, requests, answered) {
  const ordered = [...requests].sort(byKey);
  const traces = new Map(result.traces.map((trace) => [trace.requestId, trace]));
  const count = Math.max(0, Math.min(ordered.length, answered));
  let changed = 0;
  let cents = 0;
  for (let i = 0; i < count; i += 1) {
    const request = ordered[i];
    if (!FLIPS.has(traces.get(request.id)?.flipDirection)) continue;
    changed += 1;
    if (Number.isFinite(request.amount) && request.currency === 'USD') cents += Math.round(request.amount * 100);
  }
  const request = ordered[Math.max(0, count - 1)] ?? null;
  const trace = request ? traces.get(request.id) ?? null : null;
  return {
    answered: count,
    total: ordered.length,
    request,
    trace,
    clauseId: trace?.matchedClauseId ?? null,
    changed,
    dollars: cents / 100,
  };
}

export function stateAt(result, requests, progress) {
  return {
    playhead: playheadAt(requests.length, progress),
    ...stateAfter(result, requests, answeredAt(requests.length, progress)),
  };
}
