import { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { Icon } from '../../ds/index.js';
import { SPRING_UI } from '../../motion/tokens.js';

const STATE = { yes: ['Matches', 'tick'], no: ['Does not match', 'cross'], open: ['Cannot tell', 'question'] };

export default function Trace({ rows }) {
  const list = useRef(null);
  const at = rows.findIndex((row) => row.decides);
  // Scrolls the list only, never the page.
  useEffect(() => {
    const el = list.current;
    const item = el?.children[at];
    if (!item) return;
    if (item.offsetTop < el.scrollTop) el.scrollTop = item.offsetTop - 4;
    else if (item.offsetTop + item.offsetHeight > el.scrollTop + el.clientHeight) el.scrollTop = item.offsetTop + item.offsetHeight - el.clientHeight + 4;
  }, [at]);
  return (
    <section className="rc-trace" aria-labelledby="rc-trace-title">
      <h2 id="rc-trace-title">Sentence by sentence</h2>
      <motion.ol layoutScroll ref={list} tabIndex={0} aria-label="Sentences in the order they are read">
        {rows.map((row) => (
          <li key={row.id} data-state={row.state} data-decides={row.decides || undefined}>
            {row.decides && <motion.i layoutId="rc-mark" className="rc-mark" transition={SPRING_UI} aria-hidden="true" />}
            <p><b>{row.text}</b><span>{row.fact}{row.decides ? '. This sentence decides.' : ''}</span></p>
            <em><Icon name={STATE[row.state][1]} size={16} />{STATE[row.state][0]}</em>
          </li>
        ))}
      </motion.ol>
    </section>
  );
}
