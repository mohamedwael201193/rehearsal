import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { useMotionValue } from 'framer-motion';
import { stateAfter } from '../story/storyModel.js';
import * as model from './playbackModel.js';

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const THRESHOLDS = Array.from({ length: 101 }, (_, i) => i / 100);
/* A stalled frame (hidden tab, long task) must not skip the pass forward. */
const LONGEST_FRAME_MS = 100;

/*
  The playhead over the current requests. React renders only when `answered` or `playing`
  changes; `headMotion` carries the fractional playhead (in request units) every frame.

  `attach` is a callback ref for the dashboard element: <div ref={playback.attach}>.
  It plays once by itself when 40% of that element (or 40% of the screen, if the element is
  taller) is first in view; never under reduced motion, and never after a click, key press or
  input inside it, or any call to play, pause, toggle or seek.
*/
export function usePlayback(r) {
  const total = r.requests?.length ?? 0;
  const store = useRef(null);
  store.current ??= model.restingState(total);
  const headMotion = useMotionValue(total);
  const share = useRef(0);
  const [, render] = useReducer((n) => n + 1, 0);

  const commit = useCallback((next) => {
    const previous = store.current;
    if (next === previous) return;
    store.current = next;
    headMotion.set(next.head);
    if (model.answeredOf(next) !== model.answeredOf(previous) || next.playing !== previous.playing
      || next.total !== previous.total) render();
  }, [headMotion]);

  const current = model.retotal(store.current, total);
  const answered = model.answeredOf(current);
  const { playing } = current;

  const tryAutoplay = useCallback(() => {
    commit(model.autoplay(store.current, { share: share.current, reduced: reducedMotion() }));
  }, [commit]);

  useEffect(() => {
    commit(model.retotal(store.current, total));
    tryAutoplay();
  }, [total, commit, tryAutoplay]);

  useEffect(() => {
    if (!playing) return undefined;
    let last = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const ms = Math.min(Math.max(now - last, 0), LONGEST_FRAME_MS);
      last = now;
      commit(model.tick(store.current, ms));
      if (store.current.playing) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, commit]);

  const attach = useCallback((node) => {
    if (!node) return undefined;
    const touched = () => commit(model.touch(store.current));
    const events = ['click', 'keydown', 'input'];
    events.forEach((name) => node.addEventListener(name, touched, true));
    let observer = null;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver((entries) => {
        const entry = entries[entries.length - 1];
        share.current = entry.isIntersecting ? model.shareInView(
          entry.intersectionRect.height, entry.boundingClientRect.height, window.innerHeight,
        ) : 0;
        tryAutoplay();
      }, { threshold: THRESHOLDS });
      observer.observe(node);
    }
    return () => {
      events.forEach((name) => node.removeEventListener(name, touched, true));
      observer?.disconnect();
    };
  }, [commit, tryAutoplay]);

  const actions = useMemo(() => ({
    play: () => commit(model.play(store.current, { reduced: reducedMotion() })),
    pause: () => commit(model.pause(store.current)),
    toggle: () => commit(model.toggle(store.current, { reduced: reducedMotion() })),
    seek: (n) => commit(model.seek(store.current, n)),
  }), [commit]);

  const state = useMemo(
    () => (r.result ? stateAfter(r.result, r.requests, answered) : null),
    [r.result, r.requests, answered],
  );

  return {
    total, answered, playing, finished: !playing && answered >= total, state, headMotion, attach, ...actions,
  };
}

export default usePlayback;
