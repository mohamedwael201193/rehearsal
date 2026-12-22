import { useCallback, useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';

/*
  Draw-once state for a diagram. 'done' is the complete picture and the starting point, so nothing
  depends on a trigger firing. Only an observer that has proved it works (by reporting the element
  as off screen) may arm the drawing, which then plays when the element is scrolled into view.
  `replay` plays it again, but not while it is already playing.
*/
export function useDraw({ threshold = 0.35, busyMs = 1800 } = {}) {
  const ref = useRef(null);
  const reduced = useReducedMotion();
  const [state, setState] = useState({ phase: 'done', run: 0 });
  const playedAt = useRef(-Infinity);

  const play = useCallback(() => {
    if (reduced) return;
    const now = performance.now();
    if (now - playedAt.current < busyMs) return;
    playedAt.current = now;
    setState((s) => ({ phase: 'draw', run: s.run + 1 }));
  }, [reduced, busyMs]);

  useEffect(() => {
    if (reduced || typeof IntersectionObserver === 'undefined') {
      setState((s) => ({ phase: 'done', run: s.run }));
      return undefined;
    }
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      // A tall element can never show a large share of itself, so half a screen of it also counts.
      const enough = entry.intersectionRatio >= threshold
        || entry.intersectionRect.height >= window.innerHeight * 0.5;
      if (entry.isIntersecting && enough) {
        observer.disconnect();
        play();
      } else if (!entry.isIntersecting && entry.boundingClientRect.top > 0) {
        setState((s) => (s.run ? s : { phase: 'armed', run: 0 }));
      }
    }, { threshold: [0, 0.1, 0.2, threshold, 0.6] });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [reduced, threshold, play]);

  return { ref, phase: state.phase, run: state.run, replay: play };
}
