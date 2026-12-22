import { useState } from 'react';
import Select from '../ui/Select.jsx';
import { jiraEmpty, amountDiagnostic, unresolvedCount, publishAction } from './jiraNoticeModel.js';

export { jiraEmpty, amountDiagnostic, unresolvedCount, publishAction };

export function JiraEmpty({ r, onSeed }) {
  const [filtering, setFiltering] = useState(false);
  const [jql, setJql] = useState('');
  const [projects, setProjects] = useState(null);
  const [projectKey, setProjectKey] = useState('');
  const [running, setRunning] = useState(false);
  const [problem, setProblem] = useState('');
  const ran = r.run?.jql;
  const busy = running || r.status === 'working';

  const openSeed = async () => {
    if (onSeed) return onSeed();
    setProblem('');
    setProjects('loading');
    const response = await r.listProjects();
    if (!response.ok) { setProjects(null); setProblem(response.error.message); return; }
    setProjects(response.data.projects);
    setProjectKey(response.data.projects[0]?.key ?? '');
  };
  const create = async () => {
    setRunning(true);
    setProblem('');
    const response = await r.seed(projectKey);
    setRunning(false);
    if (!response.ok) setProblem(response.error.message);
    else setProjects(null);
  };

  return (
    <div className="jx-empty" role="status">
      <p className="jx-kicker"><span className="jx-dot" aria-hidden="true" /> Jira live · 0 matching requests</p>
      <h3 className="jx-title">No spending requests matched in Jira</h3>
      <p className="jx-text">
        The Jira search ran and found <b>0</b> matching purchase requests, so there is nothing to replay yet.
        Rehearsal stays on Jira until you choose otherwise.
      </p>
      {ran && <p className="jx-jql"><span>JQL that ran</span><code>{ran}</code></p>}
      {r.run?.skipped > 0 && (
        <p className="jx-text">{r.run.skipped} {r.run.skipped === 1 ? 'issue was' : 'issues were'} read but could not be used as purchase requests.</p>
      )}
      <div className="jx-actions">
        <button type="button" className="jx-btn is-primary" disabled={busy || projects !== null} onClick={openSeed}>Create sample purchase requests in Jira</button>
        <button type="button" className="jx-btn" aria-expanded={filtering} onClick={() => setFiltering(!filtering)}>Edit JQL filter</button>
        <button type="button" className="jx-btn" disabled={busy} onClick={() => r.useSample()}>Switch back to 48 Q4 sample requests</button>
      </div>
      {filtering && (
        <form className="jx-form" onSubmit={(e) => { e.preventDefault(); if (jql.trim()) r.loadFromJql(jql); }}>
          <label>
            JQL
            <input value={jql} onChange={(e) => setJql(e.target.value)} placeholder={ran || 'labels = "purchase-request" ORDER BY created DESC'} />
          </label>
          <button type="submit" className="jx-btn" disabled={busy || !jql.trim()}>Run filter</button>
        </form>
      )}
      {projects === 'loading' && <p className="jx-text">Loading projects.</p>}
      {Array.isArray(projects) && (!projects.length ? (
        <p className="jx-text">There is no project where you can create issues.</p>
      ) : (
        <div className="jx-form">
          <label>
            Project
            <Select ariaLabel="Project" value={projectKey} disabled={running} onChange={setProjectKey}
              options={projects.map((p) => ({ value: p.key, label: `${p.name} (${p.key})` }))} />
          </label>
          <p className="jx-text">Twelve labelled sample purchase requests will be created in {projectKey}.</p>
          <button type="button" className="jx-btn is-primary" disabled={running} onClick={create}>{running ? 'Creating issues' : 'Create twelve issues'}</button>
          <button type="button" className="jx-link" disabled={running} onClick={() => setProjects(null)}>Cancel</button>
        </div>
      ))}
      {problem && <p className="jx-problem" role="alert">{problem}</p>}
    </div>
  );
}

export function AmountNotice({ r, onSeed }) {
  const text = amountDiagnostic(r);
  if (!text) return null;
  return (
    <div className="jx-notice" role="status">
      <p>{text}</p>
      <div className="jx-actions">
        {onSeed && <button type="button" className="jx-btn is-primary" onClick={onSeed}>Seed sample purchase requests</button>}
        <button type="button" className="jx-btn" onClick={() => r.useSample()}>Switch to 48 Q4 sample requests</button>
      </div>
    </div>
  );
}
