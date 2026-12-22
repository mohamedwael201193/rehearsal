import { useMemo, useRef } from 'react';
import { useAmbient } from '../motion/Ambient.jsx';
import { Reveal } from '../motion/Reveal.jsx';
import { useDraw } from '../features/useDraw.js';
import { Stroke } from '../features/Stroke.jsx';
import { Mark } from '../features/Mark.jsx';
import { formatDate, plural } from '../format.js';
import Value from '../workspace/Value.jsx';
import { changedRows, checks, MARQUEE_MIN, twoRows } from './proofModel.js';
import proof from '../proof.json';
import './proof.css';

function Check({ check, index, draw }) {
  return (
    <li className="prf-check">
      <svg width="88" height="88" viewBox="0 0 88 88" aria-hidden="true" className={check.ok ? 'prf-ok' : 'prf-bad'}>
        <circle className="prf-track" cx="44" cy="44" r="41" />
        <Stroke draw={draw} delay={index * 0.2} d="M44 3a41 41 0 1 1 0 82a41 41 0 1 1 0 -82" className="prf-ring" />
        <Stroke draw={draw} delay={index * 0.2 + 0.55} duration={0.5} d={check.ok ? 'M27 45l12 12l23 -25' : 'M31 31l26 26M57 31l-26 26'} className="prf-tick" />
      </svg>
      <p className="prf-figure">{check.figure}</p>
      <p className="prf-title">{check.title}</p>
      <p className="prf-source">{check.source}</p>
    </li>
  );
}

function Items({ rows, hidden }) {
  return (
    <ul className="prf-items" aria-hidden={hidden || undefined}>
      {rows.map((row) => (
        <li key={row.id}>
          <span className="prf-key">{row.key}</span>
          <span className="prf-amount"><Value request={row} /></span>
          <span className="prf-change">
            <span className="prf-before">{row.before}</span>
            <span aria-hidden="true">→</span><span className="visually-hidden"> to </span>
            <Mark kind={row.kind} />
            <strong>{row.after}</strong>
          </span>
        </li>
      ))}
    </ul>
  );
}

function Band({ rows }) {
  const ref = useRef(null);
  const { useLoop, reduced } = useAmbient();
  const playing = useLoop(ref);

  if (reduced || rows.length < MARQUEE_MIN) {
    return <div ref={ref} className="prf-still wrap"><Items rows={rows} /></div>;
  }
  return (
    <div ref={ref} className={playing ? 'prf-band' : 'prf-band is-paused'} tabIndex={0} role="group" aria-label="Changed requests. The motion pauses while this has focus.">
      {twoRows(rows).map((line, i) => (
        <div className="prf-line" key={i}>
          <div className={i ? 'prf-track-x prf-reverse' : 'prf-track-x'} style={{ animationDuration: `${Math.max(30, line.length * 6)}s` }}>
            <Items rows={line} />
            <Items rows={line} hidden />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function ProofWall({ r }) {
  const list = useMemo(() => checks(proof), []);
  const rows = useMemo(() => changedRows(r.result, r.requests, r.firstReview), [r.result, r.requests, r.firstReview]);
  const draw = useDraw({ threshold: 0.3 });
  const built = formatDate(proof.generatedAt);

  return (
    <section className="section prf" aria-labelledby="prf-title">
      <div className="wrap">
        <h2 className="type-section" id="prf-title">The proof, in the open.</h2>
        <Reveal>
          <ul className="prf-checks" ref={draw.ref}>
            {list.map((check, i) => <Check key={check.id} check={check} index={i} draw={draw} />)}
          </ul>
        </Reveal>
        {built && <p className="prf-built">{`Build record written on ${built}.`}</p>}
        <p className="prf-lede">
          {rows.length
            ? `${plural(rows.length, 'request')} of ${r.result.summary.total} would get a different answer under the draft on screen.`
            : `None of the ${r.result.summary.total} requests would get a different answer under the draft on screen.`}
          {r.run.source === 'DEMO_LEDGER' && <span className="prf-sample"> Sample data.</span>}
        </p>
      </div>
      {rows.length > 0 && <Band rows={rows} />}
    </section>
  );
}
