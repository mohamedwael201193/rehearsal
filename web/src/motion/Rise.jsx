import { motion, useReducedMotion } from 'framer-motion';
import { EASE } from './tokens.js';

const STAGGER = 0.045;

/*
  A headline whose words rise out of a mask on mount.
  Screen readers get one plain string: `text` if it is a string, else the lines joined.
*/
export function Rise({ as: Tag = 'h2', text, lines, className, delay = 0, ...rest }) {
  const reduced = useReducedMotion();
  const spoken = typeof text === 'string' ? text : lines.join(' ');
  let index = 0;
  return (
    <Tag className={className} {...rest}>
      <span className="visually-hidden">{spoken}</span>
      <span aria-hidden="true">
        {lines.map((line, row) => (
          <span className="rise-line" key={row}>
            {line.split(' ').flatMap((word, i) => {
              const at = delay + STAGGER * index++;
              const masked = (
                <span className="rise-mask" key={i}>
                  <motion.span
                    className="rise-word"
                    initial={reduced ? false : { y: '105%' }}
                    animate={{ y: '0%' }}
                    transition={{ duration: 0.8, ease: EASE, delay: at }}
                  >
                    {word}
                  </motion.span>
                </span>
              );
              return i ? [' ', masked] : [masked];
            })}
          </span>
        ))}
      </span>
    </Tag>
  );
}

export default Rise;
