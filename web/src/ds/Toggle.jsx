import { motion } from 'framer-motion';
import { SPRING_UI } from '../motion/tokens.js';
import './ds.css';

export function Toggle({ checked, onChange, label, hint, disabled = false, hideLabel = false, testId }) {
  return (
    <label className="ds-toggle" data-disabled={disabled || undefined}>
      <span className="ds-toggle-ctl">
        <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-label={hideLabel ? label : undefined} data-testid={testId} />
        <span className="ds-toggle-track" aria-hidden="true" />
        <motion.span className="ds-toggle-thumb" aria-hidden="true" initial={false} animate={{ x: checked ? 18 : 0 }} transition={SPRING_UI} />
      </span>
      {!hideLabel && <span className="ds-toggle-text">{label}{hint && <small>{hint}</small>}</span>}
    </label>
  );
}
