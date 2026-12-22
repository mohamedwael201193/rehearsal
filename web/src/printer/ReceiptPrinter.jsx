import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createReceipt } from '../../../src/engine/receipt.js';
import { buildReceipt, teethPolygon, toJson, toText } from './receiptModel.js';
import './printer.css';

/* Relative length of each feed step, repeated over the rows. */
const PACE = [1, 0.7, 1.3, 0.8, 1, 1.8, 0.7, 1.1, 0.9, 1.5];
const FEED_MS = 2200;

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function modelFor(r, publication) {
  if (!r.result?.summary.total || !r.receipt) return null;
  return buildReceipt({
    result: r.result, receipt: r.receipt, title: r.title, requests: r.requests,
    source: r.run?.source, sourceLabel: r.sourceLabel, run: r.run,
    ownerDecisions: r.ownerDecisions, publication,
  });
}

/* The receipt's time is the moment of printing; the content must stay the same. */
function stamped(r) {
  try {
    const fresh = createReceipt({
      ast: r.ast, requests: r.requests, result: r.result,
      timestamp: new Date().toISOString(), mode: r.receipt.mode,
    });
    return fresh.contentHash === r.receipt.contentHash ? fresh : r.receipt;
  } catch {
    return r.receipt;
  }
}

function useTeeth(ref) {
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const cut = () => {
      if (node.offsetWidth) node.style.setProperty('--teeth', teethPolygon(node.offsetWidth, node.offsetHeight));
    };
    cut();
    const observer = new ResizeObserver(cut);
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref]);
}

function Body({ printing }) {
  const cutter = Array.from({ length: 76 }, (_, i) => `${22 + i * 5},${i % 2 ? 80 : 76}`).join(' ');
  return (
    <svg className="rp-body" viewBox="0 0 420 96" aria-hidden="true" focusable="false">
      <rect className="rp-shell" x="0.5" y="0.5" width="419" height="95" rx="12" />
      <path className="rp-hair" d="M12 36.5H408" />
      <text className="rp-mark-shade" x="24" y="23">Rehearsal</text>
      <text className="rp-mark" x="24" y="24">Rehearsal</text>
      <circle className={printing ? 'rp-light rp-light-busy' : 'rp-light'} cx="392" cy="19" r="4" />
      <rect className="rp-slot" x="18" y="58" width="384" height="17" rx="4" />
      <path className="rp-lip" d="M22 75.5H398" />
      <polyline className="rp-cutter" points={cutter} />
    </svg>
  );
}

function MiniScore({ notes }) {
  const y = [8, 20, 32, 44, 60];
  const size = notes.length > 80 ? 1.6 : 2.6;
  return (
    <svg className="rp-score" viewBox="0 0 300 68" aria-hidden="true" focusable="false">
      {y.map((line, i) => <path key={line} className={i === 4 ? 'rp-staff rp-staff-dash' : 'rp-staff'} d={`M0 ${line}H300`} />)}
      {notes.map((note) => {
        const x = note.at * 300;
        const to = y[note.to];
        const s = note.mark === 'same' ? size * 0.6 : size;
        return (
          <g key={note.at}>
            {note.from != null && (
              <>
                <path className="rp-stem" d={`M${x} ${y[note.from]}V${to}`} />
                <circle className="rp-ring" cx={x} cy={y[note.from]} r={size * 0.8} />
              </>
            )}
            {note.mark === 'refused' && <rect x={x - s} y={to - s} width={s * 2} height={s * 2} />}
            {note.mark === 'tightened' && <path d={`M${x} ${to - s * 1.3}L${x + s * 1.3} ${to}L${x} ${to + s * 1.3}L${x - s * 1.3} ${to}Z`} />}
            {(note.mark === 'loosened' || note.mark === 'same') && <circle cx={x} cy={to} r={s} />}
            {note.mark === 'undecided' && <circle className="rp-ring" cx={x} cy={to} r={s} />}
          </g>
        );
      })}
    </svg>
  );
}

