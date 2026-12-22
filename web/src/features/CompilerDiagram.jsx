import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import { Stroke } from './Stroke.jsx';
import { useWidth } from './useWidth.js';
import { Mark } from './Mark.jsx';

const WIDE = 600;
const DROP = 56;

/* Lines from each parsed part down into the one rule it builds. */
function Funnel({ draw, width, centres }) {
  const middle = width / 2;
  return (
    <svg className="cmp-funnel" width={width} height={DROP} aria-hidden="true">
      {centres.map((x, i) => (
        <Stroke key={i} draw={draw} delay={0.5 + i * 0.09} className="wire" d={`M${x} 0C${x} ${DROP * 0.6} ${middle} ${DROP * 0.4} ${middle} ${DROP - 5}`} />
      ))}
      <circle className="node" cx={middle} cy={DROP - 5} r="4.5" />
    </svg>
  );
}

function Flagged({ sentence }) {
  if (!sentence) return null;
  return <p className="cmp-flagged"><strong>Flagged, not guessed:</strong>{` ${sentence}`}</p>;
}

export function CompilerDiagram({ model, flagged, draw }) {
  const [box, width] = useWidth();
  const values = useRef([]);
  const [centres, setCentres] = useState([]);
  const wide = width >= WIDE && model && model.sentence.length <= 90;

  useLayoutEffect(() => {
    if (!wide) return;
    const origin = box.current.getBoundingClientRect().left;
    const next = model.parts.map((_, i) => {
      const rect = values.current[i]?.getBoundingClientRect();
      return rect ? Math.round(rect.left + rect.width / 2 - origin) : 0;
    });
    setCentres((now) => (now.join() === next.join() ? now : next));
  });

  // Web fonts arrive after the first measurement.
  useLayoutEffect(() => {
    let live = true;
    document.fonts?.ready.then(() => { if (live) setCentres((now) => [...now]); });
    return () => { live = false; };
  }, []);

  if (!model) {
    return (
      <div ref={box} className="cmp">
        <p className="muted">No sentence in this draft has been understood yet.</p>
        <Flagged sentence={flagged} />
      </div>
    );
  }

  let part = -1;
  const column = (segment) => {
    part += 1;
    const i = part;
    return (
      <span className={`cmp-col cmp-${segment.type}`} key={segment.start}>
        <span className="cmp-span">{segment.text}</span>
        <svg className="cmp-drop" width="12" height="30" aria-hidden="true">
          <Stroke draw={draw} delay={i * 0.12} duration={0.5} className="wire" d="M6 0V24" />
          <circle className="node" cx="6" cy="25" r="3.5" />
        </svg>
        <span className="cmp-value" ref={(el) => { values.current[i] = el; }}>
          <span className="cmp-field">{segment.field}</span>
          <strong>{segment.value}</strong>
        </span>
      </span>
    );
  };

  return (
    <div ref={box} className="cmp">
      <p className="visually-hidden">
        {`Sentence: ${model.sentence} Read as ${model.parts.map((p) => `${p.field.toLowerCase()} ${p.value}`).join(', ')}.`}
      </p>
      {wide ? (
        <div aria-hidden="true">
          <div className="cmp-row">
            {model.segments.map((segment) => (segment.type
              ? column(segment)
              : <span className="cmp-plain" key={segment.start}>{segment.text}</span>))}
          </div>
          <Funnel draw={draw} width={width} centres={centres} />
        </div>
      ) : (
        <div aria-hidden="true">
          <p className="cmp-quote">
            {model.segments.map((segment) => (segment.type
              ? <Fragment key={segment.start}><span className={`cmp-mark cmp-${segment.type}`}>{segment.text}</span>{' '}</Fragment>
              : <Fragment key={segment.start}>{segment.text}{' '}</Fragment>))}
          </p>
          <ul className="cmp-list">
            {model.parts.map((p, i) => (
              <li className={`cmp-${p.type}`} key={p.start}>
                <span className="cmp-span">{p.text}</span>
                <svg className="cmp-link" width="28" height="12">
                  <Stroke draw={draw} delay={i * 0.12} duration={0.5} className="wire" d="M0 6H20" />
                  <circle className="node" cx="23" cy="6" r="3.5" />
                </svg>
                <span className="cmp-value">
                  <span className="cmp-field">{p.field}</span>
                  <strong>{p.value}</strong>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="cmp-result">
        <p>
          <strong>{`One rule, checked ${ordinal(model.position)} of ${model.rules}.`}</strong>
          {` It decides ${model.decidedCount} of ${model.decided.length} requests.`}
        </p>
        <div className="cmp-ticks" aria-hidden="true">
          {model.decided.map((d, i) => (
            <span key={d.id} className={d.hit ? 'is-hit' : ''} style={d.hit ? { transitionDelay: `${i * 8}ms` } : undefined}>
              {d.hit && <Mark kind={d.kind} size={8} />}
            </span>
          ))}
        </div>
        <Flagged sentence={model.flagged} />
      </div>
    </div>
  );
}

function ordinal(n) {
  const tail = n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${tail}`;
}

export default CompilerDiagram;
