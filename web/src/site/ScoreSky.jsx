import { useEffect, useRef, useState } from 'react';
import { scoreNotes } from '../printer/receiptModel.js';

const GAP = 24;
const mix = (a, b, t) => a + (b - a) * t;

/* One cubic sweep across the whole sky; the five lines are the same curve, offset downwards. */
function curve(w, h, foot) {
  const narrow = w < 700;
  // The bottom of the sweep passes just under the buttons, so no note sits on the words.
  const belly = (foot + 62 - 0.125 * h * 0.54) / 0.75;
  const p = narrow
    ? [[-40, foot + 30], [w * 0.25, foot + 92], [w * 0.7, foot + 56], [w + 40, foot - 6]]
    : [[-60, h * 0.34], [w * 0.2, belly], [w * 0.7, belly], [w + 60, h * 0.2]];
  const gap = narrow ? 13 : GAP;
  const at = (t, line) => {
    const u = 1 - t;
    const f = (k) => u * u * u * p[0][k] + 3 * u * u * t * p[1][k] + 3 * u * t * t * p[2][k] + t * t * t * p[3][k];
    return [f(0), f(1) + (line - 2) * gap];
  };
  const path = (line) => {
    const s = (i) => `${p[i][0]} ${p[i][1] + (line - 2) * gap}`;
    return `M${s(0)}C${s(1)} ${s(2)} ${s(3)}`;
  };
  return { at, path, narrow };
}

export default function ScoreSky({ traces, requests }) {
  const root = useRef(null);
  const [size, setSize] = useState({ w: 1440, h: 900, foot: 690 });
  useEffect(() => {
    const node = root.current;
    const read = () => {
      const actions = node.parentElement?.querySelector('.site-hero-actions');
      const foot = actions ? actions.getBoundingClientRect().bottom - node.getBoundingClientRect().top + 24 : node.offsetHeight * 0.8;
      setSize({ w: node.offsetWidth || 1440, h: Math.min(node.offsetHeight || 900, window.innerHeight || 900), foot });
    };
    read();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(read);
    observer.observe(node);
    // A pointer nudges the sky a few pixels, never the words.
    const fine = window.matchMedia?.('(pointer: fine) and (prefers-reduced-motion: no-preference)').matches;
    const move = (e) => {
      node.style.setProperty('--px', `${((e.clientX / window.innerWidth) - 0.5) * -14}px`);
      node.style.setProperty('--py', `${((e.clientY / window.innerHeight) - 0.5) * -10}px`);
    };
    if (fine) window.addEventListener('pointermove', move, { passive: true });
    return () => { observer.disconnect(); window.removeEventListener('pointermove', move); };
  }, []);

  const { at, path, narrow } = curve(size.w, size.h, size.foot);
  const notes = scoreNotes(traces, requests);
  const r = narrow ? 3.2 : 5.5;

  return (
    <div className="site-sky" ref={root} aria-hidden="true">
      <svg width="100%" height="100%">
        {[0, 1, 2, 3, 4].map((line) => <path key={line} className="site-staff" d={path(line)} />)}
        {notes.map((note, i) => {
          const t = mix(0.03, 0.97, note.at);
          const [x, y] = at(t, note.to);
          const moved = note.from != null;
          const from = moved ? at(t, note.from) : null;
          return (
            <g key={i} className="site-note" style={{ '--i': i }}>
              <g className={`site-drift site-drift-${i % 3}`}>
                {moved && (
                  <>
                    <line className="site-stem" x1={x} x2={x} y1={from[1]} y2={y} />
                    <circle className="site-ghost" cx={x} cy={from[1]} r={r * 0.62} />
                    <circle className="site-halo" cx={x} cy={y} r={r * 2.4} />
                  </>
                )}
                <circle className={moved ? 'site-lit' : 'site-pale'} cx={x} cy={y} r={moved ? r * 1.15 : r * 0.8} />
              </g>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
