import { useEffect, useState } from 'react';
import { plural } from '../workspace/model.js';

const READ = { MATCHES: 'Same as sent', DIFFERS: 'Differs from what was sent', READ: 'Read', NOT_FOUND: 'Not found yet', UNREAD: 'Could not be read', NOT_CONNECTED: 'Not connected' };

/* What the app wrote to Teamwork Graph, what was refused, and the newest objects read back from it. */
export default function GraphConnector({ r }) {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const send = async (name) => {
    setBusy(true);
    setProblem('');
    const response = await r.bridge[name]({});
    setBusy(false);
    if (response.ok) setState(response.data);
    else setProblem(response.error.message);
  };
  useEffect(() => { send('getGraphConnector'); }, []);
  const s = state;
  return (
    <section className="fs-card" aria-labelledby="fs-connector-title" data-testid="graph-connector">
      <header className="fs-card-head">
        <h2 id="fs-connector-title">Decisions in Teamwork Graph</h2>
        {s && !s.demo && <span className="fs-chip">{s.connected ? 'Connected' : 'Not connected'}</span>}
      </header>
      <p className="fs-note">Each published rule and each signed approval is written to Teamwork Graph. A rule carries its Confluence page address; an approval is linked to its Jira issue and to the rule it was signed under.</p>
      {s?.demo && <p className="fs-note">This works in Jira only.</p>}
      {s && !s.demo && !s.connected && (
        <p className="fs-note" data-testid="connector-how">An organisation administrator turns it on in Atlassian Administration → Apps → this site → Connected apps → Rehearsal → Connections. Until then objects wait here, and the gate works without them.</p>
      )}
      {s && !s.demo && (
        <dl className="fs-kpis fs-graph-counts">
          <div><dt>Accepted</dt><dd>{s.accepted}</dd></div>
          <div><dt>Waiting</dt><dd>{s.pending + s.retrying}</dd></div>
          <div><dt>Set aside</dt><dd>{s.setAside}</dd></div>
        </dl>
      )}
      {s && !s.demo && <p className="fs-note">{plural(s.policies, 'rule')} and {plural(s.decisions, 'approval')}. {s.attempts === 1 ? '1 try' : `${s.attempts} tries`}, {s.refusals} refused or failed, {s.retries} tried again.</p>}
      {s?.problems?.length > 0 && (
        <ul className="fs-note" data-testid="connector-problems">
          {s.problems.map((p) => <li key={p.id}><code>{p.id}</code>: {p.error}. {p.state === 'SET_ASIDE' ? `Set aside after ${p.tries} tries.` : `Next try ${new Date(p.nextAt).toLocaleString()}.`}</li>)}
        </ul>
      )}
      {s?.readBack?.length > 0 && (
        <table className="fs-table fs-gate-log" data-testid="connector-readback">
          <thead><tr><th scope="col">Read back from the graph</th><th scope="col">Copy</th><th scope="col">Linked issues</th></tr></thead>
          <tbody>
            {s.readBack.map((o) => <tr key={o.id}><th scope="row">{o.url ? <a href={o.url} target="_blank" rel="noreferrer">{o.name}</a> : o.name}</th><td>{READ[o.state] ?? o.state}</td><td>{(o.issues?.length ? o.issues.length : o.links) ?? 0}</td></tr>)}
          </tbody>
        </table>
      )}
      {s && !s.demo && (
        <div className="fs-graph-actions">
          <button type="button" className="fs-btn" disabled={busy} onClick={() => send('getGraphConnector')}>Read again</button>
          {s.canManage && s.setAside > 0 && <button type="button" className="fs-btn" disabled={busy} onClick={() => send('retryGraphObjects')}>Try set-aside objects again</button>}
        </div>
      )}
      {problem && <p className="fs-note" role="alert">{problem}</p>}
    </section>
  );
}
