import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { EASE } from './tokens.js';

const STAGGER = 0.06;
const FALLBACK_MS = 2000;

/*
  Fades and lifts its content in, once, when it is scrolled to.
  An observer reports as soon as it starts watching. If none has reported within two
  seconds it is not working, and the content is shown without it.
*/
export function Reveal({ as = 'div', delay = 0, index = 0, className, children, onFocus, ...rest }) {
  const ref = useRef(null);
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(() => typeof IntersectionObserver === 'undefined');
  const Tag = motion[as];

  useEffect(() => {
    if (shown) return undefined;
    const fallback = setTimeout(() => setShown(true), FALLBACK_MS);
    const observer = new IntersectionObserver((entries) => {
      clearTimeout(fallback);
      // Content already scrolled past is shown too.
      if (entries.some((e) => e.isIntersecting || e.boundingClientRect.bottom < 0)) setShown(true);
    });
    observer.observe(ref.current);
    return () => {
      clearTimeout(fallback);
      observer.disconnect();
    };
  }, [shown]);

  const hidden = { opacity: 0, y: 20 };
  return (
    <Tag
      ref={ref}
      className={className}
      initial={reduced ? false : hidden}
      animate={shown || reduced ? { opacity: 1, y: 0 } : hidden}
      transition={{ duration: 0.6, ease: EASE, delay: delay + STAGGER * index }}
      onFocus={(event) => { setShown(true); onFocus?.(event); }}
      {...rest}
    >
      {children}
    </Tag>
  );
}

export default Reveal;
