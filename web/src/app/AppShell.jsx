import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { AppContext } from './context.js';
import Sidebar, { TABS } from './Sidebar.jsx';
import { Button, Card, Icon, Notice, PageHead } from '../ds/index.js';
import { SPRING_UI } from '../motion/tokens.js';
import { SAMPLE_OVERLAY_WARNING } from '../../../src/forge/notices.js';
import ExplainDrawer from './drawers/ExplainDrawer.jsx';
import PublishDrawer from './drawers/PublishDrawer.jsx';
import Home from './tabs/Home.jsx';
import Rehearse from './tabs/Rehearse.jsx';
import Graph from './tabs/Graph.jsx';
import RuleCheck from './tabs/RuleCheck.jsx';
import Proof from './tabs/Proof.jsx';
import Setup from './tabs/Setup.jsx';
import './shell.css';

const VIEWS = { home: Home, rehearse: Rehearse, graph: Graph, check: RuleCheck, proof: Proof, setup: Setup };
/* These tabs show figures from a replay, so they need a rule that can be replayed. */
const NEEDS_REPLAY = ['home', 'graph', 'proof'];
const EDGES = { teams: 'Team membership', goals: 'Goal links', space: 'Space audience', health: 'Goal health' };

function Strip({ r, app }) {
  const off = Object.keys(EDGES).filter((key) => r.disabledEdges?.[key]).map((key) => EDGES[key]);
  const empty = !r.requests?.length;
  const warnings = r.run?.warnings?.filter((w) => !(empty && w.code === 'TEAMS_INCOMPLETE')) ?? [];
  const fallback = r.jiraFallback && !empty;
  if (!off.length && !r.error && !warnings.length && !r.overlayActive && !fallback) return null;
  return (
    <div className="app-strip">
      {r.error && <Notice tone="ink" role="alert">{r.error.message}</Notice>}
      {off.length > 0 && (
        <Notice tone="cobalt" action={<Button size="sm" onClick={r.restoreEdges}>Restore links</Button>}>
          Switched off: {off.join(', ')}. Every figure in the app now shows that.
        </Notice>
      )}
      {fallback && (
        <Notice tone="cobalt" data-testid="jira-fallback" action={(
          <span className="app-strip-actions">
            {app.host === 'forge' && <Button size="sm" onClick={app.openSeed}>Seed 12 Jira issues</Button>}
            <Button size="sm" onClick={() => r.loadFromJql(r.jiraFallback.jql ?? '')}>Retry Jira JQL</Button>
          </span>
        )}>
          0 matching purchase issues in Jira — showing 48 Q4 sample requests
        </Notice>
      )}
      {r.overlayActive && (
        <Notice tone="ink" role="alert" data-testid="sample-overlay-warning" action={r.useSampleGraph
          ? <Button size="sm" onClick={() => r.setUseSampleGraph(false)}>Clear sample links</Button> : undefined}>
          {SAMPLE_OVERLAY_WARNING} Publishing and receipts are off until you clear them.
        </Notice>
      )}
      {warnings.length > 0 && (
        <Notice>
          {warnings[0].message}
          {warnings.length > 1 && (
            <details>
              <summary>{warnings.length - 1} more</summary>
              {warnings.slice(1).map((w, i) => <p key={`${w.code}-${i}`}>{w.message}</p>)}
            </details>
          )}
        </Notice>
      )}
    </div>
  );
}

function Blocked({ r, app }) {
  return (
    <>
      <PageHead title={TABS.find((t) => t.id === app.tab)?.label} />
      <Card className="app-blocked">
        <span className="app-blocked-mark" aria-hidden="true"><Icon name="question" size={28} /></span>
        <p aria-live="polite">{r.policy.message ?? 'This rule cannot be replayed yet.'}</p>
        <Button variant="primary" onClick={() => app.go('rehearse')}>Fix the rule in Rehearse</Button>
      </Card>
    </>
  );
}

/* The app, the same on the web and in Jira. onPublished(data) opens the printer on what was published. */
export default function AppShell({ r, host, tab, onTab, onPrint, onPublished, onLeave }) {
  const [explained, setExplained] = useState(null);
  const [publishing, setPublishing] = useState(false);
  const main = useRef(null);
  const app = useMemo(() => ({
    host, tab, go: onTab,
    explain: setExplained,
    openPublish: () => setPublishing(true),
    openPrinter: onPrint,
    openSeed: () => { onTab('setup'); setTimeout(() => window.dispatchEvent(new CustomEvent('rehearsal:seed-open')), 60); },
  }), [host, tab, onTab, onPrint]);

  useEffect(() => {
    window.addEventListener('rehearsal:seed', app.openSeed);
    return () => window.removeEventListener('rehearsal:seed', app.openSeed);
  }, [app]);

  // A change of tab moves focus to the new heading; the first view is left alone.
  const shown = useRef(tab);
  const changed = useRef(false);
  if (shown.current !== tab) changed.current = true;
  useEffect(() => {
    if (shown.current === tab) return undefined;
    shown.current = tab;
    // After the menu has handed focus back.
    const timer = setTimeout(() => {
      const target = main.current?.querySelector('h1') ?? main.current;
      if (!target) return;
      if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    }, 30);
    return () => clearTimeout(timer);
  }, [tab]);

  const View = VIEWS[tab] ?? Home;
  return (
    <AppContext.Provider value={app}>
      <div className="app" data-host={host} data-tab={tab}>
        <Sidebar r={r} onLeave={onLeave} />
        <main className="app-main" id="app-main" ref={main} tabIndex={-1}>
          <div className="app-column">
            <Strip r={r} app={app} />
            <motion.div key={tab} className="app-view" initial={changed.current ? { opacity: 0.3, y: 8 } : false} animate={{ opacity: 1, y: 0 }} transition={SPRING_UI}>
              {NEEDS_REPLAY.includes(tab) && r.policy && !r.policy.canReplay ? <Blocked r={r} app={app} /> : <View r={r} />}
            </motion.div>
          </div>
        </main>
      </div>
      <ExplainDrawer r={r} requestId={explained} onClose={() => setExplained(null)} />
      <PublishDrawer r={r} open={publishing} onClose={() => setPublishing(false)} onPublished={(data) => { setPublishing(false); onPublished(data); }} />
    </AppContext.Provider>
  );
}
