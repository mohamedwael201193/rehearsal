import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Button, Slider, AnimatedNumber } from '../ds/index.js';
import { buildReceipt } from '../printer/receiptModel.js';
import { money } from '../workspace/model.js';
import { SPRING_UI, EASE } from '../motion/tokens.js';
import { approvalLimit, replayAt } from './preview.js';

const TABS = [['delta', 'Rehearsal delta'], ['graph', 'Teamwork Graph'], ['receipt', 'Receipt']];
const OUTCOMES = [['AUTO_APPROVED', 'Approved'], ['NEEDS_FINANCE', 'To Finance'], ['NEEDS_VP', 'To VP'], ['REFUSED', 'Refused'], ['UNDECIDED', 'Undecided']];

function Split({ label, traces, field }) {
  const counts = OUTCOMES.map(([key, word]) => ({ key, word, n: traces.filter((t) => t[field] === key).length })).filter((c) => c.n);
  return (
    <div className="site-split">
      <span>{label}</span>
      <div className="site-split-bar" role="img" aria-label={`${label}: ${counts.map((c) => `${c.n} ${c.word}`).join(', ')}`}>
        {counts.map((c) => <i key={c.key} data-kind={c.key} style={{ flexGrow: c.n }}>{c.n}</i>)}
      </div>
    </div>
  );
}

function Delta({ r }) {
  const limit = useMemo(() => approvalLimit(r.ast), [r.ast]);
  const [value, setValue] = useState(null);
  useEffect(() => setValue(null), [r.ast]);
  const now = value ?? limit?.token.value;
  const result = useMemo(
    () => (value === null ? r.result : replayAt({ ast: r.ast, limit, value, requests: r.requests, announcementTeam: r.announcementTeam, spaceTeams: r.spaceTeams }).result),
    [value, limit, r.result, r.ast, r.requests, r.announcementTeam, r.spaceTeams],
  );
  const { summary, traces } = result;
  return (
    <div className="site-delta">
      <div className="site-delta-figures">
        <p className="site-huge"><AnimatedNumber value={summary.flipped} /><small> of {summary.total}</small></p>
        <p>requests would get a different answer</p>
        <p className="site-money"><AnimatedNumber value={summary.flippedAmount} format={money} /></p>
        <p>on those requests</p>
      </div>
      <div className="site-delta-side">
        <Split label="Answered before" traces={traces} field="previousOutcome" />
        <Split label="Under this draft" traces={traces} field="rehearsedOutcome" />
        <ul className="site-legend">
          {OUTCOMES.filter(([key]) => traces.some((t) => t.previousOutcome === key || t.rehearsedOutcome === key))
            .map(([key, word]) => <li key={key}><i data-kind={key} />{word}</li>)}
        </ul>
        {limit && (
          <div className="site-try">
            <p>{limit.clause.rawText.slice(0, limit.token.start - limit.clause.span.start)}<b>{money(now)}</b>{limit.clause.rawText.slice(limit.token.end - limit.clause.span.start)}</p>
            <Slider value={now} {...limit.spec} onChange={setValue} format={money} ariaLabel="Amount approved without a person" />
          </div>
        )}
      </div>
    </div>
  );
}

