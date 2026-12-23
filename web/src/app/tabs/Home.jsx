import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { AnimatedNumber, Button, Card, Icon, PageHead, Stat } from '../../ds/index.js';
import { SPRING_UI } from '../../motion/tokens.js';
import { DEFAULT_PACK_ID, getPolicyPack } from '../../../../src/data/policy-packs.js';
import { hasDollars, inKeyOrder, money, plural } from '../../workspace/model.js';
import { jiraEmpty } from '../../workspace/jiraNoticeModel.js';
import { JiraEmpty } from '../../workspace/JiraNotice.jsx';
import '../../workspace/jira-notice.css';
import proof from '../../proof.json';
import { useApp } from '../context.js';
import Scene from '../rehearse/Scene.jsx';
import '../home.css';

const KEY = 'rehearsal.tour';
const FIRST_DRAFT = getPolicyPack(DEFAULT_PACK_ID).policies[0].id;

/* Storage may be blocked; the tour then lasts until the page is left. */
let memory = { done: [], muted: [] };
const read = () => {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(KEY));
    if (Array.isArray(saved?.done) && Array.isArray(saved?.muted)) return saved;
  } catch { /* blocked or unreadable */ }
  return memory;
};
const write = (value) => {
  memory = value;
  try { window.sessionStorage.setItem(KEY, JSON.stringify(value)); } catch { /* blocked */ }
};

export default function Home({ r }) {
  const app = useApp();
  const [tour, setTour] = useState(read);
  const [picked, setPicked] = useState(null);
  const { summary, traces } = r.result;
  const firstChanged = inKeyOrder(r.requests).find((q) => traces.some((t) => t.requestId === q.id && t.flipped));

  const steps = [
    {
      id: 'draft', name: 'Pick a draft rule', button: 'Pick a draft rule',
      text: 'Choose a draft or write your own, then drag an amount. Every past request is replayed at once.',
      real: r.canUndo || (r.packId === DEFAULT_PACK_ID && r.policyId !== FIRST_DRAFT),
      run: () => app.go('rehearse'),
    },
    {
      id: 'graph', name: 'Break a Teamwork Graph link', button: 'Open Teamwork Graph',
      text: 'Switch off one link, such as team membership, and see which requests lose their answer.',
      real: Object.values(r.disabledEdges).some(Boolean),
      run: () => app.go('graph'),
    },
    {
      id: 'explain', name: 'Read a changed request', button: 'Read a changed request',
      text: firstChanged ? `${firstChanged.key} gets a different answer under this draft. See the sentence that decided it.`
        : 'This draft changes no answers yet. Change an amount first.',
      real: false,
      run: () => { app.go('rehearse'); if (firstChanged) app.explain(firstChanged.id); },
    },
    {
      id: 'receipt', name: 'Print the receipt', button: 'Print the receipt',
      text: 'One sheet with the rule, the figures and a digest anyone can check later.',
      real: false, run: app.openPrinter,
    },
    {
      id: 'publish', name: 'Publish to the Jira gate', button: 'Review and publish',
      text: 'Decide the requests nobody can answer yet, then put the rule in force.',
      real: false, run: app.openPublish,
    },
  ];

  const isDone = (s) => tour.done.includes(s.id) || (s.real && !tour.muted.includes(s.id));
  // What has really happened is remembered, so undoing it later does not take the tick back.
  const happened = steps.filter((s) => s.real).map((s) => s.id).join();
  useEffect(() => {
    setTour((now) => {
      const real = happened ? happened.split(',') : [];
      const muted = now.muted.filter((id) => real.includes(id));
      const done = [...new Set([...now.done, ...real.filter((id) => !muted.includes(id))])];
      if (done.length === now.done.length && muted.length === now.muted.length) return now;
      const next = { done, muted };
      write(next);
      return next;
    });
  }, [happened]);

  const nowAt = steps.findIndex((s) => !isDone(s));
  const at = picked ?? (nowAt < 0 ? steps.length - 1 : nowAt);
  const step = steps[at];
  const count = steps.filter(isDone).length;
  const run = () => {
    const next = { ...tour, done: [...new Set([...tour.done, step.id])] };
    write(next);
    setTour(next);
    setPicked(null);
    step.run();
  };
  const restart = () => {
    const next = { done: [], muted: steps.filter((s) => s.real).map((s) => s.id) };
    write(next);
    setTour(next);
    setPicked(null);
  };

  const empty = !r.requests.length;
  const impact = r.graphImpact.undecided;

  return (
    <div className="app-home">
      <PageHead
        title="Rehearse a rule before it is live"
        lead={empty ? 'Replay a draft spending rule on past requests and see what would change.'
          : <>Replay a draft spending rule on {plural(r.requests.length, r.run?.mode === 'jira' ? 'request from Jira' : 'invented sample request', r.run?.mode === 'jira' ? 'requests from Jira' : 'invented sample requests')} and see what would change.</>}
      />
      {empty ? (
        jiraEmpty(r) && !r.error ? <JiraEmpty r={r} /> : (
          <Card role="status">
            <p>{r.status === 'loading' ? 'Loading requests.' : r.error ? r.error.message : 'There are no requests to replay.'}</p>
            {r.status !== 'loading' && <Button onClick={() => r.useSample()}>Use sample data</Button>}
          </Card>
        )
      ) : (
        <>
          <Card className="app-tour" aria-labelledby="app-tour-title">
            <div className="app-tour-top">
              <p className="app-tour-count" aria-live="polite">{count === steps.length ? 'Tour complete' : `Step ${at + 1} of ${steps.length}`}</p>
              <Button size="sm" variant="ghost" onClick={restart} disabled={!count && picked === null}>Start again</Button>
            </div>
            <div className="app-tour-now">
              <motion.div key={step.id} initial={{ opacity: 0.3, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={SPRING_UI}>
                <h2 id="app-tour-title">{step.name}</h2>
                <p>{step.text}</p>
                <Button variant="primary" size="lg" onClick={run}>{step.button}<Icon name="arrow" /></Button>
              </motion.div>
              <Scene step={at} />
            </div>
            <ol className="app-tour-steps">
              {steps.map((s, i) => {
                const done = isDone(s);
                const state = done ? 'done' : i === nowAt ? 'now' : 'next';
                return (
                  <li key={s.id} data-state={state}>
                    <button type="button" aria-current={i === at ? 'step' : undefined} onClick={() => setPicked(i)}>
                      <span className="app-tour-mark" aria-hidden="true">{done ? <Icon name="tick" size={16} /> : i + 1}</span>
                      <span>{s.name}<span className="visually-hidden">, {state === 'done' ? 'done' : state === 'now' ? 'do this now' : 'still to do'}</span></span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </Card>

          <Card className="app-kpis" aria-label="Where this draft stands">
            <Stat label="Decided requests" tone="emerald" value={summary.total - summary.undecided} line={`of ${summary.total}`} onClick={() => app.go('rehearse')} />
            <Stat label="Would change" tone="cobalt" value={summary.flipped}
              line={hasDollars(r.requests) ? <><AnimatedNumber value={summary.flippedAmount} format={money} /> in changed requests</> : 'answers'}
              onClick={() => app.go('rehearse')} />
            <Stat label="Undecided without the graph" value={impact.withoutGraph} line={`${impact.full} with it`} onClick={() => app.go('graph')} />
            <Stat label="Attacks blocked" value={proof.attacks.blocked} line={`${proof.attacks.blocked} of ${proof.attacks.total} in our test run`} onClick={() => app.go('proof')} />
          </Card>
        </>
      )}
    </div>
  );
}
