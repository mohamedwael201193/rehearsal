import { useEffect, useId, useRef } from 'react';
import { motion } from 'framer-motion';
import { SPRING_UI } from '../motion/tokens.js';
import './ds.css';

/* options: [{ value, label, count? }] */
export function Segmented({ value, onChange, options, ariaLabel, onDark = false, disabled = false }) {
  const id = useId();
  const box = useRef(null);
  const selected = options.findIndex((o) => o.value === value);

  // Keep the chosen one in view without ever scrolling the page.
  useEffect(() => {
    const el = box.current;
    const item = el?.querySelector('[aria-pressed="true"]');
    if (!item) return;
    if (item.offsetLeft < el.scrollLeft) el.scrollLeft = item.offsetLeft - 4;
    else if (item.offsetLeft + item.offsetWidth > el.scrollLeft + el.clientWidth) el.scrollLeft = item.offsetLeft + item.offsetWidth - el.clientWidth + 4;
  }, [value]);

  const onKeyDown = (e) => {
    const buttons = [...box.current.querySelectorAll('button')];
    const from = buttons.indexOf(document.activeElement);
    const last = options.length - 1;
    const to = { ArrowRight: from === last ? 0 : from + 1, ArrowDown: from === last ? 0 : from + 1, ArrowLeft: from <= 0 ? last : from - 1, ArrowUp: from <= 0 ? last : from - 1, Home: 0, End: last }[e.key];
    if (to === undefined || from < 0) return;
    e.preventDefault();
    buttons[to].focus({ preventScroll: true });
    onChange(options[to].value);
  };

  return (
    <motion.div ref={box} layoutScroll className="ds-seg" role="group" aria-label={ariaLabel} data-dark={onDark || undefined} onKeyDown={onKeyDown}>
      {options.map((o, i) => (
        <button key={o.value} type="button" aria-pressed={i === selected} tabIndex={i === Math.max(selected, 0) ? 0 : -1} disabled={disabled} onClick={() => onChange(o.value)}>
          {i === selected && <motion.span layoutId={`${id}pill`} className="ds-seg-pill" style={{ borderRadius: 999 }} transition={SPRING_UI} aria-hidden="true" />}
          <span className="ds-seg-text">{o.label}{o.count != null && <b>{o.count}</b>}</span>
        </button>
      ))}
    </motion.div>
  );
}
