import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Counter, Meter, Press, SPRING_UI, SPRING_VALUE, EASE_DRAW } from '../motion/index.js';
import { currencyNote, dollarSegments, financeFlows, financeWords, flowWords, hasDollars, money, publishNote, readiness, verdictWords } from './model.js';
import { onlyInvented } from '../../../src/forge/sample-data.js';
import Lanes from './Lanes.jsx';
import Select from '../ui/Select.jsx';
import WeeklyDriftPanel, { weekSummary } from './WeeklyDriftStrip.jsx';

const ANSWERS = [['AUTO_APPROVED', 'Approve'], ['NEEDS_FINANCE', 'Finance'], ['NEEDS_VP', 'VP'], ['REFUSED', 'Refuse']];
const INSTANT = { duration: 0 };

export function Shape({ kind }) {
  return (
    <svg className={`ws-shape is-${kind}`} viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
      {kind === 'loosened' && <circle cx="6" cy="6" r="5" />}
      {kind === 'tightened' && <path d="M6 0L12 6L6 12L0 6Z" />}
      {kind === 'refused' && <><rect x="0.5" y="0.5" width="11" height="11" /><path d="M3.2 3.2 8.8 8.8M8.8 3.2 3.2 8.8" /></>}
      {kind === 'undecided' && <><circle cx="6" cy="6" r="5" /><path d="M4.4 4.6C4.4 2.8 7.6 2.8 7.6 4.6C7.6 5.7 6 5.6 6 7M6 8.4V9.2" /></>}
      {kind === 'same' && <circle cx="6" cy="6" r="2.5" />}
    </svg>
  );
}

