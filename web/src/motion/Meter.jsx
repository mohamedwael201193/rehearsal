import { motion } from 'framer-motion';
import { useFollow } from './useFollow.js';

/*
  A horizontal bar for a real ratio. `tone` is 'ink', 'cobalt', 'emerald' or 'crimson';
  `dark` picks the colours for an obsidian ground. `label` names it for screen readers.
*/
export function Meter({ value, max, tone = 'ink', label, valueText, dark = false, instant = false, className, ...rest }) {
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) || 0 : 0;
  const scaleX = useFollow(ratio, { instant });
  const names = ['meter', `meter-${tone}`, dark && 'meter-dark', className].filter(Boolean).join(' ');
  return (
    <div
      className={names}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max > 0 ? max : 1}
      aria-valuenow={max > 0 ? Math.min(max, Math.max(0, value)) : 0}
      aria-valuetext={valueText}
      {...rest}
    >
      <motion.span className="meter-fill" style={{ scaleX, originX: 0 }} />
    </div>
  );
}

export default Meter;
