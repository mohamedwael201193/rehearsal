import { Component, Suspense, lazy, useEffect, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { useRehearsal } from './useRehearsal.js';
import { AmbientProvider } from './motion/index.js';
import { appHref, useRoute } from './route.js';
import AppShell from './app/AppShell.jsx';
import ForgeShell from './shell/ForgeShell.jsx';
import IssueRuleCheck from './workspace/IssueRuleCheck.jsx';
import PrinterDialog from './printer/PrinterDialog.jsx';

/*
  Two surfaces, one state. '/' is the site and never contains the app; '/#/app' and '/app' are the app.
  Jira and Confluence show the same app through ForgeShell and never load the site.
*/
const Site = lazy(() => import('./site/Site.jsx'));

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

const TITLES = {
  site: 'Rehearsal: rehearse a spending rule before you publish it',
  home: 'Home', rehearse: 'Rehearse', graph: 'Teamwork Graph', check: 'Rule Check', proof: 'Receipts & Proof', setup: 'Jira & Setup',
};

function Page({ bridge }) {
  const r = useRehearsal(bridge);
  const route = useRoute();
  const [printer, setPrinter] = useState({ open: false, publication: null });
  const print = () => setPrinter({ open: true, publication: null });
  const published = (publication) => setPrinter({ open: true, publication });
  const dialog = (
    <PrinterDialog r={r} open={printer.open} publication={printer.publication} onClose={() => setPrinter({ open: false, publication: null })} />
  );
  useEffect(() => {
    if (r.mode === 'forge') return;
    document.title = route.page === 'site' ? TITLES.site : `${TITLES[route.tab]} · Rehearsal`;
  }, [r.mode, route.page, route.tab]);

  // Until the Forge context says which module is hosting the app, show a neutral placeholder,
  // so the issue panel never flashes the full app first.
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
      <>
        <ForgeShell r={r} onPrint={print} onPublished={published} />
        {dialog}
      </>
    );
  }

  if (route.page === 'app') {
    return (
      <>
        <AppShell
          r={r} host="web" tab={route.tab} onTab={(tab) => route.go(appHref(tab))}
          onPrint={print} onPublished={published} onLeave={() => route.go('/')}
        />
        {dialog}
      </>
    );
  }

  return (
    <Suspense fallback={<div className="site-wait" />}>
      <Site r={r} onOpenApp={(tab) => route.go(appHref(tab))} />
    </Suspense>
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
