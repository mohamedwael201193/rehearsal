/* One drawing that morphs with scroll progress: sentence, score, audience, receipt strip. */
import { useLayoutEffect, useRef, useState } from 'react';
import { hasDollars } from '../workspace/model.js';
import { formatMoney } from '../format.js';
import { storyScene } from './storyScene.js';

const clampTo = (low, value, high) => Math.max(low, Math.min(high, value));

function useSize(ref) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const node = ref.current;
    const measure = () => setSize((old) => (old.width === node.clientWidth && old.height === node.clientHeight
      ? old : { width: node.clientWidth, height: node.clientHeight }));
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

function Mark({ mark, size }) {
  const r = size / 2;
  if (mark === 'LOOSENED') return <circle r={r} />;
  if (mark === 'TIGHTENED') return <path d={`M0 ${-r * 1.25}L${r * 1.25} 0L0 ${r * 1.25}L${-r * 1.25} 0Z`} />;
  if (mark === 'NEWLY_BLOCKED') return <rect x={-r * 0.9} y={-r * 0.9} width={r * 1.8} height={r * 1.8} />;
  if (mark === 'UNDECIDED') {
    return (
      <>
        <circle className="st-ring" r={r} />
        {size >= 9 && <path className="st-query" d={`M${-r * 0.34} ${-r * 0.22}a${r * 0.34} ${r * 0.34} 0 1 1 ${r * 0.34} ${r * 0.34}v${r * 0.18}M0 ${r * 0.56}v.1`} />}
      </>
    );
  }
  return <circle r={r * 0.55} />;
}

const initials = (name) => name.split(/\s+/).map((word) => word[0]).slice(0, 2).join('');

function People({ scene }) {
  const { team, people } = scene;
  return (
    <>
      {scene.teamAlpha > 0 && (
        <g opacity={scene.teamAlpha}>
          <ellipse className="st-team" cx={team.cx} cy={team.cy} rx={team.rx} ry={team.ry} />
          <text className="st-team-name" x={team.cx} y={team.cy - team.ry + 26} textAnchor="middle">
            {team.name ?? 'No team chosen'}
          </text>
          <text className="st-dim" x={team.cx} y={team.cy - team.ry + 44} textAnchor="middle">being told</text>
          {people.filter((p) => p.kind !== 'covered').map((p) => {
            /* The line from the team stops short: the news does not arrive. */
            const edge = { x: team.cx + Math.cos(p.angle) * team.rx, y: team.cy + Math.sin(p.angle) * team.ry };
            return <path key={p.id} className="st-gap" d={`M${edge.x} ${edge.y}L${edge.x + (p.x - edge.x) * 0.5} ${edge.y + (p.y - edge.y) * 0.5}`} />;
          })}
        </g>
      )}
      {people.map((p) => p.shown > 0 && (
        <g key={p.id} className={`st-person st-${p.kind}`} opacity={p.shown} transform={`translate(${p.x} ${p.y})`}>
          <title>{`${p.name}${p.kind === 'unknown' ? ', team unknown: could not be checked' : ''}`}</title>
          <circle r={p.r * (0.6 + 0.4 * p.shown)} />
          <text y="4.5" textAnchor="middle">{p.kind === 'unknown' ? '?' : initials(p.name)}</text>
          {!scene.narrow && p.kind !== 'covered' && (
            <text className="st-name" y={p.r + 16} textAnchor="middle">{p.name.split(' ')[0]}</text>
          )}
        </g>
      ))}
    </>
  );
}

