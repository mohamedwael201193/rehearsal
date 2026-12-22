import { useEffect, useRef } from 'react';
import { animate, motion, useReducedMotion, useTransform } from 'framer-motion';
import { EASE } from './tokens.js';
import { useFollow } from './useFollow.js';

const plain = (n) => n.toLocaleString('en-US');

/*
  A figure that springs to its new value. The first paint shows the value itself.
  `countOnEnter` also counts up from zero the first time it is seen.
  Screen readers only ever get the final value, from the label, so the figure is in the text once.
*/
export function Counter({ value, format = plain, className, instant = false, countOnEnter = false, ...rest }) {
  const ref = useRef(null);
  const reduced = useReducedMotion();
  const current = useFollow(value, { instant });
  const latest = useRef(value);
  latest.current = value;
  const step = Number.isInteger(value) ? 1 : 100;
  // Steps in between are rounded like the target; the last one is the value itself.
  const shown = useTransform(current, (n) => format(n === value ? value : Math.round(n * step) / step));

  useEffect(() => {
    if (!countOnEnter || reduced || typeof IntersectionObserver === 'undefined') return undefined;
    let controls = null;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      observer.disconnect();
      current.jump(0);
      controls = animate(current, latest.current, { duration: 1.2, ease: EASE });
    }, { threshold: 0.4 });
    observer.observe(ref.current);
    return () => {
      observer.disconnect();
      controls?.stop();
    };
  }, [countOnEnter, reduced, current]);

  return (
    <span ref={ref} className={className ? `counter ${className}` : 'counter'} role="img" aria-label={format(value)} {...rest}>
      <motion.span aria-hidden="true">{shown}</motion.span>
    </span>
  );
}

export default Counter;
