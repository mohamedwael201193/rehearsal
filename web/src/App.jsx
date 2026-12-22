import { Component, useState } from 'react';
import { useRehearsal } from './useRehearsal.js';
import Workspace from './workspace/Workspace.jsx';
import ReceiptPrinter from './printer/ReceiptPrinter.jsx';
import PrinterDialog from './printer/PrinterDialog.jsx';
import Hero from './story/Hero.jsx';
import ScrollRehearsal from './story/ScrollRehearsal.jsx';
import HowItWorks, { Footer } from './story/HowItWorks.jsx';

export class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="crash" role="alert">
        <h1 className="type-result">Something went wrong on this page.</h1>
        <p>Reload to start again. Nothing was published.</p>
        <button type="button" className="button button-primary" onClick={() => window.location.reload()}>Reload</button>
      </div>
    );
  }
}

const toWorkspace = () => document.getElementById('try')?.scrollIntoView();

function Wordmark() {
  return (
    <a className="wordmark" href="#top">
      <svg width="24" height="22" viewBox="0 0 24 22" aria-hidden="true">
        {[1.5, 6.5, 11.5, 16.5, 21.5].map((y) => <line key={y} x1="0" x2="24" y1={y} y2={y} />)}
        <path d="M15 16.5V6.5" stroke="#059669" strokeWidth="1.5" />
        <circle cx="15" cy="16.5" r="2" fill="#fff" stroke="#059669" />
        <circle cx="15" cy="6.5" r="4" fill="#059669" />
      </svg>
      Rehearsal
    </a>
  );
}

export function App({ bridge }) {
  const r = useRehearsal(bridge);
  const [printer, setPrinter] = useState({ open: false, publication: null });
  const print = () => setPrinter({ open: true, publication: null });
  const published = (publication) => setPrinter({ open: true, publication });
  const dialog = (
    <PrinterDialog r={r} open={printer.open} publication={printer.publication} onClose={() => setPrinter({ open: false, publication: null })} />
  );
  const workspace = <Workspace r={r} onPublish={published} onPrint={print} />;

  if (r.mode === 'forge') {
    return (
      <main id="top">
        <h1 className="visually-hidden">Rehearsal</h1>
        <div className="wrap section">{workspace}</div>
        <ReceiptPrinter r={r} />
        {dialog}
      </main>
    );
  }

  return (
    <>
      <header className="wrap site-header" id="top">
        <Wordmark />
        <nav className="site-nav" aria-label="Page">
          <a className="site-link" href="#how">How it works</a>
          <a className="site-link" href="#receipt">Receipt</a>
          <a className="button button-secondary" href="#try">Try the rule</a>
        </nav>
      </header>
      <main>
        <Hero r={r} onTry={toWorkspace} onPrint={print} />
        <ScrollRehearsal r={r} />
        <section className="wrap section" id="try" aria-labelledby="try-title">
          <h2 className="type-section" id="try-title">Try the rule</h2>
          {workspace}
        </section>
        <ReceiptPrinter r={r} />
        <div id="how"><HowItWorks /></div>
      </main>
      <Footer />
      {dialog}
    </>
  );
}

export default App;
