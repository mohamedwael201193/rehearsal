import { useEffect, useRef, useState } from 'react';
import { Button, Segmented, Select } from '../ds/index.js';
import { plural } from './model.js';
import '../app/setup/setup.css';

/* Live Jira or sample, the search, one project, and the twelve sample issues. seedTick asks for the sample-issue panel. */
export default function JiraTools({ r, seedTick = 0, empty = false }) {
  const [jql, setJql] = useState(r.run?.jql ?? '');
  const [projects, setProjects] = useState(null); // null: panel closed
  const [projectKey, setProjectKey] = useState('');
  const [running, setRunning] = useState(false);
  const [seeded, setSeeded] = useState(null);
  const [problem, setProblem] = useState('');
  const panel = useRef(null);
  const busy = running || r.status === 'loading' || r.status === 'working';
  const jira = r.run?.mode === 'jira';
  // A label such as "Live Jira: 6 purchase requests" already names its source.
  const label = r.sourceLabel || 'nothing loaded yet';
  const source = label.includes(':') ? label : `Source: ${label}`;

  // The search that ran is the starting point for the next one.
  useEffect(() => { if (r.run?.jql) setJql(r.run.jql); }, [r.run?.jql]);

  const openSeed = async () => {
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

  useEffect(() => { if (seedTick) openSeed(); }, [seedTick]);
  useEffect(() => { if (projects !== null) panel.current?.scrollIntoView({ block: 'nearest' }); }, [projects]);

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
    <div className="su-jira">
      <div className="su-row" data-testid="source-switch">
        <Segmented ariaLabel="Requests come from" value={jira ? 'jira' : 'sample'}
          onChange={(v) => { if (busy) return; if (v === 'jira') r.loadFromJira(); else r.useSample(); }}
          options={[{ value: 'jira', label: 'Jira live' }, { value: 'sample', label: '48 Q4 sample' }]} />
        {r.projects?.length > 0 && (
          <Select ariaLabel="Project" prefix="Project" value={r.projectFilter} onChange={r.chooseProject}
            options={[{ value: '', label: 'All projects' }, ...r.projects.map((key) => ({ value: key, label: key }))]} />
        )}
      </div>
      <p className="su-muted" aria-live="polite">
        {r.status === 'loading' ? 'Loading requests.' : `${source} · ${plural(r.requests.length, 'request')} shown.`}
        {r.run?.truncated && ' Only the first matching issues were read.'}
        {r.run?.skipped > 0 && ` ${r.run.skipped} issues could not be read as purchase requests.`}
      </p>

      {r.loadFromJql && !empty && (
        <form className="su-form" onSubmit={(e) => { e.preventDefault(); if (jql.trim()) r.loadFromJql(jql); }}>
          <label className="su-field">
            Jira search (JQL)
            <input className="su-jql" value={jql} onChange={(e) => setJql(e.target.value)} placeholder="project = ABC ORDER BY created DESC" spellCheck="false" />
          </label>
          <Button type="submit" disabled={busy || !jql.trim()}>Run search</Button>
        </form>
      )}

      <div className="su-part" ref={panel}>
        <h3>Sample issues for a test project</h3>
        {projects === null && (
          <>
            <p className="su-muted">Create twelve labelled purchase requests to try the app on live Jira.</p>
            <div className="su-actions"><Button disabled={busy} onClick={openSeed}>Create sample requests in Jira</Button></div>
          </>
        )}
        {projects === 'loading' && <p role="status">Loading projects.</p>}
        {Array.isArray(projects) && (!projects.length ? (
          <>
            <p role="status">There is no project where you can create issues.</p>
            <div className="su-actions"><Button onClick={() => setProjects(null)}>Close</Button></div>
          </>
        ) : (
          <>
            <div className="su-field">
              <span>Project</span>
              <Select ariaLabel="Project" value={projectKey} disabled={running} onChange={setProjectKey}
                options={projects.map((p) => ({ value: p.key, label: `${p.name} (${p.key})` }))} />
            </div>
            <p>Twelve labelled sample issues will be created in {projectKey}.</p>
            <div className="su-actions">
              <Button variant="primary" disabled={running} onClick={create}>{running ? 'Creating issues' : 'Create twelve issues'}</Button>
              <Button variant="ghost" disabled={running} onClick={() => setProjects(null)}>Cancel</Button>
            </div>
          </>
        ))}
        {seeded && <p role="status">{seeded.message} <span className="su-mono">{seeded.keys.join(' ')}</span></p>}
        {problem && <p className="su-problem" role="alert">{problem}</p>}
      </div>
    </div>
  );
}
