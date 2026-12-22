import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { SPRING_VALUE } from '../motion/tokens.js';
import { valueWords } from '../workspace/model.js';
import { scoreModel, nearestNote, describeScore, followScroll } from './scoreModel.js';
import { verdictLabel } from '../format.js';
import { tickKind } from '../play/PlaybackDeck.jsx';
import './score.css';

const LEGEND = [['Loosened', 'loosened', 'circle'], ['Tightened', 'tightened', 'diamond'],
  ['Refused', 'newly_blocked', 'square'], ['Undecided', 'undecided', 'question']];
const INSTANT = { duration: 0 };

function Mark({ shape, size, dot }) {
  const r = size / 2;
  if (shape === 'circle') return <circle className="mark" r={r} />;
  if (shape === 'square') return <rect className="mark" x={-r * 0.88} y={-r * 0.88} width={r * 1.76} height={r * 1.76} />;
  if (shape === 'diamond') return <path className="mark" d={`M0 ${-r * 1.2}L${r * 1.2} 0L0 ${r * 1.2}L${-r * 1.2} 0Z`} />;
  if (shape === 'question') {
    // Drawn, not typed, so it stays legible however small the note is.
    const u = r / 6;
    return (
      <>
        <circle className="mark" r={r} />
        <path className="query" d={`M${-2 * u} ${-1.6 * u}C${-2 * u} ${-4.2 * u} ${2.2 * u} ${-4.2 * u} ${2.2 * u} ${-1.6 * u}C${2.2 * u} ${-0.1 * u} 0 0 0 ${1.6 * u}`} />
        <circle className="query-dot" cy={3.5 * u} r={0.9 * u} />
      </>
    );
  }
  return <circle className="mark" r={dot} />;
}

function Note({ firstReview, note, model, selected, tabbable, interactive, transition, onKeyDown, onFocus, onBlur }) {
  const moved = note.fromY === null ? '' : `, was ${verdictLabel(note.previous, firstReview)}`;
  return (
    <motion.g
      initial={false}
      animate={{ x: note.x, y: note.y }}
      transition={transition}
      className={`note note-${note.direction.toLowerCase()} shape-${note.shape}${note.changed ? ' is-changed' : ''}${selected ? ' is-selected' : ''}${note.pending ? ' is-pending' : ''}`}
      role={interactive ? 'button' : 'img'}
      tabIndex={tabbable ? 0 : -1}
      data-id={note.id}
      aria-pressed={interactive ? selected : undefined}
      aria-label={`${note.key}, ${note.summary}, ${valueWords(note)}, ${verdictLabel(note.line, firstReview)}${moved}`}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      <Mark shape={note.shape} size={model.size} dot={model.dot} />
    </motion.g>
  );
}

