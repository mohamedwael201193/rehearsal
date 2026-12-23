import { useEffect, useState, useSyncExternalStore } from 'react';
import { motion } from 'framer-motion';
import { useApp } from './context.js';
import { Button, Drawer, Icon, Logo, Segmented, Select } from '../ds/index.js';
import { SPRING_UI } from '../motion/tokens.js';
import { INSTALL_URL } from '../links.js';

export const TABS = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'rehearse', label: 'Rehearse', icon: 'rehearse' },
  { id: 'graph', label: 'Teamwork Graph', icon: 'graph' },
  { id: 'check', label: 'Rule Check', icon: 'check' },
  { id: 'proof', label: 'Receipts & Proof', icon: 'proof' },
  { id: 'setup', label: 'Jira & Setup', icon: 'setup' },
];

const NARROW = '(max-width: 959px)';
const watch = (notify) => {
  const query = window.matchMedia?.(NARROW);
  query?.addEventListener('change', notify);
  return () => query?.removeEventListener('change', notify);
};
const isNarrow = () => window.matchMedia?.(NARROW).matches ?? false;

function Source({ r, host }) {
  if (host !== 'forge') {
    return (
      <div className="app-source">
        <span className="app-source-pill"><i aria-hidden="true" />Sample data</span>
        <Select onDark ariaLabel="Sample policy pack" value={r.packId} onChange={r.selectPack}
          options={(r.packs ?? []).map((p) => ({ value: p.id, label: p.shortName ?? p.name ?? p.label, hint: p.department }))} />
      </div>
    );
  }
  const loading = r.status === 'loading';
  return (
    <div className="app-source">
      <Segmented onDark ariaLabel="Data source" disabled={loading} value={r.run?.mode === 'jira' ? 'jira' : 'sample'}
        options={[{ value: 'jira', label: 'Live Jira' }, { value: 'sample', label: 'Sample 48' }]}
        onChange={(next) => (next === 'jira' ? r.loadFromJira() : r.useSample())} />
      {r.projects?.length > 0 && (
        <Select onDark ariaLabel="Project" value={r.projectFilter} onChange={r.chooseProject}
          options={[{ value: '', label: 'All projects' }, ...r.projects.map((key) => ({ value: key, label: key }))]} />
      )}
    </div>
  );
}

function Nav({ r, onPick }) {
  const app = useApp();
  const can = r.policy?.canReplay;
  const badges = {
    rehearse: can && r.result?.summary.flipped ? [r.result.summary.flipped, 'changed'] : null,
    graph: can && r.result?.summary.undecided ? [r.result.summary.undecided, 'undecided'] : null,
  };
  return (
    <nav className="app-nav" aria-label="App">
      {TABS.map((t) => {
        const on = app.tab === t.id;
        const badge = badges[t.id];
        return (
          <button key={t.id} type="button" data-tab={t.id} aria-current={on ? 'page' : undefined} onClick={() => { app.go(t.id); onPick?.(); }}>
            {on && <motion.span layoutId="app-nav-pill" className="app-nav-pill" style={{ borderRadius: 12 }} transition={SPRING_UI} aria-hidden="true" />}
            <Icon name={t.icon} />
            <span className="app-nav-label">{t.label}</span>
            {badge && <span className="app-badge" title={`${badge[0]} ${badge[1]}`}>{badge[0]}<span className="visually-hidden"> {badge[1]}</span></span>}
          </button>
        );
      })}
    </nav>
  );
}

function Foot({ r, host, onLeave }) {
  const forge = host === 'forge';
  const loading = r.status === 'loading';
  const failed = r.status === 'error';
  const count = r.requests?.length ?? 0;
  const line = loading ? 'Loading requests'
    : failed ? 'Could not load requests'
      : forge ? `${r.run?.mode === 'jira' ? 'Live Jira' : 'Sample data'}, ${count} ${count === 1 ? 'request' : 'requests'}`
        : 'Sample data in this browser';
  return (
    <div className="app-foot">
      <p className="app-conn" role="status" data-state={loading ? 'loading' : failed ? 'error' : 'ready'}><i aria-hidden="true" />{line}</p>
      {!forge && (
        <>
          <Button variant="light" href={INSTALL_URL} target="_blank" rel="noreferrer">Install in Jira<Icon name="external" size={18} /></Button>
          {onLeave && <Button variant="ghost" className="app-back" onClick={onLeave}><Icon name="back" size={18} />Back to site</Button>}
        </>
      )}
      {forge && <p className="app-trust">Runs on Atlassian. 0 external hosts.</p>}
    </div>
  );
}

/* Five faint staff lines: the score, at the foot of the rail. */
const Staff = () => <span className="app-staff" aria-hidden="true" />;

export default function Sidebar({ r, onLeave }) {
  const app = useApp();
  const narrow = useSyncExternalStore(watch, isNarrow, () => false);
  const [open, setOpen] = useState(false);
  useEffect(() => { if (!narrow) setOpen(false); }, [narrow]);

  const inside = (onPick) => (
    <>
      <Source r={r} host={app.host} />
      <Nav r={r} onPick={onPick} />
      <Staff />
      <Foot r={r} host={app.host} onLeave={onLeave} />
    </>
  );

  if (narrow) {
    return (
      <>
        <header className="app-bar" data-dark>
          <button type="button" className="app-menu" aria-label="Open menu" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}><Icon name="menu" size={24} /></button>
          <Logo onDark />
          <span className="app-bar-tab">{TABS.find((t) => t.id === app.tab)?.label}</span>
        </header>
        <Drawer bare side="left" width={300} title="Menu" className="app-sheet" open={open} onClose={() => setOpen(false)}>
          <div className="app-rail-in" data-dark>
            <div className="app-rail-top">
              <Logo onDark />
              <button type="button" className="app-menu" aria-label="Close menu" onClick={() => setOpen(false)}><Icon name="close" size={22} /></button>
            </div>
            {inside(() => setOpen(false))}
          </div>
        </Drawer>
      </>
    );
  }

  return (
    <aside className="app-rail" data-dark>
      <div className="app-rail-in">
        <div className="app-rail-top"><Logo onDark /></div>
        {inside()}
      </div>
    </aside>
  );
}
