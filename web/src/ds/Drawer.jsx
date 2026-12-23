import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useIsPresent } from 'framer-motion';
import { SPRING_UI, EASE } from '../motion/tokens.js';
import { Icon } from './Icon.jsx';
import './ds.css';

const PHONE = '(max-width: 639px)';
const watchPhone = (notify) => {
  const query = window.matchMedia?.(PHONE);
  query?.addEventListener('change', notify);
  return () => query?.removeEventListener('change', notify);
};
const isPhone = () => window.matchMedia?.(PHONE).matches ?? false;

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';
/* Open drawers, newest last: only the top one answers the keyboard. */
const stack = [];
let overflowBefore = '';

export function Drawer({ open, ...props }) {
  if (typeof document === 'undefined') return null;
  return createPortal(<AnimatePresence>{open && <Panel key="drawer" {...props} />}</AnimatePresence>, document.body);
}

function Panel({ onClose, title, subtitle, footer, children, width = 520, side = 'right', testId, bare = false, className = '' }) {
  const phone = useSyncExternalStore(watchPhone, isPhone, () => false);
  const place = side === 'right' && phone ? 'bottom' : side;
  const present = useIsPresent();
  const panel = useRef(null);
  const closeButton = useRef(null);
  const heading = useId();
  const [opener] = useState(() => document.activeElement);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!present) return undefined;
    const me = {};
    if (!stack.length) { overflowBefore = document.body.style.overflow; document.body.style.overflow = 'hidden'; }
    stack.push(me);
    if (!panel.current.contains(document.activeElement)) (closeButton.current ?? panel.current).focus({ preventScroll: true });
    const key = (e) => {
      if (stack[stack.length - 1] !== me || e.defaultPrevented) return;
      if (e.key === 'Escape') { close.current?.(); return; }
      if (e.key !== 'Tab') return;
      const items = [...panel.current.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length);
      const first = items[0];
      const last = items[items.length - 1];
      const inside = panel.current.contains(document.activeElement);
      if (e.shiftKey && (!inside || document.activeElement === first)) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && (!inside || document.activeElement === last)) { e.preventDefault(); first?.focus(); }
    };
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', key);
      stack.splice(stack.indexOf(me), 1);
      if (!stack.length) document.body.style.overflow = overflowBefore;
      if (opener?.isConnected) opener.focus?.({ preventScroll: true });
    };
  }, [present, opener]);

  const away = place === 'bottom' ? { y: '100%' } : { x: place === 'left' ? '-100%' : '100%' };
  return (
    <div className="ds-drawer-root" data-side={place} style={present ? undefined : { pointerEvents: 'none' }}>
      <motion.button type="button" className="ds-scrim" aria-label="Close" tabIndex={-1} onClick={onClose}
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.22, ease: EASE }} />
      <motion.section ref={panel} className={`ds-drawer ${className}`.trim()} role="dialog" aria-modal="true" aria-labelledby={bare ? undefined : heading} aria-label={bare ? title : undefined} tabIndex={-1} style={{ '--w': `${width}px` }} data-testid={testId}
        initial={away} animate={{ x: 0, y: 0 }} exit={away} transition={SPRING_UI}>
        {bare ? children : (<>
          <header>
            <div><h2 id={heading}>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
            <button type="button" ref={closeButton} className="ds-icon-btn" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
          </header>
          <div className="ds-drawer-body">{children}</div>
          {footer && <footer>{footer}</footer>}
        </>)}
      </motion.section>
    </div>
  );
}
