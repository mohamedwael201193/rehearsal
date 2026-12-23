import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';

/*
  Content eases in each time it is scrolled to, from below going down and from above going up.
  It is hidden only after an observer has said it is off screen, so a missing observer,
  a focused control or reduced motion always leaves it visible.
*/
export function Appear({ as: Tag = 'div', className = '', delay = 0, children, ...rest }) {
  const ref = useRef(null);
  const reduced = useReducedMotion();
  const [away, setAway] = useState(null);
  useEffect(() => {
    if (reduced || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver((entries) => {
      const e = entries[entries.length - 1];
      setAway(e.isIntersecting ? null : e.boundingClientRect.top > 0 ? 'below' : 'above');
    }, { rootMargin: '-24px 0px' });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [reduced]);
  return (
    <Tag
      ref={ref}
      className={`site-appear ${className}`}
      data-away={reduced ? undefined : away ?? undefined}
      style={delay ? { '--delay': `${delay}ms` } : undefined}
      onFocus={() => setAway(null)}
      {...rest}
    >
      {children}
    </Tag>
  );
}

export function useMedia(query) {
  const read = () => window.matchMedia?.(query).matches ?? false;
  const [on, setOn] = useState(read);
  useEffect(() => {
    const list = window.matchMedia?.(query);
    if (!list) return undefined;
    const change = () => setOn(list.matches);
    change();
    list.addEventListener('change', change);
    return () => list.removeEventListener('change', change);
  }, [query]);
  return on;
}

export function SectionHead({ id, title, children }) {
  return (
    <Appear className="site-head">
      <h2 id={id}>{title}</h2>
      {children && <p>{children}</p>}
    </Appear>
  );
}
