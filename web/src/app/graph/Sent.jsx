import { useEffect, useState } from 'react';
import { Button, Chip, Notice } from '../../ds/index.js';
import { plural } from '../../workspace/model.js';

const INDEX = { INDEXED: 'Searchable', NOT_INDEXED: 'Not yet', UNSUPPORTED_ENTITY: 'Not offered' };
const READ = { MATCHES: 'Same as sent', DIFFERS: 'Differs from what was sent', READ: 'Read', NOT_FOUND: 'Not found yet', UNREAD: 'Could not be read', NOT_CONNECTED: 'Not connected' };

/* What was seen on our own Jira test site. A record, not this page's data. */
function Recorded() {
  return (
    <section className="tg-record" aria-labelledby="tg-record-title">
      <h3 id="tg-record-title">Recorded on our own Jira test site, 23 December 2026</h3>
      <dl className="tg-figures">
        <div><dt>Objects accepted</dt><dd>3</dd></div>
        <div><dt>Waiting</dt><dd>0</dd></div>
        <div><dt>Read back</dt><dd>Same as sent</dd></div>
        <div><dt>Search</dt><dd>Not yet</dd></div>
      </dl>
      <p className="tg-muted">Search was looked at again more than two hours after the objects were accepted and still had not indexed them. The approval among the three was signed through a test hook.</p>
    </section>
  );
}

/* What the app wrote to Teamwork Graph, what was refused, and the newest objects read back from it. */
export default function Sent({ r }) {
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
    <section className="tg-sent" aria-labelledby="tg-sent-title" data-testid="graph-connector">
      <header>
        <h2 id="tg-sent-title">Decisions in Teamwork Graph</h2>
        {s && !s.demo && <Chip tone={s.connected ? 'emerald' : 'outline'} dot>{s.connected ? 'Connected' : 'Not connected'}</Chip>}
      </header>
      <p>Each published rule and each signed approval is written to Teamwork Graph. A rule carries its Confluence page address; an approval is linked to its Jira issue and to the rule it was signed under.</p>
      {!s && !problem && <p className="tg-muted" role="status">Reading the connection.</p>}
      {s?.demo && <><Notice tone="neutral" title="This works in Jira only.">This page has no Atlassian connection, so nothing is sent from here.</Notice><Recorded /></>}
      {s?.connected && s.canManage && (
        <ol className="tg-steps" data-testid="connector-steps">
          <li>Publish a rule. <b>Accepted</b> goes up by one.</li>
          <li>Press <b>Read again</b>. The table shows the object as the graph holds it, compared with what was sent.</li>
          <li>Search Rovo for the name in the table. New objects can take a while to appear.</li>
        </ol>
      )}
      {s && !s.demo && !s.connected && (
        <Notice tone="cobalt" data-testid="connector-how">An organisation administrator turns it on in Atlassian Administration → Apps → this site → Connected apps → Rehearsal → Connections. Until then objects wait here, and the gate works without them.</Notice>
      )}
      {s && !s.demo && (
        <>
          <dl className="tg-figures">
            <div><dt>Accepted</dt><dd>{s.accepted}</dd></div>
            <div><dt>Waiting</dt><dd>{s.pending + s.retrying}</dd></div>
            <div><dt>Set aside</dt><dd>{s.setAside}</dd></div>
          </dl>
          <p className="tg-muted" data-testid="connector-counts">{plural(s.policies, 'rule')} and {plural(s.decisions, 'approval')}. {s.attempts === 1 ? '1 try' : `${s.attempts} tries`}, {s.refusals} refused or failed, {s.retries} tried again.</p>
        </>
      )}
      {s?.problems?.length > 0 && (
        <ul className="tg-problems" data-testid="connector-problems">
          {s.problems.map((p) => <li key={p.id}><code>{p.id}</code>: {p.error}. {p.state === 'SET_ASIDE' ? `Set aside after ${p.tries} tries.` : `Next try ${new Date(p.nextAt).toLocaleString()}.`}</li>)}
        </ul>
      )}
      {s?.readBack?.length > 0 && (
        <div className="tg-scroll" tabIndex={0} role="group" aria-label="Objects read back">
          <table className="tg-table" data-testid="connector-readback">
            <thead><tr><th scope="col">Read back from the graph</th><th scope="col">Copy</th><th scope="col">Search</th><th scope="col">Linked issues</th></tr></thead>
            <tbody>
              {s.readBack.map((o) => <tr key={o.id}><th scope="row">{o.url ? <a href={o.url} target="_blank" rel="noreferrer">{o.name}</a> : o.name}</th><td>{READ[o.state] ?? o.state}</td><td>{INDEX[o.index] ?? 'Not reported'}</td><td>{(o.issues?.length ? o.issues.length : o.links) ?? 0}</td></tr>)}
            </tbody>
          </table>
        </div>
      )}
      {s && !s.demo && (
        <div className="tg-actions">
          <Button disabled={busy} onClick={() => send('getGraphConnector')}>Read again</Button>
          {s.canManage && s.connected && s.pending + s.retrying + s.setAside > 0 && <Button variant="primary" data-testid="write-waiting" disabled={busy} onClick={() => send('retryGraphObjects')}>{busy ? 'Writing' : 'Write waiting objects now'}</Button>}
        </div>
      )}
      {problem && <Notice tone="ink" role="alert">{problem}</Notice>}
    </section>
  );
}
