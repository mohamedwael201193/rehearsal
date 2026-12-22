import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Score from '../score/Score.jsx';
import { formatMoney, VERDICT_LABEL } from '../format.js';
import { answeredAt, progressOf, stateAfter } from './storyModel.js';
import './story.css';

const REDUCED = '(prefers-reduced-motion: reduce)';
const subscribe = (onChange) => {
  const query = window.matchMedia(REDUCED);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};
const prefersStill = () => window.matchMedia(REDUCED).matches;

const answerText = (trace) => {
  const before = VERDICT_LABEL[trace.previousOutcome];
  const after = VERDICT_LABEL[trace.rehearsedOutcome];
  if (!before) return after;
  return before === after ? `${after}, unchanged` : `${before} to ${after}`;
};

/* The playhead as a whole number of answered requests, so React only renders when it changes. */
function useAnswered(total, still) {
  const section = useRef(null);
  const stage = useRef(null);
  const [answered, setAnswered] = useState(0);

  useEffect(() => {
    if (still) return undefined;
    let frame = 0;
    const read = () => {
      frame = 0;
      if (!section.current || !stage.current) return;
      const rect = section.current.getBoundingClientRect();
      const stageTop = parseFloat(getComputedStyle(stage.current).top) || 0;
      const progress = progressOf(rect.top, rect.height, stage.current.offsetHeight, stageTop);
      setAnswered(answeredAt(total, progress));
    };
    const schedule = () => { frame ||= requestAnimationFrame(read); };
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [total, still]);

  return { section, stage, answered: still ? total : answered };
}

export function ScrollRehearsal({ r }) {
  const still = useSyncExternalStore(subscribe, prefersStill, () => false);
  const total = r.requests?.length ?? 0;
  const { section, stage, answered } = useAnswered(total, still);
  const ready = Boolean(r.result && r.ast && total);

  const state = ready ? stateAfter(r.result, r.requests, answered) : null;
  const dollarsWidth = ready ? formatMoney(r.result.summary.flippedAmount).length : 0;

  useEffect(() => {
    stage.current?.style.setProperty('--story-dollars-ch', `${Math.max(dollarsWidth, 2)}ch`);
  }, [dollarsWidth, stage]);

  return (
    <section ref={section} className={still ? 'story story-still' : 'story'} aria-labelledby="story-title">
      <div ref={stage} className="story-stage">
        {state && (
          <div className="wrap story-layout">
            <h2 id="story-title" className="type-section">Every request, answered again.</h2>
            <div className="story-top">
              <ol className="story-policy">
                {r.ast.clauses.filter((clause) => clause.enabled !== false).map((clause) => (
                  <li
                    key={clause.id}
                    className={clause.id === state.clauseId ? 'story-clause is-deciding' : 'story-clause'}
                    aria-current={clause.id === state.clauseId ? 'true' : undefined}
                  >
                    {clause.rawText}
                  </li>
                ))}
                {state.clauseId === null && <li className="story-clause is-deciding">No clause covers this request.</li>}
              </ol>
              <dl className="story-figures">
                <div className="story-figure">
                  <dt>answers changed</dt>
                  <dd className="story-count">{state.changed}</dd>
                </div>
                <div className="story-figure">
                  <dt>affected</dt>
                  <dd className="story-dollars">{formatMoney(state.dollars)}</dd>
                </div>
              </dl>
            </div>
            <div className="story-score">
              <Score result={r.result} requests={r.requests} playhead={state.answered} compact />
            </div>
            <p className="story-current">
              <span className="story-key">{state.request.key}</span>
              <span className="story-summary">{state.request.summary}</span>
              <span className="story-amount">{formatMoney(state.request.amount, state.request.currency)}</span>
              <span className="story-answer">{answerText(state.trace)}</span>
            </p>
          </div>
        )}
      </div>
    </section>
  );
}

export default ScrollRehearsal;
