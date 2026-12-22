import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useReducedMotion } from 'framer-motion';

/* One switch for every loop that runs on its own (hero flow, marquees). */
const Context = createContext({ paused: false, toggle: () => {} });

const watchVisibility = (onChange) => {
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
};
const isHidden = () => document.hidden;

export function AmbientProvider({ children }) {
  const [paused, setPaused] = useState(false);
  const toggle = useCallback(() => setPaused((p) => !p), []);
  const value = useMemo(() => ({ paused, toggle }), [paused, toggle]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/*
  paused: the visitor's choice, for the pause button's label.
  running: loops may play (not paused, tab visible, motion allowed).
  reduced: the system asks for reduced motion.
*/
export function useAmbient() {
  const { paused, toggle } = useContext(Context);
  const hidden = useSyncExternalStore(watchVisibility, isHidden, () => false);
  const reduced = Boolean(useReducedMotion());
  return { paused, toggle, reduced, running: !paused && !hidden && !reduced, useLoop };
}

/* True while the loop inside `ref` should play: ambient running and the element on screen. */
export function useLoop(ref) {
  const { running } = useAmbient();
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') {
      setSeen(true);
      return undefined;
    }
    const observer = new IntersectionObserver((entries) => setSeen(entries[entries.length - 1].isIntersecting));
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return running && seen;
}
