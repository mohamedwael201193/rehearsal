import { copyDigest } from './copyDigest.js';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createReceipt } from '../../../src/engine/receipt.js';
import { DIGEST_LABEL, buildReceipt, digestGroups, teethPolygon, toJson, toText } from './receiptModel.js';
import './printer.css';

/* One feed step per printed line. */
const LINE_MS = 75;

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function modelFor(r, publication) {
  if (!r.result?.summary.total || !r.receipt || r.overlayActive) return null;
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
      if (node.offsetWidth) node.style.setProperty('--teeth', teethPolygon(node.offsetWidth, node.offsetHeight, { flatTop: true }));
    };
    cut();
    const observer = new ResizeObserver(cut);
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref]);
}

/* Back of the machine: the housing and the dark slot the paper leaves from. */
function Housing({ printing }) {
  return (
    <div className="rp-housing" aria-hidden="true">
      <div className="rp-cover">
        <span className="rp-brand">Rehearsal</span>
        <span className="rp-plate">TP-58</span>
      </div>
      <span className="rp-vents" />
      <div className="rp-face">
        <span>Receipt printer</span>
        <span className="rp-power">
          {printing ? 'Printing' : 'Ready'}
          <span className={printing ? 'rp-led rp-led-busy' : 'rp-led'} />
        </span>
      </div>
      <div className="rp-slot" />
    </div>
  );
}

