import { motion } from 'framer-motion';
import { EASE_DRAW } from '../motion/tokens.js';

/* A path that draws itself according to the diagram's draw state (see useDraw). */
export function Stroke({ draw, d, delay = 0, duration = 0.8, ...rest }) {
  const hidden = { pathLength: 0, opacity: 0 };
  return (
    <motion.path
      key={draw.run}
      d={d}
      fill="none"
      initial={draw.phase === 'done' ? false : hidden}
      animate={draw.phase === 'armed' ? hidden : { pathLength: 1, opacity: 1 }}
      transition={{ duration, ease: EASE_DRAW, delay, opacity: { duration: 0.01, delay } }}
      {...rest}
    />
  );
}

export default Stroke;