/*
  result, requests, playhead, selectedId, onSelect, compact: as before.
  onInspect(id | null), optional: told which note is hovered or focused, for an inspector outside.
  Without it a full-size score prints that note in a caption of its own.
*/
export function Score({ firstReview, result, requests, playhead, selectedId = null, onSelect, onInspect, compact = false }) {
  const root = useRef(null);
  const scroller = useRef(null);
  const [width, setWidth] = useState(0);
  const [hoverId, setHover] = useState(null);
  const [focusId, setFocus] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const measured = width > 0;

  useLayoutEffect(() => {
    const element = root.current;
    const measure = () => setWidth(Math.floor(element.clientWidth));
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Results arriving in quick succession mean a slider is being dragged: move at once.
  const last = useRef({ result: null, at: 0, quick: false });
  if (last.current.result !== result) {
    const at = performance.now();
    last.current = { result, at, quick: at - last.current.at < 120 };
  }

  const model = scoreModel({ requests, traces: result?.traces, width: width || 960, playhead, compact, firstReview });
  const { notes, lines } = model;
  const tabId = [cursor, selectedId].find((id) => notes.some((n) => n.id === id))
    ?? notes.find((n) => n.changed)?.id ?? notes[0]?.id;
  const activeId = hoverId ?? focusId;
  const shown = notes.find((n) => n.id === (activeId ?? selectedId));
  const transition = last.current.quick ? INSTANT : SPRING_VALUE;
  // Counted on the whole result, the same way the replay deck colours its ticks.
  const totals = (result?.traces ?? []).reduce((all, t) => {
    const kind = tickKind(t);
    return { ...all, [kind]: (all[kind] ?? 0) + 1 };
  }, {});

  const inform = useRef(onInspect);
  inform.current = onInspect;
  useEffect(() => { inform.current?.(activeId); }, [activeId]);

  const readEdges = () => {
    const el = scroller.current;
    if (!el) return;
    const left = el.scrollLeft > 1;
    const right = el.scrollLeft < el.scrollWidth - el.clientWidth - 1;
    setEdges((was) => (was.left === left && was.right === right ? was : { left, right }));
  };
  useLayoutEffect(readEdges, [model.width, model.viewWidth, measured]);

  // Only the plot scrolls sideways; the page never moves.
  const follow = (x) => {
    const el = scroller.current;
    if (!el || x === null || x === undefined) return;
    const to = followScroll(x, el.scrollLeft, el.clientWidth, model.width);
    if (to !== null) el.scrollLeft = to;
  };
  const playheadX = model.playheadX;
  useEffect(() => { follow(playheadX); }, [playheadX, model.width]);
  const selectedX = notes.find((n) => n.id === selectedId)?.x;
  useEffect(() => { follow(selectedX); }, [selectedId, model.width]);

  const pick = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return nearestNote(notes, event.clientX - rect.left, event.clientY - rect.top);
  };

  const onKeyDown = (event) => {
    const at = notes.findIndex((n) => n.id === event.currentTarget.dataset.id);
    const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: notes.length - 1 }[event.key];
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect?.(notes[at].id);
    } else if (event.key === 'Escape') {
      onSelect?.(null);
    } else if (to !== undefined) {
      event.preventDefault();
      const next = notes[Math.max(0, Math.min(notes.length - 1, to))];
      setCursor(next.id);
      setHover(null);
      follow(next.x);
      scroller.current.querySelector(`.note[data-id="${CSS.escape(next.id)}"]`)?.focus({ preventScroll: true });
    }
  };

  // Notes stay in key order in the DOM: moving a node would drop keyboard focus. The chosen one is drawn again on top.
  const chosen = notes.find((n) => n.id === selectedId);
  const columnX = shown ? Math.round(shown.x) + 0.5 : 0;

  return (
    <div ref={root} className={`score${compact ? ' score-compact' : ''}${model.narrow ? ' score-narrow' : ''}`}>
      <p className="visually-hidden">{describeScore(model)}</p>
      <div className="score-frame" style={{ height: model.height }}>
        <ul className="score-labels" style={{ width: model.labelWidth }} aria-hidden="true">
          {measured && lines.map((line) => (
            <li key={line.verdict} data-line={line.verdict} style={{ top: line.y - 10 }}>
              <span className="score-label">{line.label}</span>
              <span className="score-count">{line.count}</span>
            </li>
          ))}
        </ul>
        <div
          className={`score-scroll${edges.left ? ' fade-left' : ''}${edges.right ? ' fade-right' : ''}`}
          ref={scroller}
          onScroll={readEdges}
        >
          {measured && (
            <svg
              width={model.width}
              height={model.height}
              viewBox={`0 0 ${model.width} ${model.height}`}
              role="group"
              aria-label="Score of past requests. Use the arrow keys to move between requests."
              onPointerMove={(event) => { if (event.pointerType !== 'touch') setHover(pick(event)?.id ?? null); }}
              onPointerLeave={() => setHover(null)}
              onClick={(event) => {
                const note = pick(event);
                if (note) { setCursor(note.id); onSelect?.(note.id); }
              }}
            >
              {lines.map((line) => (
                <line key={line.verdict} className={line.dashed ? 'staff staff-dashed' : 'staff'} x1="0" x2={model.width} y1={line.y} y2={line.y} />
              ))}
              {shown && <line className="column" x1={columnX} x2={columnX} y1={lines[0].y - 12} y2={lines[4].y + 12} />}
              {notes.filter((n) => n.fromY !== null).map((n) => {
                const down = n.y > n.fromY ? 1 : -1;
                const ring = Math.max(2.5, model.size * 0.3);
                return (
                  <motion.g
                    key={n.id} className={`trail note-${n.direction.toLowerCase()}`}
                    initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={last.current.quick ? INSTANT : { duration: 0.35 }}
                  >
                    <line x1={n.x} x2={n.x} y1={n.fromY + down * ring} y2={n.y - down * model.size / 2} />
                    <circle cx={n.x} cy={n.fromY} r={ring} />
                  </motion.g>
                );
              })}
              {notes.map((n) => (
                <Note
                  firstReview={firstReview} key={n.id} note={n} model={model} selected={n.id === selectedId} tabbable={n.id === tabId}
                  interactive={Boolean(onSelect)} transition={transition} onKeyDown={onKeyDown}
                  onFocus={() => { setCursor(n.id); setFocus(n.id); follow(n.x); }}
                  onBlur={() => setFocus(null)}
                />
              ))}
              {chosen && (
                <motion.g
                  initial={false} animate={{ x: chosen.x, y: chosen.y }} transition={transition} aria-hidden="true"
                  className={`chosen note-${chosen.direction.toLowerCase()} shape-${chosen.shape} is-changed`}
                >
                  <circle className="halo" r={model.size * 0.95} />
                  <Mark shape={chosen.shape} size={model.size} dot={model.dot} />
                </motion.g>
              )}
              {playheadX !== null && <line className="playhead" x1={playheadX} x2={playheadX} y1="4" y2={model.height - 4} />}
            </svg>
          )}
        </div>
      </div>
      {!compact && (
        <p className="score-caption">
          {shown && !onInspect ? (
            <>
              <span className="score-key">{shown.key}</span> {shown.summary}, {valueWords(shown)}.{' '}
              <strong>{shown.fromY === null ? verdictLabel(shown.line, firstReview) : `${verdictLabel(shown.previous, firstReview)} to ${verdictLabel(shown.line, firstReview)}`}</strong>
            </>
          ) : (
            <span className="score-legend">
              {LEGEND.map(([label, kind, shape]) => (
                <span key={kind}>
                  <svg width="14" height="14" viewBox="-7 -7 14 14" aria-hidden="true">
                    <g className={`note note-${kind} shape-${shape} is-changed`}><Mark shape={shape} size={10} dot={3} /></g>
                  </svg>
                  {label} {totals[kind === 'newly_blocked' ? 'refused' : kind] ?? 0}
                </span>
              ))}
              <span>
                <svg width="14" height="14" viewBox="-7 -7 14 14" aria-hidden="true">
                  <g className="note note-unchanged is-changed"><circle className="mark" r="3" /></g>
                </svg>
                Unchanged {totals.same ?? 0}
              </span>
            </span>
          )}
        </p>
      )}
    </div>
  );
}

export default Score;