/* In front of the paper: the lower lip of the slot and its tear bar. */
function Lip() {
  const teeth = Array.from({ length: 101 }, (_, i) => `${i * 4},${i % 2 ? 7 : 1}`).join(' ');
  return (
    <div className="rp-lip" aria-hidden="true">
      <div className="rp-lip-bar" />
      <svg className="rp-tear" viewBox="0 0 400 8" preserveAspectRatio="none" focusable="false">
        <polygon points={`0,0 ${teeth} 400,0`} />
      </svg>
    </div>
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

function Stage({ name, done, busy, detail }) {
  const state = done ? 'done' : busy ? 'busy' : 'waiting';
  return (
    <li className={`rp-stage rp-stage-${state}`} data-state={state}>
      <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="10.5" />
        {done && <path d="M7 12.5l3.4 3.4L17.2 9" />}
      </svg>
      <span className="rp-stage-name">{name}</span>
      <span className="rp-stage-detail">{detail}</span>
      <span className="visually-hidden">{done ? ', done' : busy ? ', in progress' : ', waiting'}</span>
    </li>
  );
}

/* The digest of what is on screen now; characters that differ from `earlier` are underlined. */
function LiveDigest({ hash, earlier }) {
  const groups = digestGroups(hash, earlier);
  const marked = groups.some((group) => group.some((c) => c.changed));
  return (
    <div className="rp-live">
      <p className="rp-live-label">{DIGEST_LABEL}</p>
      <code className="rp-groups" data-digest={hash}>
        {groups.map((group, g) => (
          <span key={g}>{group.map((c, i) => (c.changed ? <mark key={i}>{c.char}</mark> : c.char))}</span>
        ))}
      </code>
      <p className="rp-live-note">{marked ? 'Underlined characters changed with the rule.' : 'Edit the rule and this changes.'}</p>
    </div>
  );
}

/* The previous value of a string, kept until it changes again. */
function useEarlier(value) {
  const [pair, setPair] = useState({ now: value, before: null });
  if (pair.now !== value) setPair({ now: value, before: pair.now });
  return pair.now === value ? pair.before : pair.now;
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


export function PrinterUnit({ r, publication = null, autoPrint = false, whenSeen = false, intro = null }) {
  const live = useMemo(() => modelFor(r, publication),
    [r.result, r.receipt, r.title, r.requests, r.run, r.sourceLabel, r.ownerDecisions, publication]);
  const [job, setJob] = useState(null);
  const [printing, setPrinting] = useState(false);
  /* Set only once a working observer has reported the printer as not yet in view. */
  const [waiting, setWaiting] = useState(false);
  const [line, setLine] = useState({ at: 0, of: 0 });
  const [said, setSaid] = useState('');
  const [fallback, setFallback] = useState('');
  const root = useRef(null);
  const head = useRef(null);
  const feed = useRef(null);
  const paper = useRef(null);
  const animation = useRef(null);
  const counter = useRef(0);
  const started = useRef(false);
  const latest = useRef(null);
  useTeeth(paper);

  const shown = job?.model ?? live;
  const stale = Boolean(job && live && live.signature !== job.signature);
  const earlier = useEarlier(live?.digest ?? '');

  const print = useCallback(() => {
    if (!live) return;
    const model = modelFor({ ...r, receipt: stamped(r) }, publication);
    counter.current += 1;
    started.current = true;
    setWaiting(false);
    setSaid('');
    setFallback('');
    setPrinting(!reducedMotion());
    setJob({ id: counter.current, model, signature: live.signature });
  }, [live, r, publication]);
  latest.current = print;

  const ready = Boolean(live);

  useEffect(() => {
    if (autoPrint && ready && !started.current) latest.current();
  }, [autoPrint, ready]);

  /* Print on first sight. Without an observer, or with motion reduced, the finished receipt just stays. */
  useEffect(() => {
    if (!whenSeen || !ready || started.current || reducedMotion() || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry.isIntersecting && entry.intersectionRatio >= 0.9) {
        observer.disconnect();
        latest.current();
      } else if (!entry.isIntersecting) {
        /* Already scrolled past: leave it printed. */
        setWaiting(entry.boundingClientRect.top > 0);
      }
    }, { threshold: [0, 0.9] });
    observer.observe(head.current);
    return () => observer.disconnect();
  }, [whenSeen, ready]);

  useLayoutEffect(() => {
    if (!job) return undefined;
    const node = feed.current;
    if (reducedMotion() || !node.animate) {
      setPrinting(false);
      return undefined;
    }
    /* The leading edge is the bottom of the paper, so it comes out last line first. */
    const height = paper.current.offsetHeight;
    const pitch = parseFloat(getComputedStyle(paper.current).lineHeight) || 20;
    const lines = Math.max(1, Math.ceil(height / pitch));
    const frames = [];
    for (let i = 0; i <= lines; i += 1) {
      const y = `translateY(${Math.min(0, i * pitch - height)}px)`;
      frames.push({ transform: y, offset: i / lines });
      if (i < lines) frames.push({ transform: y, offset: (i + 0.45) / lines });
    }
    const run = node.animate(frames, { duration: lines * LINE_MS, easing: 'linear', fill: 'backwards' });
    animation.current = run;
    const count = () => setLine({ at: Math.min(lines, Math.floor(((run.currentTime ?? 0) / LINE_MS))), of: lines });
    count();
    const timer = setInterval(count, LINE_MS);
    run.onfinish = () => {
      clearInterval(timer);
      setPrinting(false);
    };
    return () => {
      clearInterval(timer);
      run.onfinish = null;
      run.cancel();
      animation.current = null;
    };
  }, [job]);

  const finish = () => {
    if (printing) animation.current?.finish();
  };

  const [copied, setCopied] = useState(false);
  const [copyManual, setCopyManual] = useState('');
  const copiedTimer = useRef(null);
  useEffect(() => () => clearTimeout(copiedTimer.current), []);
  const copy = async () => {
    const digest = shown.digest;
    const ok = await copyDigest(digest, root.current);
    clearTimeout(copiedTimer.current);
    setCopied(ok);
    if (ok) copiedTimer.current = setTimeout(() => setCopied(false), 2500);
    setCopyManual(ok ? '' : digest);
    setSaid(ok ? 'Digest copied.' : 'Copying is blocked here. Select the digest below.');
    if (ok) setFallback('');
  };

  const download = (kind) => {
    const text = kind === 'json' ? toJson(shown) : toText(shown);
    let ok = true;
    try {
      const url = URL.createObjectURL(new Blob([text], { type: kind === 'json' ? 'application/json' : 'text/plain' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `rehearsal-receipt-${shown.digest.slice(0, 8)}.${kind}`;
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
  const state = printing ? 'printing' : waiting && !job ? 'idle' : 'done';
  const total = r.result?.summary.total ?? 0;
  const printed = state === 'done' && Boolean(shown) && !stale;
  let printDetail = 'Waiting';
  if (printing) printDetail = `Line ${line.at} of ${line.of}`;
  else if (stale) printDetail = 'Printed copy is for the earlier draft';
  else if (printed) printDetail = 'Receipt printed below the tear bar';

  return (
    <div className="rp-unit" ref={root}>
      <div className="rp-controls">
        {intro}
        <ol className="rp-stages">
          <Stage name="Replay" done={Boolean(live)} detail={live ? `${total} past requests answered again` : 'No requests yet'} />
          <Stage name="Digest" done={Boolean(live)} detail={live ? 'SHA-256 computed in this browser' : 'Waiting'} />
          <Stage name="Print" done={printed} busy={printing} detail={printDetail} />
        </ol>
        {live && <LiveDigest hash={live.digest} earlier={stale ? job.model.digest : earlier || null} />}
        {stale && !printing && <p className="rp-stale" role="status">The printed receipt is for the earlier draft.</p>}
        <div className="rp-buttons">
          <button type="button" className="rp-btn rp-btn-main" onClick={printing ? finish : print} disabled={!live}>
            {printing ? 'Finish now' : job || (state === 'done' && live) ? 'Print again' : 'Print receipt'}
          </button>
          <div className="rp-actions">
            <button type="button" className={'rp-btn' + (copied ? ' is-copied' : '')} onClick={copy} disabled={!shown} data-copied={copied || undefined}>{copied ? 'Copied' : 'Copy digest'}</button>
            <button type="button" className="rp-btn" onClick={() => download('txt')} disabled={!shown}>Download text</button>
            <button type="button" className="rp-btn" onClick={() => download('json')} disabled={!shown}>Download JSON</button>
          </div>
        </div>
        {publication?.differs && (
          <p className="rp-stale" role="alert">The published result differs from the one on screen. This receipt shows what was published.</p>
        )}
        {publication?.simulated && <p>Simulated: no Confluence page was created.</p>}
        {!publication?.simulated && url && (
          <p><a href={url} target="_blank" rel="noreferrer">Open the Confluence page</a></p>
        )}
        <p className="rp-said" role="status" aria-live="polite">{said}</p>
        {copyManual && (
          <label className="rp-manual">
            <span>Select and copy digest</span>
            <input className="rp-fallback" readOnly value={copyManual} onFocus={(event) => event.target.select()} />
          </label>
        )}
        {fallback && (
          <textarea className="rp-fallback" readOnly rows={8} value={fallback} aria-label="Receipt text to copy" onFocus={(event) => event.target.select()} />
        )}
      </div>

      {/* Pointer shortcut only; keyboard users have the "Finish now" button. */}
      <div className={`rp-machine rp-${state}`} onClick={finish}>
        <div ref={head}><Housing printing={printing} /></div>
        <Lip />
        <div className="rp-window">
          {state === 'idle' && <div className="rp-stub" aria-hidden="true" />}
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
    <section className={r.mode === 'forge' ? 'rp-section' : 'rp-section rp-hosted'} id="receipt" aria-labelledby="rp-headline">
      <PrinterUnit
        r={r}
        autoPrint={autoPrint}
        whenSeen
        intro={(
          <header className="rp-intro">
            <h2 className="type-section" id="rp-headline">Leave with proof.</h2>
            <p>Print what this draft would change. The digest covers the draft, the requests, their teams and the counts, so an edited record shows.</p>
          </header>
        )}
      />
    </section>
  );
}
export { ReceiptPrinter };
