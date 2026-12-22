import { Component, useImperativeHandle, useRef, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { useRehearsal } from './useRehearsal.js';
import { AmbientProvider } from './motion/index.js';
import { usePlayback } from './play/usePlayback.js';
import Header from './shell/Header.jsx';
import Footer from './shell/Footer.jsx';
import ForgeShell from './shell/ForgeShell.jsx';
import Hero from './hero/Hero.jsx';
import CounterStage from './stage/CounterStage.jsx';
import Features from './features/Features.jsx';
import Story from './story/Story.jsx';
import ProofWall from './proof/ProofWall.jsx';
import Workspace from './workspace/Workspace.jsx';
import IssueRuleCheck from './workspace/IssueRuleCheck.jsx';
import ReceiptPrinter from './printer/ReceiptPrinter.jsx';
import PrinterDialog from './printer/PrinterDialog.jsx';

/*
  Section props. Each component is a default export and renders its own <section>(s).
  The ids are set here, so the components must not repeat them.

  Component               Props                                         Wrapper here
  hero/Hero               r, onLaunch(), onPrint()                      none
  stage/CounterStage      r                                             none
  features/Features       r, openInDashboard({ policyId, requestId })   none
  workspace/Workspace     r, playback, onPublish(data), onPrint()       section#try > div#workspace
  story/Story             r                                             div#story
  printer/ReceiptPrinter  r                                             owns section#receipt
  proof/ProofWall         r                                             div#proof

  r: the object from useRehearsal. playback: the object from play/usePlayback.
  Build figures are imported where needed: import proof from '../proof.json'.
  usePlayback lives in Dashboard, so a playing pass renders the dashboard only, and
  Dashboard already puts playback.attach on #workspace.
*/

export class ErrorBoundary extends Component {
  state = { failed: false, detail: '' };

  static getDerivedStateFromError(error) {
    return { failed: true, detail: `${error?.name ?? 'Error'}: ${error?.message ?? String(error)}` };
  }

  componentDidCatch(error, info) {
    console.error('Rehearsal page crashed:', error, info?.componentStack ?? '');
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="crash" role="alert">
        <h1 className="type-result">Something went wrong on this page.</h1>
        <p>Reload to start again. Nothing was published.</p>
        <button type="button" className="button button-primary" onClick={() => window.location.reload()}>Reload</button>
        {this.state.detail && (
          <details className="crash-detail">
            <summary>Error details</summary>
            <code>{this.state.detail}</code>
          </details>
        )}
      </div>
    );
  }
}

const toWorkspace = () => document.getElementById('workspace')?.scrollIntoView();

function Dashboard({ r, controls, onPublish, onPrint, tools = true }) {
  const playback = usePlayback(r);
  useImperativeHandle(controls, () => ({ showEnd: () => playback.seek(playback.total) }));
  return (
    <div id="workspace" ref={playback.attach}>
      <Workspace r={r} playback={playback} onPublish={onPublish} onPrint={onPrint} tools={tools} />
    </div>
  );
}

function Page({ bridge }) {
  const r = useRehearsal(bridge);
  const [printer, setPrinter] = useState({ open: false, publication: null });
  const controls = useRef(null);
  const print = () => setPrinter({ open: true, publication: null });
  const published = (publication) => setPrinter({ open: true, publication });
  const openInDashboard = ({ policyId, requestId = null }) => {
    if (policyId) r.selectPolicy(policyId);
    r.select(requestId);
    controls.current?.showEnd();
    toWorkspace();
  };
  const dialog = (
    <PrinterDialog r={r} open={printer.open} publication={printer.publication} onClose={() => setPrinter({ open: false, publication: null })} />
  );
  const dashboard = <Dashboard r={r} controls={controls} onPublish={published} onPrint={print} tools={r.mode !== 'forge'} />;

  // Until the Forge context says which module is hosting the app, show a neutral placeholder,
  // so the issue panel never flashes the full workspace first.
  if (r.mode === 'forge' && !r.context && r.status !== 'error') {
    return (
      <main id="top" className="ctx-wait" role="status" aria-live="polite">
        <span className="ctx-wait-dot" aria-hidden="true" />
        <span>Checking context…</span>
      </main>
    );
  }

  if (r.mode === 'forge' && r.context?.extensionType === 'jira:issueContext') {
    return (
      <main id="top">
        <IssueRuleCheck bridge={bridge} issueKey={r.context?.issueKey ?? null} />
      </main>
    );
  }

  if (r.mode === 'forge') {
    return (
      <main id="top">
        <ForgeShell r={r} dashboard={dashboard} onPrint={print} />
        {dialog}
      </main>
    );
  }

  const readable = r.policy.canReplay;

  return (
    <>
      <Header onLaunch={toWorkspace} />
      <main>
        <section className="section on-mist lead" id="try" aria-labelledby="try-title">
          <div className="wrap">
            <h2 className="lead-title" id="try-title">Try the rule</h2>
            {dashboard}
          </div>
        </section>
        {/* The sections that show results wait until the draft can be replayed. */}
        {readable && (
          <>
            <Hero r={r} onLaunch={toWorkspace} onPrint={print} />
            <CounterStage r={r} />
          </>
        )}
        <Features r={r} openInDashboard={openInDashboard} />
        {readable && (
          <>
            <div id="story"><Story r={r} /></div>
            <ReceiptPrinter r={r} />
          </>
        )}
        <div id="proof"><ProofWall r={r} /></div>
      </main>
      <Footer />
      {dialog}
    </>
  );
}

export function App({ bridge }) {
  return (
    <MotionConfig reducedMotion="user">
      <AmbientProvider>
        <Page bridge={bridge} />
      </AmbientProvider>
    </MotionConfig>
  );
}

export default App;
