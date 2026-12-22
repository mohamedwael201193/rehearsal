import { useEffect, useState } from 'react';
import Select from '../ui/Select.jsx';

export default function JiraTools({ r }) {
  const [jql, setJql] = useState('');
  const [filtering, setFiltering] = useState(false);
  const [projects, setProjects] = useState(null); // null: panel closed
  const [projectKey, setProjectKey] = useState('');
  const [running, setRunning] = useState(false);
  const [seeded, setSeeded] = useState(null);
  const [problem, setProblem] = useState('');
  const busy = running || r.status === 'loading' || r.status === 'working';
  const jira = r.run?.mode === 'jira';
  // A label such as "Live Jira: 6 purchase requests" already names its source.
  const label = r.sourceLabel || 'nothing loaded yet';
  const source = label.includes(':') ? label : `Source: ${label}`;

  useEffect(() => {
    const open = () => { openSeed(); };
    window.addEventListener('rehearsal:seed-open', open);
    return () => window.removeEventListener('rehearsal:seed-open', open);
  });

  const openSeed = async () => {
    setFiltering(false);
    setProblem('');
    setSeeded(null);
    setProjects('loading');
    const response = await r.listProjects();
    if (!response.ok) {
      setProjects(null);
      setProblem(response.error.message);
      return;
    }
    setProjects(response.data.projects);
    setProjectKey(response.data.projects[0]?.key ?? '');
  };

  const create = async () => {
    setRunning(true);
    setProblem('');
    const response = await r.seed(projectKey);
    setRunning(false);
    if (!response.ok) setProblem(response.error.message);
    else {
      setSeeded(response.data);
      setProjects(null);
    }
  };

  return (
    <div className="ws-jira">
      <div className="ws-tabs" role="group" aria-label="Requests come from">
        <button type="button" aria-pressed={jira} disabled={busy} onClick={() => r.loadFromJira()}>Jira</button>
        <button type="button" aria-pressed={!jira} disabled={busy} onClick={() => r.useSample()}>Sample data</button>
      </div>
      <p className="ws-small" aria-live="polite">
        {r.status === 'loading' ? 'Loading requests.' : source}
        {r.run?.truncated && ' Only the first matching issues were read.'}
        {r.run?.skipped > 0 && ` ${r.run.skipped} issues could not be read as purchase requests.`}
      </p>
      <div className="ws-jira-actions">
        {r.loadFromJql && <button type="button" className="ws-link" aria-expanded={filtering} onClick={() => setFiltering(!filtering)}>Change filter</button>}
        <button type="button" className="ws-link" disabled={busy || projects !== null} onClick={openSeed}>Create sample requests in Jira</button>
      </div>

      {r.loadFromJql && filtering && (
        <form className="ws-inline-form" onSubmit={(e) => { e.preventDefault(); r.loadFromJql(jql); }}>
          <label className="ws-field">
            JQL
            <input value={jql} onChange={(e) => setJql(e.target.value)} placeholder="project = ABC ORDER BY created DESC" />
          </label>
          <button type="submit" className="ws-button" disabled={busy || !jql.trim()}>Load</button>
        </form>
      )}

      {projects === 'loading' && <p className="ws-small">Loading projects.</p>}
      {Array.isArray(projects) && (!projects.length ? (
        <p className="ws-small">There is no project where you can create issues.</p>
      ) : (
        <div className="ws-confirm">
          <label className="ws-field">
            Project
            <Select ariaLabel="Project" value={projectKey} disabled={running} onChange={setProjectKey}
              options={projects.map((p) => ({ value: p.key, label: `${p.name} (${p.key})` }))} />
          </label>
          <p>Twelve labelled sample issues will be created in {projectKey}.</p>
          <button type="button" className="ws-button" disabled={running} onClick={create}>
            {running ? 'Creating issues' : 'Create twelve issues'}
          </button>
          <button type="button" className="ws-link" disabled={running} onClick={() => setProjects(null)}>Cancel</button>
        </div>
      ))}
      {seeded && (
        <p className="ws-small">
          {seeded.message} <span className="ws-key">{seeded.keys.join(' ')}</span>
        </p>
      )}
      {problem && <p className="ws-diag" role="alert">{problem}</p>}
    </div>
  );
}
