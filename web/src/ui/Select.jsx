import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './select.css';

const GAP = 4;
const EDGE = 8;
const MAX = 340;

export default function Select({ value, options = [], placeholder = '', onChange, ariaLabel, disabled = false, className = '', variant = 'field', testId, prefix, onDark = false }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const trigger = useRef(null);
  const list = useRef(null);
  const typed = useRef({ text: '', at: 0 });
  const id = useId();
  const selected = options.findIndex((o) => o.value === (value ?? ''));
  const label = selected >= 0 ? options[selected].label : placeholder;
  const shown = open && !disabled && options.length > 0;
  const current = Math.min(active, options.length - 1);

  const openList = (index = Math.max(selected, 0)) => {
    if (disabled || !options.length) return;
    typed.current = { text: '', at: 0 };
    setActive(index);
    setOpen(true);
  };
  const choose = (index) => {
    setOpen(false);
    const option = options[index];
    if (option && option.value !== (value ?? '')) onChange?.(option.value);
  };

  // Placed by hand: the list lives in <body>, clear of clipping and container queries.
  useLayoutEffect(() => {
    const el = list.current;
    if (!shown || !el) return;
    const box = trigger.current.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    const height = window.innerHeight;
    el.style.minWidth = Math.min(box.width, width - 2 * EDGE) + 'px';
    el.style.maxHeight = MAX + 'px';
    const wanted = el.offsetHeight;
    const below = height - box.bottom - GAP - EDGE;
    const above = box.top - GAP - EDGE;
    const up = wanted > below && above > below;
    el.style.maxHeight = Math.max(Math.min(MAX, up ? above : below), 80) + 'px';
    el.style.left = Math.max(EDGE, Math.min(box.left, width - el.offsetWidth - EDGE)) + 'px';
    el.style.top = (up ? Math.max(EDGE, box.top - GAP - el.offsetHeight) : box.bottom + GAP) + 'px';
    el.dataset.side = up ? 'above' : 'below';
  }, [shown, options.length]);

  // Scroll the list only, never the page.
  useLayoutEffect(() => {
    const el = list.current;
    const item = shown && el?.children[current];
    if (!item) return;
    if (item.offsetTop < el.scrollTop) el.scrollTop = item.offsetTop - 6;
    else if (item.offsetTop + item.offsetHeight > el.scrollTop + el.clientHeight) el.scrollTop = item.offsetTop + item.offsetHeight - el.clientHeight + 6;
  }, [shown, current]);

  useEffect(() => {
    if (!shown) return undefined;
    const close = () => setOpen(false);
    const wrap = trigger.current.closest('label');
    const outside = (e) => {
      if (trigger.current.contains(e.target) || list.current?.contains(e.target) || wrap?.contains(e.target)) return;
      close();
    };
    // Close when the trigger really moves; a scroll that was already finishing must not shut a new list.
    const at = trigger.current.getBoundingClientRect();
    const scrolled = (e) => {
      if (list.current?.contains(e.target)) return;
      const now = trigger.current.getBoundingClientRect();
      if (Math.abs(now.top - at.top) > 2 || Math.abs(now.left - at.left) > 2) close();
    };
    // Pressing a wrapping label must not blur the trigger, or its click would reopen the list.
    const keepFocus = (e) => e.preventDefault();
    wrap?.addEventListener('mousedown', keepFocus);
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('scroll', scrolled, true);
    window.addEventListener('resize', close);
    return () => {
      wrap?.removeEventListener('mousedown', keepFocus);
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('scroll', scrolled, true);
      window.removeEventListener('resize', close);
    };
  }, [shown]);

  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);

  const typeahead = (char) => {
    const now = Date.now();
    const buffer = (now - typed.current.at < 500 ? typed.current.text : '') + char.toLowerCase();
    typed.current = { text: buffer, at: now };
    // One letter repeated cycles through matches.
    const repeat = [...buffer].every((c) => c === buffer[0]);
    const query = repeat ? buffer[0] : buffer;
    const from = shown ? current : Math.max(selected, 0);
    const start = repeat ? from + 1 : from;
    for (let i = 0; i < options.length; i++) {
      const at = (start + i) % options.length;
      if (String(options[at].label).toLowerCase().startsWith(query)) {
        if (!shown) setOpen(true);
        setActive(at);
        return;
      }
    }
  };

  const onKeyDown = (e) => {
    if (disabled) return;
    const { key } = e;
    const typing = typed.current.text && Date.now() - typed.current.at < 500;
    if (key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && (key !== ' ' || typing)) {
      e.preventDefault();
      typeahead(key);
      return;
    }
    if (!shown) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) { e.preventDefault(); openList(); }
      return;
    }
    if (key === 'Tab') { setOpen(false); return; }
    const moves = { ArrowDown: Math.min(current + 1, options.length - 1), ArrowUp: Math.max(current - 1, 0), Home: 0, End: options.length - 1 };
    if (key in moves) { e.preventDefault(); setActive(moves[key]); }
    else if (key === 'Enter' || key === ' ') { e.preventDefault(); choose(current); }
    else if (key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); }
  };

  // Events from the portal still bubble through React and the document; keep them here.
  const hold = (e) => { e.preventDefault(); e.stopPropagation(); };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        role="combobox"
        className={['ui-select', 'ui-select--' + variant, onDark && 'ui-select--dark', className].filter(Boolean).join(' ')}
        aria-haspopup="listbox"
        aria-expanded={shown}
        aria-controls={shown ? id : undefined}
        aria-activedescendant={shown ? `${id}-${current}` : undefined}
        aria-label={[ariaLabel, label].filter(Boolean).join(': ')}
        disabled={disabled}
        data-testid={testId}
        onClick={() => { trigger.current.focus({ preventScroll: true }); if (shown) setOpen(false); else openList(); }}
        onKeyDown={onKeyDown}
        onKeyUp={(e) => { if (e.key === ' ') e.preventDefault(); }}
        onBlur={() => setOpen(false)}
      >
        {prefix && <span className="ui-select-prefix">{prefix}</span>}
        <span className="ui-select-value" data-empty={selected < 0 || undefined}>{label}</span>
        <svg className="ui-select-chevron" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
          <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {shown && createPortal(
        <div ref={list} id={id} role="listbox" aria-label={ariaLabel} className={onDark ? 'ui-select-list is-dark' : 'ui-select-list'} onPointerDown={hold} onMouseDown={hold} onClick={hold}>
          {options.map((o, i) => (
            <div
              key={o.value}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === selected}
              className="ui-select-option"
              data-active={i === current || undefined}
              data-value={o.value}
              onPointerMove={() => { if (i !== current) setActive(i); }}
              onClick={(e) => { hold(e); choose(i); }}
            >
              <svg className="ui-select-check" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
                <path d="m2 6.5 2.8 2.8L10 3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="ui-select-option-label">{o.label}</span>
              {o.hint && <span className="ui-select-hint">{o.hint}</span>}
            </div>
          ))}
        </div>,
        document.body
      )}
    </>
  );
}