function Drawing({ data, size, progress, digest, title, total }) {
  const scene = storyScene(data, size, progress);
  const { width, height } = size;
  const { score, lineY, narrow, roomy, pad, phase, state, paper, mini, miniY } = scene;
  const { sentence, words, result } = data;

  // The whole draft as a stack, which closes up to one sentence as the staff appears.
  const k = phase.toScore;
  const small = narrow ? 14 : 18;
  const long = data.sentences.length > 10;
  const stacked = narrow ? (long ? 12 : 14) : clampTo(long ? 13 : 16, Math.min(width / 31, height / 33), 24);
  const space = narrow ? 8 : clampTo(10, (height - 420) / 18, 22);
  const gone = 1 - clampTo(0, phase.gather * 3, 1);
  const heading = clampTo(0, phase.gather * 2.5 - 0.6, 1) * (1 - clampTo(0, phase.condense * 4, 1));
  const groups = digest.match(/.{1,8}/g) ?? [];
  const lines = [groups.slice(0, 4).join(' '), groups.slice(4).join(' ')];

  return (
    <>
      {scene.paperAlpha > 0 && (
        <div
          className={roomy ? 'st-paper st-roomy' : 'st-paper'}
          style={{
            left: paper.x, top: paper.y, width: paper.w, height: paper.h, opacity: scene.paperAlpha,
            transform: `scale(${1.12 - 0.12 * scene.paperAlpha})`,
          }}
        >
          <p className="st-paper-title">{title}</p>
          <p className="st-paper-big"><strong>{result.summary.flipped} of {total}</strong> answers changed</p>
          <p className="st-paper-sub">{hasDollars(data.requests) ? `${formatMoney(result.summary.flippedAmount)} affected, ` : ''}{result.summary.undecided} undecided</p>
          <div className="st-paper-foot">
            <p className="st-paper-people">{words.head} {words.note}</p>
            <p className="st-paper-label">Tamper-evident SHA-256 digest</p>
            <code data-digest={digest}>{lines.map((line) => <span key={line}>{line}</span>)}</code>
          </div>
        </div>
      )}

      <svg className="st-svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        {scene.scoreAlpha > 0 && (
          <g opacity={scene.scoreAlpha}>
            {lineY.map((y, i) => (
              <g key={data.lineNames[i]}>
                <path className={i === 4 ? 'st-staff st-dash' : 'st-staff'} d={`M${narrow ? score.x - 6 : pad} ${Math.round(y) + 0.5}H${width - pad}`} />
                <text className="st-line-name" x={pad} y={narrow ? y + 4.5 : y - 8}>
                  {data.lineNames[i]}
                  <tspan className="st-dim" dx="8">{scene.counts[i]}</tspan>
                </text>
              </g>
            ))}
          </g>
        )}
        {scene.paperAlpha > 0 && (
          <g opacity={scene.paperAlpha}>
            {miniY.map((y, i) => (
              <path key={data.lineNames[i]} className={i === 4 ? 'st-mini st-dash' : 'st-mini'} d={`M${mini.x} ${Math.round(y) + 0.5}h${mini.w}`} />
            ))}
          </g>
        )}
        <People scene={scene} />
        {scene.notes.map((note) => note.opacity > 0 && (
          <g key={note.id} className={`st-note st-${note.mark.toLowerCase()}${note.paper ? ' st-inked' : ''}`} data-note={note.id}>
            {note.stem > 0 && (
              <g opacity={note.stem}>
                <path className="st-stem" d={`M${note.x} ${note.stemY}V${note.y}`} />
                <circle className="st-origin" cx={note.x} cy={note.stemY} r={Math.max(2.5, scene.size * 0.3)} />
              </g>
            )}
            <g transform={`translate(${note.x} ${note.y}) scale(${note.scale})`} opacity={note.opacity}>
              <Mark mark={note.mark} size={scene.size} />
            </g>
          </g>
        ))}
      </svg>

      {gone > 0 && (
        <div className="st-say" style={{ left: pad, right: pad, top: narrow ? 16 : 28, opacity: gone }}>
          <p className="st-kicker">The draft says</p>
        </div>
      )}
      {gone > 0 && (
        <ol className="st-draft" style={{ left: pad, right: pad, top: narrow ? 44 : 64, opacity: gone }}>
          {data.sentences.map((line, i) => {
            const kept = line.id === sentence.id;
            // The others fade first and only then close up, so no line is seen cut in half.
            const open = kept ? 1 : 1 - clampTo(0, (k - 0.4) / 0.6, 1);
            if (open <= 0) return null;
            return (
              <li
                key={line.id} data-sentence={line.id}
                style={{
                  gridTemplateRows: `${open}fr`, opacity: kept ? 1 : clampTo(0, 1 - 2.5 * k, 1),
                  marginTop: i ? space * open : 0, fontSize: kept ? stacked + (small - stacked) * k : stacked,
                }}
              >
                <p>{line.parts.map((part) => (part.amount ? <mark key={part.at}>{part.text}</mark> : part.text))}</p>
              </li>
            );
          })}
        </ol>
      )}
      {phase.toScore < 1 && (
        <p className="st-foot" style={{ left: pad, right: pad, opacity: Math.max(0, 1 - 2 * phase.toScore) }}>
          {sentence.count} sentences. Highlighted amounts can be changed. {total} past requests are waiting.
        </p>
      )}
      {phase.toScore > 0.5 && gone > 0 && (
        <dl className="st-figures" style={{ left: pad, right: pad, opacity: (2 * phase.toScore - 1) * gone }}>
          <div><dt>answered</dt><dd>{state.answered} of {total}</dd></div>
          <div><dt>changed</dt><dd>{state.changed}</dd></div>
          {hasDollars(data.requests) && <div><dt>affected</dt><dd>{formatMoney(state.dollars)}</dd></div>}
        </dl>
      )}
      {heading > 0 && (
        <div className="st-say" style={{ left: pad, right: pad, top: narrow ? 16 : 28, opacity: heading }}>
          <p className="st-headline">{words.head}</p>
          <p className="st-kicker">Their answer changes under the draft. {words.note}</p>
        </div>
      )}
    </>
  );
}

export default function Stage({ data, progress, digest, title, total, label, className = '' }) {
  const box = useRef(null);
  const size = useSize(box);
  return (
    <div className={`st-stage ${className}`} ref={box} role="img" aria-label={label}>
      {size.width > 0 && (
        <div className="st-layer" aria-hidden="true">
          <Drawing data={data} size={size} progress={progress} digest={digest} title={title} total={total} />
        </div>
      )}
    </div>
  );
}
