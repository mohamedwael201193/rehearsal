import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { hasDollars } from '../workspace/model.js';
import { motion, useMotionValueEvent, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { formatMoney } from '../format.js';
import Stage from './Stage.jsx';
import { STEP_AT, stepAt, storyData } from './storyScene.js';
import './story.css';

const STACKED = '(max-width: 720px), (max-height: 639px)';
const watch = (onChange) => {
  const query = window.matchMedia(STACKED);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};
const narrowOrShort = () => window.matchMedia(STACKED).matches;

function stepsFor(data, total) {
  const { summary } = data.result;
  const { words, sentence } = data;
  const team = data.gap?.announcementTeam;
  return [
    { name: 'Draft', text: `The rule is ${sentence.count} plain sentences.${sentence.amount ? ` ${sentence.amount} is one of the amounts you can change.` : ''}` },
    { name: 'Replay', text: `${total} past requests are answered again, in request order. ${summary.flipped} answers change and ${summary.undecided} stay undecided.` },
    { name: 'Untold audience', text: `${team ? `Their answer changes, but they are not in ${team}, the team being told.` : 'People whose answer changes but who are not being told.'} ${words.head} ${words.note}` },
    { name: 'Receipt', text: `${summary.flipped} changed answers${hasDollars(data.requests) ? ` and ${formatMoney(summary.flippedAmount)} of requests` : ''}, on one record with a SHA-256 digest.` },
  ];
}

const Title = () => <h2 className="type-section" id="st-title">Four steps, forwards and back.</h2>;

function Pinned({ steps, stage }) {
  const track = useRef(null);
  const { scrollYProgress } = useScroll({ target: track, offset: ['start 64px', 'end end'] });
  const fill = useTransform(scrollYProgress, (value) => Math.max(0, Math.min(1, value)));
  const [progress, setProgress] = useState(0);
  useMotionValueEvent(scrollYProgress, 'change', setProgress);
  useEffect(() => setProgress(scrollYProgress.get()), [scrollYProgress]);
  const active = stepAt(progress);
  return (
    <div className="st-track" ref={track}>
      <div className="st-sticky">
        <div className="wrap st-pin">
          <div className="st-side">
            <Title />
            <div className="st-list">
              <span className="st-rail" aria-hidden="true"><motion.span style={{ scaleY: fill }} /></span>
              <ol>
                {steps.map((step, i) => (
                  <li key={step.name} className={i === active ? 'is-active' : undefined} aria-current={i === active ? 'step' : undefined}>
                    <h3 className="type-panel">{step.name}</h3>
                    <p>{step.text}</p>
                  </li>
                ))}
              </ol>
            </div>
          </div>
          {stage(progress, active)}
        </div>
      </div>
    </div>
  );
}

function Stacked({ steps, stage }) {
  return (
    <div className="wrap section">
      <Title />
      <ol className="st-stack">
        {steps.map((step, i) => (
          <li key={step.name}>
            <div>
              <h3 className="type-panel">{step.name}</h3>
              <p>{step.text}</p>
            </div>
            {stage(STEP_AT[i], i, `st-still st-still-${i}`)}
          </li>
        ))}
      </ol>
    </div>
  );
}

export default function Story({ r }) {
  const reduced = useReducedMotion();
  const small = useSyncExternalStore(watch, narrowOrShort, () => false);
  const data = useMemo(
    () => (r.result?.summary.total ? storyData({ requests: r.requests, result: r.result, ast: r.ast, firstReview: r.firstReview }) : null),
    [r.requests, r.result, r.ast, r.firstReview],
  );
  if (!data) {
    return (
      <section className="wrap section" aria-labelledby="st-title">
        <Title />
        <p>There are no past requests to replay yet.</p>
      </section>
    );
  }
  const total = data.result.summary.total;
  const steps = stepsFor(data, total);
  const digest = r.receipt.contentHash;
  const stage = (progress, i, className) => (
    <Stage
      data={data} progress={progress} digest={digest} title={r.title} total={total} className={className}
      label={`${steps[i].name}. ${steps[i].text}`}
    />
  );
  const View = reduced || small ? Stacked : Pinned;
  return (
    <section className="st-section" aria-labelledby="st-title">
      <View steps={steps} stage={stage} />
    </section>
  );
}
