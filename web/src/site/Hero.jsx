import { Button, Icon } from '../ds/index.js';
import { INSTALL_URL } from '../links.js';
import ScoreSky from './ScoreSky.jsx';
import Preview from './Preview.jsx';
import { Appear } from './bits.jsx';

export default function Hero({ r, onOpenApp }) {
  const ready = r.policy.canReplay;
  return (
    <section className="site-hero" id="top" aria-labelledby="site-title">
      <div className="site-hero-sky">
        <ScoreSky traces={ready ? r.result.traces : []} requests={r.requests} />
        <div className="site-hero-words">
          <p className="site-eyebrow">Runs on Atlassian. No outside hosts.</p>
          <h1 id="site-title">
            <span>Rehearse the spending rule </span>
            <span>before anyone lives with it.</span>
          </h1>
          <p className="site-lead">Paste a draft rule. Rehearsal replays your past Jira purchase requests and shows which answers would change, and why.</p>
          <div className="site-hero-actions">
            <Button variant="light" size="lg" onClick={() => onOpenApp()}>Open the app <Icon name="arrow" /></Button>
            <Button variant="glass" size="lg" href={INSTALL_URL} target="_blank" rel="noreferrer">Install in Jira</Button>
          </div>
        </div>
      </div>
      <div className="site-hero-window">
        <Preview r={r} onOpenApp={onOpenApp} />
      </div>
      <Appear as="p" className="site-hero-note">Each of the {r.result.traces.length} notes above is one sample request. Green notes would get a different answer.</Appear>
    </section>
  );
}
