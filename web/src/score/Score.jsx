import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { scoreModel, nearestNote, describeScore } from './scoreModel.js';
import { formatMoney, verdictLabel } from '../format.js';
import './score.css';

const LEGEND = [['Loosened', 'loosened', 'circle'], ['Tightened', 'tightened', 'diamond'],
  ['Refused', 'newly_blocked', 'square'], ['Undecided', 'undecided', 'question']];

function Mark({ shape, size, dot }) {
  const r = size / 2;
  if (shape === 'circle') return <circle className="mark" r={r} />;
  if (shape === 'square') return <rect className="mark" x={-r * 0.88} y={-r * 0.88} width={r * 1.76} height={r * 1.76} />;
  if (shape === 'diamond') return <path className="mark" d={`M0 ${-r * 1.2}L${r * 1.2} 0L0 ${r * 1.2}L${-r * 1.2} 0Z`} />;
  if (shape === 'question') {
    return (<><circle className="mark" r={r} /><text className="query" y="0.34em" fontSize={size * 0.85}>?</text></>);
  }
  return <circle className="mark" r={dot} />;
}

function Note({ note, model, selected, tabbable, interactive, onKeyDown, onFocus }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    ref.current.style.setProperty('transform', `translate(${note.x}px, ${note.y}px)`);
    ref.current.style.setProperty('--delay', `${Math.min(note.index, 47) * 6}ms`);
  }, [note.x, note.y, note.index]);
  const moved = note.fromY === null ? '' : `, was ${verdictLabel(note.previous)}`;
  return (
    <g
      ref={ref}
      className={`note note-${note.direction.toLowerCase()} shape-${note.shape}${note.changed ? ' is-changed' : ''}${selected ? ' is-selected' : ''}${note.pending ? ' is-pending' : ''}`}
      role={interactive ? 'button' : 'img'}
      tabIndex={tabbable ? 0 : -1}
      data-id={note.id}
      aria-pressed={interactive ? selected : undefined}
      aria-label={`${note.key}, ${note.summary}, ${verdictLabel(note.line)}${moved}`}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
    >
      {selected && <circle className="halo" r={model.size * 0.95} />}
      <Mark shape={note.shape} size={model.size} dot={model.dot} />
    </g>
  );
}

export function Score({ result, requests, playhead, selectedId = null, onSelect, compact = false }) {
  const box = useRef(null);
  const [width, setWidth] = useState(0);
  const [hoverId, setHover] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [live, setLive] = useState(false);
  const measured = width > 0;

  useLayoutEffect(() => {
    const element = box.current;
    const measure = () => setWidth(Math.floor(element.clientWidth));
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // No travel on the first paint.
  useEffect(() => {
    if (!measured) return undefined;
    const frame = requestAnimationFrame(() => setLive(true));
    return () => cancelAnimationFrame(frame);
  }, [measured]);

  // Results arriving in quick succession mean a slider is being dragged: move at once.
  const last = useRef({ result: null, at: 0, quick: false });
  if (last.current.result !== result) {
    const at = performance.now();
    last.current = { result, at, quick: at - last.current.at < 120 };
  }

  const model = scoreModel({ requests, traces: result?.traces, width: width || 960, playhead, compact });
  const { notes, lines } = model;
  const tabId = [cursor, selectedId].find((id) => notes.some((n) => n.id === id))
    ?? notes.find((n) => n.changed)?.id ?? notes[0]?.id;
  const shown = notes.find((n) => n.id === (hoverId ?? selectedId));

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
      box.current.querySelector(`[data-id="${CSS.escape(next.id)}"]`)?.focus();
    }
  };

  // Changed notes are painted last so they stay on top. Keys keep the DOM nodes, so they still travel.
  const painted = [...notes].sort((a, b) => (a.changed - b.changed) || ((a.id === selectedId) - (b.id === selectedId)));
  const lineStart = model.narrow ? 0 : model.left - 8;

  return (
    <div className={`score${compact ? ' score-compact' : ''}${live && !last.current.quick ? ' score-live' : ''}`}>
      <p className="visually-hidden">{describeScore(model)}</p>
      <div className="score-scroll" ref={box}>
        {measured && (
          <svg
            width={model.width}
            height={model.height}
            viewBox={`0 0 ${model.width} ${model.height}`}
            role="group"
            aria-label="Score of past requests. Use the arrow keys to move between requests."
            onPointerMove={(event) => setHover(pick(event)?.id ?? null)}
            onPointerLeave={() => setHover(null)}
            onClick={(event) => {
              const note = pick(event);
              if (note) { setCursor(note.id); onSelect?.(note.id); }
            }}
          >
            {lines.map((line) => (
              <line key={line.verdict} className={line.dashed ? 'staff staff-dashed' : 'staff'} x1={lineStart} x2={model.width} y1={line.y} y2={line.y} />
            ))}
            {shown && <line className="column" x1={Math.round(shown.x) + 0.5} x2={Math.round(shown.x) + 0.5} y1={lines[0].y - 12} y2={lines[4].y + 12} />}
            {notes.filter((n) => n.fromY !== null).map((n) => {
              const down = n.y > n.fromY ? 1 : -1;
              const ring = Math.max(2.5, model.size * 0.3);
              return (
                <g key={n.id} className={`trail note-${n.direction.toLowerCase()}`}>
                  <line x1={n.x} x2={n.x} y1={n.fromY + down * ring} y2={n.y - down * model.size / 2} />
                  <circle cx={n.x} cy={n.fromY} r={ring} />
                </g>
              );
            })}
            {painted.map((n) => (
              <Note
                key={n.id} note={n} model={model} selected={n.id === selectedId} tabbable={n.id === tabId} interactive={Boolean(onSelect)}
                onKeyDown={onKeyDown} onFocus={() => { setCursor(n.id); setHover(n.id); }}
              />
            ))}
            {lines.map((line) => (
              <text key={line.verdict} className="label" x="0" y={model.narrow ? line.y - 9 : line.y + 5}>
                {line.label}
                {model.narrow
                  ? <tspan className="label-count" dx="8">{line.count}</tspan>
                  : <tspan className="label-count" x={model.left - 20} textAnchor="end">{line.count}</tspan>}
              </text>
            ))}
            {model.playheadX !== null && <line className="playhead" x1={model.playheadX} x2={model.playheadX} y1="4" y2={model.height - 4} />}
          </svg>
        )}
      </div>
      {!compact && (
        <p className="score-caption">
          {shown ? (
            <>
              <span className="score-key">{shown.key}</span> {shown.summary}, {formatMoney(shown.amount, shown.currency)}.{' '}
              <strong>{shown.fromY === null ? verdictLabel(shown.line) : `${verdictLabel(shown.previous)} to ${verdictLabel(shown.line)}`}</strong>
            </>
          ) : (
            <span className="score-legend">
              {LEGEND.map(([label, kind, shape]) => (
                <span key={kind}>
                  <svg width="14" height="14" viewBox="-7 -7 14 14" aria-hidden="true">
                    <g className={`note note-${kind} shape-${shape} is-changed`}><Mark shape={shape} size={10} dot={3} /></g>
                  </svg>
                  {label}
                </span>
              ))}
            </span>
          )}
        </p>
      )}
    </div>
  );
}

export default Score;
