import { Press, Rise } from '../motion/index.js';
import proof from '../proof.json';
import ReplayMachine from './ReplayMachine.jsx';
import './hero.css';

export default function Hero({ r, onLaunch, onPrint }) {
  return (
    <section className="wrap hero" aria-labelledby="hero-title">
      <div className="hero-copy">
        <Rise as="h1" id="hero-title" className="type-hero hero-title" lines={['Rehearse the rule', 'before you', 'publish it.']} />
        <p className="hero-lead">Run a draft spending rule on past requests and see which answers change, before anyone has to live with it. This demo uses 48 invented requests; in Jira it uses your own issues.</p>
        <div className="hero-actions">
          <Press className="button button-primary" onClick={onLaunch}>Launch interactive dashboard</Press>
          <Press className="button button-secondary" onClick={onPrint}>Print live receipt</Press>
        </div>
        <p className="hero-source">
          Sample data · {r.requests.length} Q4 requests · {proof.tests.passed}/{proof.tests.total} tests passing
        </p>
      </div>
      <ReplayMachine r={r} />
    </section>
  );
}
