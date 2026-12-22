import Score from '../score/Score.jsx';
import './story.css';

export function Hero({ r, onTry, onPrint }) {
  const summary = r.result?.summary;
  return (
    <section className="wrap hero" aria-labelledby="hero-title">
      <div className="hero-head">
        <h1 id="hero-title" className="type-hero">Rehearse the rule before you publish it.</h1>
        {summary && (
          <p className="hero-result">
            <span className="hero-figure">{summary.flipped}</span>{' '}
            <span className="hero-caption">of {summary.total} <span>answers change</span></span>
          </p>
        )}
        <div className="hero-intro">
          <p>Run a draft spending rule on last quarter&apos;s requests and see which answers change.</p>
          <div className="hero-actions">
            <button type="button" className="button button-primary" onClick={onTry}>Try the rule</button>
            <button type="button" className="button button-secondary" onClick={onPrint}>Print a receipt</button>
          </div>
        </div>
      </div>
      {r.result && <Score result={r.result} requests={r.requests} />}
    </section>
  );
}

export default Hero;
