import { Button, Icon, Logo } from '../ds/index.js';
import { INSTALL_URL, REPO_URL } from '../links.js';
import { Appear } from './bits.jsx';

export default function Closing({ onOpenApp }) {
  return (
    <div className="site-end">
      <section className="site-closing" aria-labelledby="site-closing-title">
        <svg viewBox="0 0 1440 240" preserveAspectRatio="none" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((i) => <path key={i} d={`M-20 ${70 + i * 18}C360 ${220 + i * 18} 1000 ${230 + i * 18} 1460 ${20 + i * 18}`} />)}
        </svg>
        <Appear className="site-wrap">
          <h2 id="site-closing-title">Try the rule before it is the rule.</h2>
          <div className="site-hero-actions">
            <Button variant="light" size="lg" onClick={() => onOpenApp()}>Open the app <Icon name="arrow" /></Button>
            <Button variant="glass" size="lg" href={INSTALL_URL} target="_blank" rel="noreferrer">Install in Jira</Button>
          </div>
        </Appear>
      </section>
      <footer className="site-footer">
        <div className="site-wrap">
          <Logo onDark />
          <p>Sample data on this site. It is not connected to Jira.</p>
          <a href={REPO_URL} target="_blank" rel="noreferrer">Source code</a>
        </div>
      </footer>
    </div>
  );
}
