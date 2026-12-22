import { useEffect, useRef } from 'react';
import { animate, useMotionValue, useReducedMotion } from 'framer-motion';
import { SPRING_VALUE } from './tokens.js';

/* Changes closer together than this come from a drag, so the value must not lag behind. */
const RAPID_MS = 100;

/* A motion value that springs to `target`, or jumps to it while changes arrive in quick succession. */
export function useFollow(target, { instant = false } = {}) {
  const value = useMotionValue(target);
  const changedAt = useRef(-Infinity);
  const reduced = useReducedMotion();

  useEffect(() => {
    if (value.get() === target && !value.isAnimating()) return undefined;
    const now = performance.now();
    const rapid = now - changedAt.current < RAPID_MS;
    changedAt.current = now;
    if (instant || reduced || rapid) {
      value.jump(target);
      return undefined;
    }
    const controls = animate(value, target, SPRING_VALUE);
    return () => controls.stop();
  }, [target, instant, reduced, value]);

  return value;
}
