/* One note per past request on five staff lines, one line per answer. A changed note leaves a ring where it was. */
import { useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { SPRING_VALUE } from '../../motion/tokens.js';
import { verdictWords } from '../../workspace/model.js';
import { ANSWERS } from './draft.js';

const GAP = 23;
const lineOf = (v) => Math.max(0, ANSWERS.findIndex(([id]) => id === v));

export default function DeltaStrip({ rows, first, onPick }) {
  const reduced = useReducedMotion();
  const [at, setAt] = useState(null);
  const [tab, setTab] = useState(0);
  const box = useRef(null);
  const named = rows.find((x) => x.request.id === at);
  const words = ({ request, trace }) => {
    const before = verdictWords(trace.previousOutcome, first) ?? 'No record';
    const after = verdictWords(trace.rehearsedOutcome, first);
    return `${request.key}, ${request.summary}: ${trace.flipped || trace.previousOutcome !== trace.rehearsedOutcome ? `${before} to ${after}` : `still ${after}`}`;
  };
  const onKeyDown = (e) => {
    const to = { ArrowRight: tab + 1, ArrowLeft: tab - 1, Home: 0, End: rows.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = Math.max(0, Math.min(rows.length - 1, to));
    setTab(next);
    box.current.children[next]?.focus();
  };

  return (
    <div className="rh-strip">
      <div className="rh-strip-plot">
        <div className="rh-strip-labels" aria-hidden="true">
          {ANSWERS.map(([id]) => <span key={id}>{verdictWords(id, first)}</span>)}
        </div>
        <div className="rh-strip-staff">
          {ANSWERS.map(([id], i) => <i key={id} aria-hidden="true" style={{ top: i * GAP + GAP / 2 }} />)}
          <div className="rh-strip-notes" ref={box} role="group" aria-label="Every past request, before and after. Use the arrow keys." onKeyDown={onKeyDown}>
            {rows.map((row, i) => {
              const { request, trace } = row;
              const after = lineOf(trace.rehearsedOutcome);
              const before = trace.previousOutcome ? lineOf(trace.previousOutcome) : after;
              const moved = before !== after;
              const y = (n) => n * GAP + GAP / 2;
              return (
                <button
                  type="button" key={request.id} tabIndex={i === Math.min(tab, rows.length - 1) ? 0 : -1}
                  className={`rh-col${moved ? ' is-moved' : ''}`} data-to={trace.rehearsedOutcome} aria-label={words(row)}
                  onPointerEnter={() => setAt(request.id)} onPointerLeave={() => setAt(null)}
                  onFocus={() => { setAt(request.id); setTab(i); }} onBlur={() => setAt(null)} onClick={() => onPick(request.id)}
                >
                  {moved && <span className="rh-ghost" style={{ transform: `translateY(${y(before)}px)` }} />}
                  {moved && <span className="rh-stem" style={{ top: Math.min(y(before), y(after)), height: Math.abs(y(after) - y(before)) }} />}
                  <motion.span className="rh-note" initial={reduced ? false : { y: y(before) }} animate={{ y: y(after) }} transition={{ ...SPRING_VALUE, delay: reduced ? 0 : i * 0.006 }} />
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <p className="rh-strip-name" aria-hidden="true">{named ? words(named) : 'Ring: the answer before. Note: the answer with this draft.'}</p>
    </div>
  );
}
