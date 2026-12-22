import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { SPRING_UI } from '../motion/tokens.js';
import { formatThreshold } from '../../../src/engine/units.js';
import { parseAmount, sliderSpec } from './model.js';

const PHONE = '(max-width: 720px)';

// Anchored under its token on wide screens, a bottom sheet on phones. The token is looked up by key
// each time, so re-rendering the sentence never loses the anchor or the focus target.
export default function ValuePopover({ anchorKey, rootRef, kind, value, teams, currency, per, sentence, onPreview, onCommit, onClose }) {
  const ref = useRef(null);
  const numeric = kind !== 'team';
  const unit = kind === 'cap' ? 'amount' : kind;
  const [spec] = useState(() => (numeric ? sliderSpec(value, unit) : null));
  const show = (n) => formatThreshold(n, unit, { currency: currency ?? 'USD' });
  const name = kind === 'percent' ? 'Percentage' : kind === 'days' ? 'Days' : kind === 'hours' ? 'Hours' : kind === 'cap' ? 'Period limit' : `Amount${per ? ` per ${per}` : ''}`;
  const unitWords = kind === 'percent' ? 'percent' : kind === 'days' || kind === 'hours' ? kind : { EUR: 'euros', GBP: 'pounds' }[currency] ?? 'dollars';
  const limit = (n) => Math.max(0, kind === 'percent' ? Math.min(100, n) : n);
  const [typed, setTyped] = useState(null);
  const anchor = useCallback(() => rootRef.current?.querySelector(`[data-token="${anchorKey}"]`), [rootRef, anchorKey]);
  const close = useCallback((refocus) => {
    onCommit();
    onClose();
    if (refocus) requestAnimationFrame(() => anchor()?.focus());
  }, [onCommit, onClose, anchor]);

  useLayoutEffect(() => {
    const place = () => {
      const el = ref.current;
      const token = anchor();
      const root = rootRef.current;
      if (!el || !token || !root || window.matchMedia(PHONE).matches) return;
      const t = token.getBoundingClientRect();
      const box = root.getBoundingClientRect();
      const left = Math.max(0, Math.min(t.left - box.left - 16, box.width - el.offsetWidth));
      const above = t.bottom + el.offsetHeight + 12 > window.innerHeight && t.top - el.offsetHeight - 12 > 0;
      el.style.setProperty('--x', `${left}px`);
      el.style.setProperty('--y', `${(above ? t.top - el.offsetHeight - 8 : t.bottom + 8) - box.top}px`);
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  });

  // Bring the result line and score into view, above the sheet on phones.
  useEffect(() => {
    ref.current?.querySelector('[data-first]')?.focus({ preventScroll: true });
    const head = rootRef.current?.querySelector('.ws-head');
    if (!head) return;
    if (window.matchMedia(PHONE).matches) {
      const limit = window.innerHeight - ref.current.offsetHeight - 8;
      const box = head.getBoundingClientRect();
      window.scrollBy({ top: Math.min(box.bottom - limit, box.top - 8) });
    } else head.scrollIntoView({ block: 'nearest' });
  }, [rootRef]);

  useEffect(() => {
    const down = (e) => {
      if (ref.current?.contains(e.target) || anchor()?.contains(e.target)) return;
      close(false);
    };
    const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(true); } };
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('keydown', key);
    };
  }, [close, anchor]);

  const step = (next) => { setTyped(null); onPreview(limit(next)); onCommit(); };
  const submit = () => {
    const next = typed === null ? null : parseAmount(typed, unit);
    setTyped(null);
    if (next !== null && next !== value) { onPreview(next); onCommit(); }
  };

  return (
    <div ref={ref} className="ws-pop" role="dialog" aria-label={numeric ? `Change ${name.toLowerCase()}` : 'Change team'}>
      <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={SPRING_UI}>
      <p className="ws-pop-sentence">{sentence}</p>
      {numeric ? (
        <>
          <div className="ws-pop-row">
            <button type="button" className="ws-step" aria-label={`Lower by ${show(spec.step)}`} onClick={() => step(value - spec.step)}>−</button>
            <input
              className="ws-pop-value" inputMode="decimal" aria-label={`${name} in ${unitWords}`}
              value={typed ?? show(value)}
              onChange={(e) => setTyped(e.target.value)}
              onBlur={submit}
              onKeyDown={(e) => { if (e.key === 'Enter') submit(); }}
            />
            <button type="button" className="ws-step" aria-label={`Raise by ${show(spec.step)}`} onClick={() => step(value + spec.step)}>+</button>
          </div>
          <input
            data-first type="range" className="ws-slider" aria-label={name} aria-valuetext={show(value)}
            min={spec.min} max={Math.max(spec.max, value)} step={spec.step} value={value}
            onChange={(e) => { setTyped(null); onPreview(Number(e.target.value)); }}
            onPointerUp={onCommit} onPointerCancel={onCommit} onKeyUp={onCommit} onBlur={onCommit}
          />
          {per && <p className="ws-small">Per {per}</p>}
        </>
      ) : (
        <ul className="ws-teams">
          {teams.map((team) => (
            <li key={team}>
              <button
                type="button" data-first={team === value ? true : undefined} aria-pressed={team === value}
                onClick={() => { if (team !== value) onPreview(team); close(true); }}
              >{team}</button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="ws-link ws-pop-done" onClick={() => close(true)}>Done</button>
      </motion.div>
    </div>
  );
}