function GraphPeek({ r }) {
  const [broken, setBroken] = useState(false);
  const impact = r.graphImpact.undecided;
  const count = broken ? impact.withoutTeams : impact.full;
  // A request the team link decides, so the picture names a real person.
  const example = useMemo(() => {
    const flipped = new Set(r.result.traces.filter((t) => t.flipped).map((t) => t.requestId));
    return r.requests.find((q) => flipped.has(q.id) && q.teams?.length && q.goals?.length)
      ?? r.requests.find((q) => q.teams?.length && q.goals?.length) ?? r.requests.find((q) => q.teams?.length) ?? r.requests[0];
  }, [r.requests, r.result]);
  if (!example) return null;
  const team = example.teams?.[0] ?? 'Team unknown';
  const goal = example.goals?.[0]?.name ?? 'No goal linked';
  const nodes = [['Requester', example.requester?.displayName ?? 'Unknown'], ['Team', broken ? 'Unknown' : team], ['Goal', goal]];
  return (
    <div className="site-peek">
      <div className="site-peek-chain">
        {nodes.map(([kind, name], i) => (
          <div key={kind} className="site-peek-step">
            {i > 0 && (
              <span className="site-peek-edge" data-broken={(broken && i === 1) || undefined} aria-hidden="true">
                <i /><i />
              </span>
            )}
            <div className="site-peek-node" data-lost={(broken && i === 1) || undefined}><span>{kind}</span><b>{name}</b></div>
          </div>
        ))}
      </div>
      <div className="site-peek-foot">
        <p aria-live="polite"><strong><AnimatedNumber value={count} /></strong> of {r.result.summary.total} requests cannot be decided {broken ? 'without the team link' : 'with teams read'}</p>
        <Button variant={broken ? 'secondary' : 'primary'} aria-pressed={broken} onClick={() => setBroken(!broken)}>
          {broken ? 'Restore the team link' : 'Break the team link'}
        </Button>
      </div>
    </div>
  );
}

function Strip({ r }) {
  const model = useMemo(() => (r.receipt ? buildReceipt({
    result: r.result, receipt: r.receipt, title: r.title, requests: r.requests,
    source: r.run?.source, sourceLabel: r.sourceLabel, run: r.run,
  }) : null), [r.receipt, r.result, r.title, r.requests, r.run, r.sourceLabel]);
  if (!model) return null;
  const big = model.rows.filter((row) => row.type === 'big');
  const digest = model.rows.find((row) => row.type === 'digest');
  return (
    <div className="site-strip">
      <div className="site-strip-slot" aria-hidden="true" />
      <div className="site-strip-window">
        <motion.div className="site-strip-paper" initial={{ y: '-100%' }} animate={{ y: 0 }} transition={{ duration: 1.4, ease: EASE }}>
          <b>{model.title}</b>
          {big.map((row) => <p key={row.label}><span>{row.label}</span><strong>{row.value}</strong></p>)}
          <span>{digest.label}</span>
          {digest.lines.map((line) => <code key={line}>{line}</code>)}
        </motion.div>
      </div>
    </div>
  );
}

export default function Preview({ r, onOpenApp }) {
  const [tab, setTab] = useState('delta');
  const list = useRef(null);
  const key = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = TABS[(TABS.findIndex(([id]) => id === tab) + step + TABS.length) % TABS.length][0];
    setTab(next);
    list.current.querySelector(`#site-tab-${next}`).focus();
  };
  const ready = r.policy.canReplay && r.result?.summary.total > 0;
  return (
    <div className="site-window">
      <div className="site-window-bar">
        <div className="site-tabs" role="tablist" aria-label="Live preview" ref={list} onKeyDown={key}>
          {TABS.map(([id, label]) => (
            <button key={id} type="button" role="tab" id={`site-tab-${id}`} aria-selected={tab === id} aria-controls="site-tabpanel" tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}>
              {tab === id && <motion.span layoutId="site-tab-pill" className="site-tab-pill" transition={SPRING_UI} />}
              <span>{label}</span>
            </button>
          ))}
        </div>
        <span className="site-sample">Sample data, {r.result?.summary.total ?? 0} requests</span>
      </div>
      <div className="site-window-body" role="tabpanel" id="site-tabpanel" aria-labelledby={`site-tab-${tab}`}>
        {!ready ? (
          <div className="site-blocked">
            <p>The draft in the app cannot be replayed yet, so there are no figures to show.</p>
            <Button variant="primary" onClick={() => onOpenApp('rehearse')}>Fix the draft</Button>
          </div>
        ) : tab === 'delta' ? <Delta r={r} /> : tab === 'graph' ? <GraphPeek r={r} /> : <Strip r={r} />}
      </div>
    </div>
  );
}