function Row({ row }) {
  if (row.type === 'rule') return <div data-row className={row.dashed ? 'rp-rule rp-rule-dash' : 'rp-rule'} />;
  if (row.type === 'pair') return <div data-row className="rp-pair"><span>{row.label}</span><span>{row.value}</span></div>;
  if (row.type === 'big') {
    return (
      <div data-row className="rp-big">
        <span>{row.label}</span><strong>{row.value}</strong><span>{row.note}</span>
      </div>
    );
  }
  if (row.type === 'digest') {
    return (
      <div data-row className="rp-digest">
        <span>{row.label}</span>
        {row.lines.map((line, i) => <code key={i}>{line}</code>)}
      </div>
    );
  }
  return <div data-row className={`rp-${row.type}`}>{row.text}</div>;
}

async function copyText(text, host) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.className = 'rp-offscreen';
    area.readOnly = true;
    host.appendChild(area);
    area.select();
    let done = false;
    try { done = document.execCommand('copy'); } catch { done = false; }
    area.remove();
    return done;
  }
}

export function PrinterUnit({ r, publication = null, autoPrint = false, intro = null }) {
  const live = useMemo(() => modelFor(r, publication),
    [r.result, r.receipt, r.title, r.requests, r.run, r.sourceLabel, r.ownerDecisions, publication]);
  const [job, setJob] = useState(null);
  const [printing, setPrinting] = useState(false);
  const [said, setSaid] = useState('');
  const [fallback, setFallback] = useState('');
  const root = useRef(null);
  const device = useRef(null);
  const feed = useRef(null);
  const paper = useRef(null);
  const stub = useRef(null);
  const animations = useRef([]);
  const counter = useRef(0);
  const started = useRef(false);
  useTeeth(paper);
  useTeeth(stub);

  const shown = job?.model ?? live;
  const stale = Boolean(job && live && live.signature !== job.signature);

  const print = useCallback(() => {
    if (!live) return;
    const model = modelFor({ ...r, receipt: stamped(r) }, publication);
    counter.current += 1;
    setSaid('');
    setFallback('');
    setPrinting(!reducedMotion());
    setJob({ id: counter.current, model, signature: live.signature });
  }, [live, r, publication]);

  useEffect(() => {
    if (autoPrint && live && !started.current) {
      started.current = true;
      print();
    }
  }, [autoPrint, live, print]);

  useLayoutEffect(() => {
    if (!job) return undefined;
    const node = feed.current;
    if (reducedMotion() || !node.animate) {
      setPrinting(false);
      return undefined;
    }
    /* The leading edge is the bottom of the paper, so rows appear from the last one up. */
    const stops = [...paper.current.querySelectorAll('[data-row]')].map((row) => row.offsetTop).reverse();
    stops.push(0);
    const weights = stops.map((_, i) => PACE[i % PACE.length]);
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    let at = 0;
    let y = `${-paper.current.offsetHeight}px`;
    const paperFrames = [{ transform: `translateY(${y})`, offset: 0 }];
    const bodyFrames = [{ transform: 'translateY(0px)', offset: 0 }];
    stops.forEach((top, i) => {
      const next = `${-top}px`;
      const moved = (at + weights[i] * 0.55) / total;
      at += weights[i];
      const end = i === stops.length - 1 ? 1 : at / total;
      paperFrames.push({ transform: `translateY(${next})`, offset: moved }, { transform: `translateY(${next})`, offset: end });
      const jog = i === stops.length - 1 ? 0 : (i + 1) % 2;
      bodyFrames.push({ transform: `translateY(${jog}px)`, offset: moved }, { transform: `translateY(${jog}px)`, offset: end });
      y = next;
    });
    const options = { duration: FEED_MS, easing: 'linear', fill: 'backwards' };
    const main = node.animate(paperFrames, options);
    animations.current = [main, device.current.animate(bodyFrames, options)];
    main.onfinish = () => setPrinting(false);
    return () => {
      main.onfinish = null;
      animations.current.forEach((animation) => animation.cancel());
      animations.current = [];
    };
  }, [job]);

  const finish = () => {
    if (!printing) return;
    animations.current.forEach((animation) => animation.finish());
    setPrinting(false);
  };

  const copy = async () => {
    const ok = await copyText(shown.digest, root.current);
    setSaid(ok ? 'Digest copied.' : 'Copying is blocked here. Select the digest below.');
    setFallback(ok ? '' : shown.digest);
  };

  const download = (kind) => {
    const text = kind === 'json' ? toJson(job.model) : toText(job.model);
    let ok = true;
    try {
      const url = URL.createObjectURL(new Blob([text], { type: kind === 'json' ? 'application/json' : 'text/plain' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `rehearsal-receipt-${job.model.digest.slice(0, 8)}.${kind}`;
      root.current.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      ok = false;
    }
    /* Forge can block downloads without telling the page, so the text is shown too. */
    const offer = !ok || r.mode === 'forge';
    setFallback(offer ? text : '');
    setSaid(offer ? 'If no file arrived, select the text below and copy it.' : 'Download started.');
  };

  const url = publication?.page?.url ?? publication?.url;
  const state = !job ? 'idle' : printing ? 'printing' : 'done';

  return (
    <div className="rp-unit" ref={root}>
      <div className="rp-controls">
        {intro}
        {state !== 'done' && (
          <button type="button" className="rp-btn rp-btn-main" onClick={state === 'printing' ? finish : print} disabled={!live}>
            {state === 'printing' ? 'Finish now' : 'Print receipt'}
          </button>
        )}
        {state === 'done' && (
          <>
            {stale && <p className="rp-stale">The rule changed. Print again.</p>}
            <button type="button" className="rp-btn rp-btn-main" onClick={print}>Print again</button>
            <div className="rp-actions">
              <button type="button" className="rp-btn" onClick={copy}>Copy digest</button>
              <button type="button" className="rp-btn" onClick={() => download('txt')}>Download text</button>
              <button type="button" className="rp-btn" onClick={() => download('json')}>Download JSON</button>
            </div>
          </>
        )}
        {publication?.differs && (
          <p className="rp-stale" role="alert">The published result differs from the one on screen. This receipt shows what was published.</p>
        )}
        {publication?.simulated && <p>Simulated: no Confluence page was created.</p>}
        {!publication?.simulated && url && (
          <p><a href={url} target="_blank" rel="noreferrer">Open the Confluence page</a></p>
        )}
        <p className="rp-said" role="status" aria-live="polite">{said}</p>
        {fallback && (
          <textarea className="rp-fallback" readOnly rows={8} value={fallback} aria-label="Receipt text to copy" onFocus={(event) => event.target.select()} />
        )}
      </div>

      {/* Pointer shortcut only; keyboard users have the "Finish now" button. */}
      <div className={`rp-machine rp-${state}`} onClick={finish}>
        <div className="rp-device" ref={device}><Body printing={printing} /></div>
        <div className="rp-window">
          <div className="rp-stub" aria-hidden="true"><div className="rp-stub-paper" ref={stub} /></div>
          <div className="rp-feed" ref={feed}>
            <div className="rp-paper" ref={paper} role="group" aria-label="Receipt">
              {shown && (
                <>
                  <div data-row><MiniScore notes={shown.score} /></div>
                  {shown.rows.map((row, i) => <Row key={i} row={row} />)}
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ReceiptPrinter({ r, autoPrint = false }) {
  return (
    <section className="rp-section" id="receipt" aria-labelledby="rp-headline">
      <PrinterUnit
        r={r}
        autoPrint={autoPrint}
        intro={(
          <header className="rp-intro">
            <h2 id="rp-headline">Leave with proof.</h2>
            <p>Print what this draft would change, with a digest that shows if the record was edited.</p>
          </header>
        )}
      />
    </section>
  );
}
export { ReceiptPrinter };