function FinanceQueue({ finance, traces, instant, first }) {
  const words = financeWords(finance);
  const max = Math.max(finance.before, finance.after, 1);
  return (
    <section className="ws-dial ws-finance" aria-labelledby="ws-finance-title">
      <h3 id="ws-finance-title">{first} queue</h3>
      <p className="ws-figure">
        <Counter value={finance.after} instant={instant} />
        <span className="ws-unit">{finance.after === 1 ? 'review' : 'reviews'}</span>
      </p>
      <div className="ws-compare">
        {[['before', 'Today', finance.before], ['after', 'With this draft', finance.after]].map(([key, label, value]) => (
          <div key={key} data-bar={key}>
            <span>{label}</span>
            <Meter value={value} max={max} label={`${first} reviews, ${label.toLowerCase()}`} valueText={`${value} reviews`} instant={instant} />
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <p className="ws-figure-note"><strong data-testid="finance-words">{words.head}</strong>, {words.change.toLowerCase()}</p>
      <p className="ws-small">{finance.undecided ? `${finance.undecided} undecided, not counted` : 'None left undecided'}</p>
      <ul className="ws-flows" data-testid="finance-flows">
        {flowWords(financeFlows(traces)).map((line) => <li key={line}>{line}</li>)}
      </ul>
    </section>
  );
}

/* The same bar counted in answers, for request sets that carry no dollar amounts. */
const inAnswers = (s) => ({
  undecidedAmount: s.undecided,
  byDirection: Object.fromEntries(Object.entries(s.byDirection).map(([k, v]) => [k, { amount: v.count }])),
});

function DollarImpact({ summary, finished, instant, dollars }) {
  const segments = dollars ? dollarSegments(summary, finished) : dollarSegments(inAnswers(summary), inAnswers(finished));
  const changed = dollars ? summary.flippedAmount : summary.flipped;
  const format = dollars ? money : String;
  return (
    <section className="ws-dial ws-dollars" aria-labelledby="ws-dollars-title">
      <h3 id="ws-dollars-title">{dollars ? 'Dollar impact' : 'Answers changed'}</h3>
      <p className="ws-figure">
        <Counter value={changed} format={dollars ? money : undefined} instant={instant} />
        <span className="ws-unit">{dollars ? 'changes answer' : changed === 1 ? 'answer changes' : 'answers change'}</span>
      </p>
      <div className="ws-segbar" role="img" aria-label={segments.map((s) => `${s.label} ${format(s.amount)}`).join(', ')}>
        {segments.map((s) => (
          <motion.span
            key={s.kind} className={`ws-seg is-${s.kind}`} data-kind={s.kind}
            initial={false}
            animate={{ x: `${s.start * 100}%`, scaleX: s.share }}
            transition={instant ? INSTANT : SPRING_VALUE}
            style={{ originX: 0 }}
          />
        ))}
        {/* Edge marks of the hollow segment. Separate, because scaling would distort a side border. */}
        {segments.filter((s) => s.kind === 'undecided').flatMap((s) => [s.start, s.start + s.share].map((at, end) => (
          <motion.i
            key={end ? 'end' : 'start'} className={`ws-seg-edge${end ? ' is-end' : ''}`}
            initial={false}
            animate={{ x: `${at * 100}%`, opacity: s.share ? 1 : 0 }}
            transition={instant ? INSTANT : SPRING_VALUE}
          />
        )))}
      </div>
      <dl className="ws-amounts">
        {segments.map((s) => (
          <div key={s.kind} data-kind={s.kind}>
            <dt><Shape kind={s.kind} />{s.label}</dt>
            <dd>{format(s.amount)}</dd>
          </div>
        ))}
      </dl>
      {currencyNote(summary) && <p className="ws-small">{currencyNote(summary)}</p>}
    </section>
  );
}

function Ring({ fraction, ready, children }) {
  return (
    <div className={`ws-ring${ready ? ' is-ready' : ''}`}>
      <svg viewBox="0 0 80 80" width="80" height="80" aria-hidden="true">
        <circle className="ws-ring-track" cx="40" cy="40" r="35" />
        <motion.circle
          className="ws-ring-fill" cx="40" cy="40" r="35" transform="rotate(-90 40 40)"
          initial={false}
          animate={{ pathLength: fraction, opacity: fraction > 0 ? 1 : 0 }}
          transition={SPRING_VALUE}
        />
        {ready && (
          <motion.path
            className="ws-check" d="M26 41L36 51L55 31"
            initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.8, ease: EASE_DRAW }}
          />
        )}
      </svg>
      {!ready && <span className="ws-ring-text">{children}</span>}
    </div>
  );
}

function readyTitle(shown, done) {
  if (shown.blocked) return 'Blocked';
  if (shown.total) return `${shown.resolved} of ${shown.total} resolved`;
  return done ? 'Ready' : 'Replaying';
}

function Readiness({ r, ast, view, result, preview, requests, onShow, onSkip, onPublish, onPrint }) {
  const [asked, setAsked] = useState(false);
  const spaces = asked ? r.spaces : null;
  const spaceId = r.spaceId;
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [projects, setProjects] = useState([]);
  const [projectKey, setProjectKey] = useState(r.projectFilter ?? '');
  // A rule previewed on one project is meant for that project, until the publisher says otherwise.
  useEffect(() => { setProjectKey(r.projectFilter ?? ''); }, [r.projectFilter]);
  const [shared, setShared] = useState(false);
  const [sampleOk, setSampleOk] = useState(false);
  const forge = r.mode === 'forge';
  const invented = onlyInvented(r.run?.mode, requests);
  // What is on screen follows the replay; what may be published is judged on the whole result.
  const shown = readiness(ast, view.traces, r.ownerDecisions);
  const whole = readiness(ast, result.traces, r.ownerDecisions);
  const byId = new Map(requests.map((q) => [q.id, q]));
  const unlocked = view.done && whole.ready && !preview && r.status !== 'loading';

  const publish = async (event) => {
    const opener = event?.currentTarget;
    setBusy(true);
    setNote('');
    const response = await r.publish({ spaceId: forge ? spaceId : 'demo', title: r.title, projectKey: projectKey || undefined, graphAudience: shared ? 'SITE' : undefined, allowSampleRehearsal: invented && sampleOk });
    setBusy(false);
    if (!response.ok) setNote(response.error.message);
    // The button was disabled while working; focus it again so the dialog can return there.
    else {
      const said = publishNote(response.data, shared);
      if (said) setNote(said);
      requestAnimationFrame(() => { opener?.focus(); onPublish?.(response.data); });
    }
  };
  const start = async (event) => {
    if (!forge) return publish(event);
    setNote('');
    setBusy(true);
    const [response, found] = await Promise.all([r.ensureSpaces(), r.listProjects()]);
    setBusy(false);
    if (!response.ok) return setNote(response.error.message);
    // Without the list the rule still applies to the whole site, as the choice says.
    setProjects(found?.ok ? found.data.projects ?? [] : []);
    setAsked(true);
  };
  const sendAll = () => shown.open
    .filter((t) => !r.ownerDecisions[t.requestId])
    .forEach((t) => r.setOwnerDecision(t.requestId, 'NEEDS_FINANCE'));

  const ready = view.done && shown.ready;
  const title = readyTitle(shown, view.done);

  return (
    <section className="ws-dial ws-ready" aria-labelledby="ws-ready-title">
      <div className="ws-ready-head">
        <Ring fraction={shown.fraction} ready={ready}>
          {shown.blocked ? '!' : shown.total ? `${shown.resolved}/${shown.total}` : ''}
        </Ring>
        <div>
          <h3 id="ws-ready-title">Publish readiness</h3>
          <p className="ws-ready-state" data-testid="ready-state" aria-live="polite">{title}</p>
          <p className="ws-small">
            {shown.blocked ? 'Fix what is listed below first.'
              : shown.total ? (shown.resolved === shown.total ? 'Every request has an owner decision.' : 'Choose an answer for each undecided request.')
                : view.done ? 'No request is undecided.' : 'No undecided request so far.'}
          </p>
        </div>
      </div>

      <div className="ws-open">
        {shown.unparsed.map((clause) => (
          <div key={clause.id} className="ws-blocker">
            <p><strong>Not understood:</strong> <q>{clause.rawText}</q> This blocks publishing.</p>
            <button type="button" className="ws-mini" onClick={() => onShow(clause.id)}>Show sentence</button>
          </div>
        ))}
        {shown.invalid.map((d) => (
          <div key={d.message} className="ws-blocker">
            <p><strong>Impossible range:</strong> this blocks publishing.</p>
            <button type="button" className="ws-mini" onClick={() => onShow(d.clauseIds[0])}>Show sentence</button>
          </div>
        ))}
        {shown.total > 0 && (
          <ul>
            {shown.open.map((trace) => {
              const request = byId.get(trace.requestId);
              const chosen = r.ownerDecisions[trace.requestId];
              return (
                <li key={trace.requestId} data-open={trace.requestId}>
                  <button
                    type="button" className="ws-key ws-pick" title={request?.summary} aria-label={`Inspect ${request?.key}, ${request?.summary}`}
                    onClick={() => r.select(trace.requestId)}
                  >{request?.key}</button>
                  <span className="ws-answers" role="group" aria-label={`Your decision for ${request?.key}`}>
                    {ANSWERS.map(([verdict, plain]) => [verdict, verdict === 'NEEDS_FINANCE' ? r.firstReview : plain]).map(([verdict, label]) => (
                      <Press
                        key={verdict} className="ws-answer" aria-pressed={chosen === verdict}
                        aria-label={`${request?.key}: ${verdictWords(verdict, r.firstReview)}`}
                        onClick={() => r.setOwnerDecision(trace.requestId, chosen === verdict ? null : verdict)}
                      >{label}</Press>
                    ))}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {!shown.total && !shown.blocked && <p className="ws-small ws-clear">Nothing is waiting for an owner.</p>}
      </div>

      {shown.total > 0 && (
        <button type="button" className="ws-mini" disabled={shown.resolved === shown.total} onClick={sendAll}>Send all to {r.firstReview}</button>
      )}

      {spaces && spaces.length > 0 && (
        <div className="ws-field">
          <span aria-hidden="true">Announcement space</span>
          <Select
            ariaLabel="Announcement space" value={spaceId} placeholder="Choose a space" onChange={(id) => r.chooseSpace(id)}
            options={spaces.map((s) => ({ value: s.id, label: `${s.name} (${s.key})` }))}
          />
        </div>
      )}
      {spaces && spaces.length > 0 && (
        <div className="ws-field" data-testid="gate-scope">
          <span aria-hidden="true">The gate checks</span>
          <Select
            ariaLabel="The gate checks" value={projectKey} onChange={setProjectKey}
            options={[{ value: '', label: 'Every project on this site' }, ...(projectKey && !projects.some((p) => p.key === projectKey) ? [{ value: projectKey, label: `${projectKey} only` }] : []),
              ...projects.map((p) => ({ value: p.key, label: `${p.name} (${p.key}) only` }))]}
          />
          <p className="ws-small">One rule is in force at a time. This one replaces it.</p>
        </div>
      )}
      {spaces && spaces.length > 0 && (
        <label className="ws-tick" data-testid="graph-audience">
          <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />
          <span>Everyone on this site may read the rule in Teamwork Graph. Otherwise only you can. A page with a view restriction is never shared.</span>
        </label>
      )}
      {spaces && spaces.length > 0 && invented && (
        <label className="ws-tick" data-testid="allow-sample">
          <input type="checkbox" checked={sampleOk} onChange={(e) => setSampleOk(e.target.checked)} />
          <span>Put this rule in force although it was rehearsed on invented requests only. A Jira administrator has to confirm this.</span>
        </label>
      )}
      {spaces && !spaces.length && <p className="ws-small">There is no Confluence space you can publish to.</p>}

      <div className="ws-actions">
        <motion.span
          className="ws-unlock"
          initial={false}
          animate={{ scale: unlocked ? [0.95, 1] : 1 }}
          transition={unlocked ? { ...SPRING_UI, damping: 18 } : SPRING_UI}
        >
          <Press
            className="ws-button is-primary" data-locked={!unlocked}
            disabled={!unlocked || busy || (spaces !== null && !spaceId)}
            onClick={spaces ? publish : start}
          >
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <rect x="2.5" y="7" width="11" height="7.5" rx="1.5" />
              <path d={unlocked ? 'M5 7V4.5A3 3 0 0 1 10.8 3.4' : 'M5 7V4.8A3 3 0 0 1 11 4.8V7'} />
            </svg>
            {busy ? 'Working' : 'Publish with proof'}
          </Press>
        </motion.span>
        <Press className="ws-button" onClick={onPrint}>Print receipt</Press>
      </div>
      {!view.done && (
        <p className="ws-small">
          Showing {view.answered} of {requests.length}. <button type="button" className="ws-link" onClick={onSkip}>Skip to the end to publish</button>
        </p>
      )}
      {!forge && <p className="ws-small">Publishing is simulated here. Nothing is sent to Confluence.</p>}
      {note && <p className="ws-diag" role="alert">{note}</p>}
    </section>
  );
}

/* Region C: four figures in one row. Each opens its detail underneath, one at a time. */
export default function Instruments({ view, result, instant, onRehearseFix, ...rest }) {
  const { r, ast, requests } = rest;
  const [open, setOpen] = useState(null);

  const dollars = hasDollars(requests);
  const { summary } = view;
  const words = financeWords(view.finance);
  const week = weekSummary(r);
  const tiles = [
    {
      id: 'impact',
      label: dollars ? 'Dollar impact' : 'Answers changed',
      figure: <Counter value={dollars ? summary.flippedAmount : summary.flipped} format={dollars ? money : undefined} instant={instant} />,
      line: dollars ? `${summary.flipped} ${summary.flipped === 1 ? 'answer changes' : 'answers change'}` : `of ${view.answered} replayed`,
    },
    {
      id: 'queue',
      label: `${r.firstReview} queue`,
      figure: <>{view.finance.before} → <Counter value={view.finance.after} instant={instant} /></>,
      line: words.change,
    },
    {
      id: 'ready',
      label: 'Publish readiness',
      figure: readyTitle(readiness(ast, view.traces, r.ownerDecisions), view.done),
      line: 'Review and publish',
    },
    week && { id: 'week', label: 'Weekly guard', figure: week.figure, line: week.line },
  ].filter(Boolean);
  const panel = (id) => ({ id: `ws-panel-${id}`, className: `ws-panel ws-panel-${id}`, hidden: open !== id });

  return (
    <div className="ws-summary-strip">
      <div className="ws-kpis" data-count={tiles.length}>
        {tiles.map((tile) => (
          <button
            type="button" key={tile.id} className="ws-kpi" data-kpi={tile.id}
            aria-expanded={open === tile.id} aria-controls={`ws-panel-${tile.id}`}
            onClick={() => setOpen(open === tile.id ? null : tile.id)}
          >
            <span className="ws-kpi-label">{tile.label}</span>
            <strong>{tile.figure}</strong>
            <span className="ws-kpi-line">{tile.line}</span>
            <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" /></svg>
          </button>
        ))}
      </div>
      <div {...panel('impact')}>
        <DollarImpact summary={summary} finished={result.summary} instant={instant} dollars={dollars} />
      </div>
      <div {...panel('queue')}>
        <FinanceQueue first={r.firstReview} finance={view.finance} traces={view.traces} instant={instant} />
        {view.done && <Lanes routing={result.routing} />}
      </div>
      <div {...panel('ready')}>
        <Readiness view={view} result={result} {...rest} />
      </div>
      {week && (
        <div {...panel('week')}>
          <WeeklyDriftPanel r={r} onRehearseFix={onRehearseFix} />
        </div>
      )}
    </div>
  );
}
