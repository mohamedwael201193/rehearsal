/* Pure playback state. The playhead counts answered requests and may be fractional. */

export const PASS_MS = 7000;
export const VIEW_SHARE = 0.4;

const clamp = (n, max) => (n > 0 ? Math.min(n, max) : 0);

/* At rest the playhead is at the end, so everything reads complete. */
export const restingState = (total) => ({ total, head: total, playing: false, touched: false, autoplayed: false });

export const answeredOf = (s) => Math.floor(clamp(s.head, s.total) + 1e-9);

/* A different number of requests: stay at the end if resting there, else keep the playhead. */
export function retotal(s, total) {
  if (total === s.total) return s;
  const resting = !s.playing && s.head >= s.total;
  const head = resting ? total : Math.min(s.head, total);
  return { ...s, total, head, playing: s.playing && head < total };
}

export const touch = (s) => (s.touched ? s : { ...s, touched: true });

export const pause = (s) => ({ ...s, playing: false, touched: true });

export function play(s, { reduced = false } = {}) {
  if (!s.total) return touch(s);
  if (reduced) return { ...s, head: s.total, playing: false, touched: true };
  return { ...s, head: s.head >= s.total ? 0 : s.head, playing: true, touched: true };
}

export const toggle = (s, options) => (s.playing ? pause(s) : play(s, options));

export const seek = (s, n) => ({ ...s, head: clamp(Number(n), s.total), playing: false, touched: true });

export function tick(s, ms) {
  if (!s.playing) return s;
  const head = clamp(s.head + (ms * s.total) / PASS_MS, s.total);
  return { ...s, head, playing: head < s.total };
}

/* How much of the element shows, against what could show: its height or the screen's. */
export function shareInView(visible, height, viewport) {
  const most = Math.min(height, viewport || height);
  return most > 0 ? visible / most : 0;
}

/* The one pass that starts by itself. */
export function autoplay(s, { share, reduced = false }) {
  if (reduced || s.touched || s.autoplayed || !s.total || !(share >= VIEW_SHARE)) return s;
  return { ...s, head: 0, playing: true, autoplayed: true };
}
