import { useMemo, useRef, useState } from 'react';
import { useMotionValueEvent, useReducedMotion, useScroll } from 'framer-motion';
import { scoreNotes } from '../printer/receiptModel.js';
import { money } from '../workspace/model.js';
import { Appear, SectionHead, useMedia } from './bits.jsx';

const STAGES = [
  ['Write the rule', 'Plain sentences, the way the policy already reads. A sentence that is not understood is marked and not applied.'],
  ['Replay the past', 'Every past request is answered again. Notes that move to another line would get a different answer.'],
  ['Leave with proof', 'A receipt records what would change, with a digest that shows when a record was edited.'],
];

const clamp = (n) => Math.min(1, Math.max(0, n));
const ease = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;
const mixBox = (a, b, t) => a.map((v, i) => mix(v, b[i], t));

/* The one scene. p runs 0 (sentences) to 0.5 (replayed) to 1 (receipt), and back. */
function Scene({ p, notes, sentences, figures, compact }) {
  const W = compact ? 360 : 760;
  const H = compact ? 440 : 520;
  const a = ease(clamp((p - 0.12) / 0.34));
  const b = ease(clamp((p - 0.62) / 0.3));
  const paper = compact ? [30, 40, 300, 360] : [210, 62, 340, 396];
  const [px, py, pw, ph] = paper;
  const lineY = (i) => {
    const write = (compact ? 78 : 100) + i * (compact ? 80 : 92);
    const replay = (compact ? 80 : 100) + i * (compact ? 66 : 78);
    const receipt = py + 30 + i * 15;
    return mix(mix(write, replay, a), receipt, b);
  };
  const x0 = mix(compact ? 12 : 40, px + 24, b);
  const x1 = mix(W - (compact ? 12 : 40), px + pw - 24, b);
  const box = mixBox(compact ? [4, 4, W - 8, H - 8] : [8, 8, W - 16, H - 16], paper, b);
  const textOut = clamp(1 - a * 2.2);
  const paperIn = clamp((b - 0.45) / 0.5);

  return (
    <div className="site-scene" style={{ '--w': W, '--h': H }} data-compact={compact || undefined}>
      <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        <rect className="site-sheet-paper" x={box[0]} y={box[1]} width={box[2]} height={box[3]} rx={mix(20, 6, b)} />
        {[0, 1, 2, 3, 4].map((i) => <line key={i} className="site-scene-line" x1={x0} x2={x1} y1={lineY(i)} y2={lineY(i)} />)}
        {notes.map((note, i) => {
          const enter = ease(clamp(a * 1.6 - note.at * 0.6));
          const moved = note.from != null;
          const shift = moved ? ease(clamp((p - 0.36 - note.at * 0.1) / 0.12)) : 1;
          const x = mix(x0 + 8, x1 - 8, note.at);
          const to = lineY(note.to);
          const y = moved ? mix(lineY(note.from), to, shift) : to;
          const size = mix(compact ? 3.2 : 5, compact ? 2.4 : 2.8, b);
          return (
            <g key={i} opacity={enter}>
              {moved && shift > 0.05 && <line className="site-scene-stem" x1={x} x2={x} y1={lineY(note.from)} y2={y} />}
              <circle className={moved && shift > 0.5 ? 'site-scene-lit' : 'site-scene-note'} cx={x} cy={y} r={moved && shift > 0.5 ? size * 1.2 : size} />
            </g>
          );
        })}
        <g opacity={paperIn}>
          <path className="site-scene-tear" d={`M${px} ${py + ph - 46}H${px + pw}`} />
        </g>
      </svg>
      {textOut > 0 && sentences.map((s, i) => (
        <p key={i} className="site-scene-sentence" style={{ top: `${(lineY(i) / H) * 100}%`, opacity: textOut }}>{s}</p>
      ))}
      {paperIn > 0 && (
        <div className="site-scene-receipt" style={{ left: `${((px + 24) / W) * 100}%`, width: `${((pw - 48) / W) * 100}%`, top: `${((py + 108) / H) * 100}%`, opacity: paperIn }}>
          <p><span>Answers changed</span><strong>{figures.flipped} of {figures.total}</strong></p>
          <p><span>On those requests</span><strong>{figures.amount}</strong></p>
          <p className="site-scene-digest"><span>SHA-256 digest</span><code>{figures.digest}</code></p>
        </div>
      )}
      <p className="visually-hidden">
        {p < 0.3 ? `The draft rule: ${sentences.join(' ')}` : p < 0.75 ? `${figures.flipped} of ${figures.total} requests would change.` : `Receipt: ${figures.flipped} of ${figures.total} changed, ${figures.amount}.`}
      </p>
    </div>
  );
}

export default function How({ r }) {
  const compact = useMedia('(max-width: 900px), (max-height: 620px)');
  const reduced = useReducedMotion();
  const track = useRef(null);
  const [p, setP] = useState(0);
  const { scrollYProgress } = useScroll({ target: track, offset: ['start start', 'end end'] });
  useMotionValueEvent(scrollYProgress, 'change', (v) => setP(Math.round(v * 400) / 400));

  const ready = r.policy.canReplay && r.result.summary.total > 0;
  const data = useMemo(() => ({
    notes: ready ? scoreNotes(r.result.traces, r.requests) : [],
    sentences: (r.ast.clauses ?? []).slice(0, 5).map((c) => c.rawText),
    figures: {
      flipped: r.result.summary.flipped,
      total: r.result.summary.total,
      amount: money(r.result.summary.flippedAmount),
      digest: r.receipt ? `${r.receipt.contentHash.slice(0, 24)}…` : '',
    },
  }), [ready, r.result, r.requests, r.ast, r.receipt]);

  const still = compact || reduced;
  const active = p < 0.3 ? 0 : p < 0.72 ? 1 : 2;
  const scenes = ready ? data : { ...data, figures: { ...data.figures, flipped: 0, amount: money(0), digest: '' } };
  // Scroll rests on each stage for a while before it moves on.
  const shown = p < 0.12 ? 0 : p < 0.88 ? (p - 0.12) / 0.76 : 1;

  return (
    <section className="site-how" id="how" aria-labelledby="site-how-title">
      <div className="site-wrap">
        <SectionHead id="site-how-title" title="Three steps, then you decide.">The rule is tried on what already happened, before it applies to anyone.</SectionHead>
      </div>
      {still ? (
        <ol className="site-wrap site-how-still">
          {STAGES.map(([title, text], i) => (
            <li key={title}>
              <Appear>
                <h3>{title}</h3>
                <p>{text}</p>
                <Scene p={i / 2} {...scenes} compact={compact} />
              </Appear>
            </li>
          ))}
        </ol>
      ) : (
        <div className="site-how-track" ref={track}>
          <div className="site-how-sticky">
            <div className="site-wrap site-how-grid">
              <ol className="site-how-steps">
                {STAGES.map(([title, text], i) => (
                  <li key={title} data-on={active === i || undefined} aria-current={active === i ? 'step' : undefined}>
                    <h3>{title}</h3>
                    <p>{text}</p>
                  </li>
                ))}
              </ol>
              <Scene p={shown} {...scenes} />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
