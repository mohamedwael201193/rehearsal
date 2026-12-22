import { useMemo } from 'react';
import { Counter } from '../motion/Counter.jsx';
import { Meter } from '../motion/Meter.jsx';
import { useDraw } from '../features/useDraw.js';
import { Mark } from '../features/Mark.jsx';
import { money, plural } from '../format.js';
import { platformFigure, stageFigures } from './stageModel.js';
import proof from '../proof.json';
import './stage.css';

function Figure({ value, label, source, extra, children }) {
  return (
    <div className="stg-figure">
      <p className="type-counter stg-value">{value}</p>
      <p className="stg-label">{label}</p>
      {extra && <p className="stg-extra">{extra}</p>}
      {children}
      <p className="stg-source">{source}</p>
    </div>
  );
}

export default function CounterStage({ r }) {
  const f = useMemo(() => stageFigures(r.result, r.requests), [r.result, r.requests]);
  const strip = useDraw({ threshold: 0.6, busyMs: 2500 });
  const sample = r.run.source === 'DEMO_LEDGER';
  const replayed = sample ? 'Sample data, replayed in this browser' : 'Jira requests, replayed in this browser';
  const platform = platformFigure(proof);
  const { audience } = f;

  return (
    <section className="stage-dark stg" aria-labelledby="stg-title">
      <h2 className="visually-hidden" id="stg-title">What this draft would change</h2>
      <div className="wrap">
        <div className="stg-grid">
          <div className="stg-lead">
            <p className="type-counter-lead stg-big">
              <Counter value={f.changed} countOnEnter />
              <span className="stg-of">/{f.total}</span>
            </p>
            <p className="stg-leadlabel">past requests would get a different answer under this draft</p>
            <p className="stg-source">{replayed}</p>
          </div>
          <div className="stg-figures">
            {!f.hasDollars ? (
              <Figure value={<Counter value={f.undecided} countOnEnter />} label="requests cannot be decided yet" source={replayed} />
            ) : <Figure
              value={<Counter value={f.dollars} format={money} countOnEnter />}
              label="dollars affected"
              source={replayed}
            >
              <Meter
                dark tone="cobalt" value={f.dollars} max={f.allDollars} label="Share of all requested dollars"
                valueText={`${money(f.dollars)} of ${money(f.allDollars)}`}
              />
              <p className="stg-extra">{`of ${money(f.allDollars)} requested`}</p>
            </Figure>}
            <Figure
              value={audience.missed === null ? <><span aria-hidden="true">?</span><span className="visually-hidden">Unknown number of</span></> : <Counter value={audience.missed} countOnEnter />}
              label={audience.team ? `people the announcement to ${audience.team} would miss` : 'people missed: no announcement team chosen'}
              source="Requesters and approvers of changed requests"
            >
              {audience.missed !== null && audience.affected > 0 && (
                <Meter
                  dark value={audience.missed} max={audience.affected} label="Share of affected people who would miss it"
                  valueText={`${audience.missed} of ${audience.affected} people`}
                />
              )}
              {audience.team && (
                <p className="stg-extra">
                  {`of ${plural(audience.affected, 'person', 'people')} affected`}
                  {audience.unchecked > 0 && `; ${audience.unchecked} could not be checked`}
                </p>
              )}
            </Figure>
            <Figure
              value={<Counter value={proof.externalHosts} />}
              label="external hosts called by the app"
              source="Read from manifest.yml"
            />
            <Figure value={platform.value} label={platform.label} source={platform.source} />
          </div>
        </div>

        <div className="stg-strip" ref={strip.ref}>
          <div
            key={strip.run}
            className={`stg-ticks stg-${strip.phase}`}
            role="img"
            aria-label={`One mark per request in order: ${f.counts.map((c) => `${c.count} ${c.word}`).join(', ')}.`}
          >
            {f.ticks.map((t, i) => (
              <span key={t.id} className={`stg-tick stg-tick-${t.kind}`} style={{ animationDelay: `${i * 30}ms` }} title={t.key}>
                <span className="stg-glyph">{t.kind === 'undecided' ? <span className="stg-ring">?</span> : <Mark kind={t.kind} size={10} />}</span>
                <span className="stg-bar" />
              </span>
            ))}
          </div>
          <div className="stg-ends" aria-hidden="true">
            <span>{f.ticks[0]?.key}</span>
            <span>{f.ticks[f.ticks.length - 1]?.key}</span>
          </div>
          <ul className="stg-legend">
            {f.counts.map((c) => (
              <li key={c.kind}>
                {c.kind === 'undecided' ? <span className="stg-ring" aria-hidden="true">?</span> : <span className={`stg-key stg-tick-${c.kind}`}><Mark kind={c.kind} size={10} /></span>}
                <strong>{c.count}</strong> {c.word}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
