import { useEffect, useMemo, useRef, useState } from 'react';
import AudienceGap from '../workspace/AudienceGap.jsx';
import JiraTools from '../workspace/JiraTools.jsx';
import DigestDelivery from './DigestDelivery.jsx';
import Select from '../ui/Select.jsx';
import ReceiptPrinter from '../printer/ReceiptPrinter.jsx';
import { affectedCounts, hasDollars, money, plural } from '../workspace/model.js';
import { AmountNotice, JiraEmpty, jiraEmpty, publishAction } from '../workspace/JiraNotice.jsx';
import { missingAmountCount } from '../workspace/jiraNoticeModel.js';
import GraphConnector from './GraphConnector.jsx';
import WorkflowGate from './WorkflowGate.jsx';
import './forge-shell.css';
import '../workspace/jira-notice.css';

/*
  The app inside Jira and Confluence. A dark rail on the left switches between four views;
  the hosted landing page never uses this layout.
*/

export const TABS = [
  { id: 'workspace', label: 'Workspace', hint: 'Replay the draft against past requests' },
  { id: 'teams', label: 'Teams & Graph', hint: 'Who is affected and who has not been told' },
  { id: 'receipt', label: 'Receipt & Proof', hint: 'Print and publish the tamper-evident receipt' },
  { id: 'setup', label: 'Jira & Setup', hint: 'Choose the requests and check the connections' },
];

const MISSING_ABOUT = 'These Jira issues have no dollar amount or decision field yet. Rehearsal reads amounts like $1,250 from issue summaries, descriptions or custom fields.';

const ICONS = {
  workspace: 'M2.5 3.5h11v9h-11zM2.5 6.5h11M6 6.5v6',
  teams: 'M8 5.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM3 14.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM13 14.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM6.8 5 4 10.6M9.2 5l2.8 5.6M5 12.5h6',
  receipt: 'M4 1.5h8v13l-2-1.2-2 1.2-2-1.2-2 1.2zM6 5h4M6 7.5h4M6 10h2.5',
  setup: 'M2 4.5h12M2 8h12M2 11.5h12M5.5 3v3M10.5 6.5v3M4.5 10v3',
};

function Mark() {
  return (
    <svg className="fs-mark" width="26" height="24" viewBox="0 0 24 22" aria-hidden="true">
      {[1.5, 6.5, 11.5, 16.5, 21.5].map((y) => <line key={y} x1="0" x2="24" y1={y} y2={y} />)}
      <path d="M15 16.5V6.5" />
      <circle className="fs-mark-ring" cx="15" cy="16.5" r="2" />
      <circle className="fs-mark-dot" cx="15" cy="6.5" r="4" />
    </svg>
  );
}

export function sourceSummary(r) {
  const n = r.requests.length;
  if (r.status === 'loading' && !n) return 'Loading requests';
  if (r.run?.mode === 'jira') return 'Jira live · ' + plural(n, 'request');
  return 'Sample data · ' + n + ' Q4';
}

function LiveTeamsCard({ r }) {
  const live = r.liveTeams;
  const names = live?.teams ?? [];
  if (r.mode !== 'forge' || !names.length) return null;
  return (
    <section className="fs-card fs-live-teams" aria-labelledby="fs-live-teams-title" data-testid="live-teams">
      <header className="fs-card-head">
        <h2 id="fs-live-teams-title">Your Atlassian Teams on this site</h2>
        <span className="fs-chip fs-chip-live" data-testid="live-twg-badge">Live Teamwork Graph</span>
      </header>
      <p className="fs-note">
        {plural(names.length, 'team')} read live with <code>atlassianUserInTeams</code>.
      </p>
      <ul className="fs-live-team-list">
        {names.map((name) => <li key={name} className="fs-live-team">{name}</li>)}
      </ul>
    </section>
  );
}

function TeamsView({ r }) {
  const { result, requests } = r;
  const gap = result.audienceGap;
  const counts = affectedCounts(requests, result.traces);
  const flipped = new Set(result.traces.filter((t) => t.flipped).map((t) => t.requestId));

  const teams = useMemo(() => {
    const map = new Map();
    for (const q of requests) {
      const names = q.teams?.length ? q.teams : ['Team unknown'];
      for (const name of names) {
        const row = map.get(name) ?? { name, total: 0, changed: 0, amount: 0 };
        row.total += 1;
        if (flipped.has(q.id)) { row.changed += 1; row.amount += q.currency === 'USD' ? Number(q.amount) || 0 : 0; }
        map.set(name, row);
      }
    }
    return [...map.values()].sort((a, b) => b.changed - a.changed || b.total - a.total || a.name.localeCompare(b.name));
  }, [requests, result]);
  const most = Math.max(1, ...teams.map((t) => t.changed));

  const unknownPeople = useMemo(() => {
    const seen = new Map();
    for (const q of requests) {
      const id = q.requester?.accountId;
      if (!id || q.teams?.length || seen.has(id)) continue;
      seen.set(id, { accountId: id, displayName: q.requester?.displayName ?? 'Unknown requester', requests: 0 });
    }
    for (const q of requests) {
      const row = seen.get(q.requester?.accountId);
      if (row && !q.teams?.length) row.requests += 1;
    }
    return [...seen.values()];
  }, [requests]);
  const canAssign = r.mode === 'demo' || r.context?.canEditTeams !== false;
  const graph = r.run?.mode === 'jira' ? r.run.graph?.status : null;
  const choices = [...new Set([...(r.knownTeams ?? [])])].sort();

  return (
    <div className="fs-teams">
      <LiveTeamsCard r={r} />
      <section className="fs-card fs-teams-gap" aria-labelledby="fs-gap-title">
        <header className="fs-card-head">
          <h2 id="fs-gap-title">Audience gap</h2>
          <span className="fs-chip">{r.announcementTeam ? 'Announced to ' + r.announcementTeam : 'No announcement team'}</span>
        </header>
        <AudienceGap r={r} result={result} />
        <dl className="fs-kpis">
          <div><dt>Not told</dt><dd>{gap.missing.length}</dd></div>
          <div><dt>Team unknown</dt><dd>{gap.unknown.length}</dd></div>
          <div><dt>Covered</dt><dd>{gap.covered?.length ?? 0}</dd></div>
        </dl>
      </section>

      <section className="fs-card" aria-labelledby="fs-impact-title">
        <header className="fs-card-head">
          <h2 id="fs-impact-title">Impact by team</h2>
          <span className="fs-chip">{result.summary.flipped} of {result.summary.total} changed</span>
        </header>
        <table className="fs-table">
          <thead><tr><th scope="col">Team</th><th scope="col">Changed</th><th scope="col">Requests</th>{hasDollars(requests) && <th scope="col">Amount changed</th>}</tr></thead>
          <tbody>
            {teams.map((t) => (
              <tr key={t.name} className={t.name === 'Team unknown' ? 'is-unknown' : undefined}>
                <th scope="row"><span className="fs-team">{t.name}{t.name === r.announcementTeam && <> <span className="fs-tag">announced</span></>}</span></th>
                <td>
                  <span className="fs-bar" aria-hidden="true"><i style={{ width: ((t.changed / most) * 100) + '%' }} /></span>
                  <b>{t.changed}</b>
                </td>
                <td>{t.total}</td>
                {hasDollars(requests) && <td>{money(t.amount)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="fs-card fs-teams-unknown" aria-labelledby="fs-unknown-title">
        <header className="fs-card-head">
          <h2 id="fs-unknown-title">Requesters without a team</h2>
          <span className="fs-chip">{plural(unknownPeople.length, 'person', 'people')}</span>
        </header>
        <p className="fs-note">
          {graph === 'empty' && 'The live Teamwork Graph query succeeded: 0 teams configured on this site yet. '}
          {graph === 'unavailable' && 'The Teamwork Graph lookup failed, so teams are unknown. '}
          {graph === 'partial' && 'Teamwork Graph returned teams for only some people. '}
          {unknownPeople.length
            ? (graph === 'empty'
              ? 'Assign a team to each requester with the pickers below. Assignments are saved in Forge app storage.'
              : 'Set a team so their requests can be judged by the team rules.')
            : 'Every requester is placed in a team.'}
        </p>
        {unknownPeople.length > 0 && (
          <ul className="fs-people">
            {unknownPeople.map((p) => (
              <li key={p.accountId}>
                <span className="fs-avatar" aria-hidden="true">{p.displayName.slice(0, 1)}</span>
                <span className="fs-person">
                  <b>{p.displayName}</b>
                  <small>{plural(p.requests, 'request')}{counts[p.accountId] ? ' · ' + counts[p.accountId] + ' affected' : ''}</small>
                </span>
                {canAssign ? (
                  <Select variant="compact" ariaLabel={'Team for ' + p.displayName} value="" placeholder="Set team"
                    options={choices.map((t) => ({ value: t, label: t }))}
                    onChange={(v) => { if (v) r.assignTeam(p.accountId, [v]); }} />
                ) : <small>A Jira admin can set this team.</small>}
              </li>
            ))}
          </ul>
        )}
        <label className="fs-switch">
          <input type="checkbox" role="switch" checked={r.simulateEmpty} onChange={(e) => r.setSimulateEmpty(e.target.checked)} />
          <i aria-hidden="true" />
          Simulate empty Teamwork Graph
        </label>
      </section>
    </div>
  );
}

function SetupView({ r }) {
  const graph = r.run?.graph?.status;
  const graphWords = {
    ok: 'Teams resolved', complete: 'Teams resolved', partial: 'Some teams resolved', empty: 'No teams configured yet',
    unavailable: 'Lookup failed', not_used: 'Not used for sample data',
  }[graph] ?? (graph ? String(graph) : 'Waiting');
  return (
    <div className="fs-setup">
      <section className="fs-card fs-setup-source ws" aria-labelledby="fs-source-title">
        <header className="fs-card-head">
          <h2 id="fs-source-title">Where requests come from</h2>
          <span className="fs-chip">{sourceSummary(r)}</span>
        </header>
        <JiraTools r={r} />
        {jiraEmpty(r) && !r.error && r.status !== 'loading' && <JiraEmpty r={r} />}
        <AmountNotice r={r} onSeed={() => window.dispatchEvent(new CustomEvent('rehearsal:seed'))} />
      </section>
      <section className="fs-card" aria-labelledby="fs-rovo-title" data-testid="ask-rovo">
        <header className="fs-card-head">
          <h2 id="fs-rovo-title">Ask Rovo</h2>
          <span className="fs-chip">Actions only read</span>
        </header>
        <p className="fs-note">The Rehearsal agent in Rovo has four actions:</p>
        <ul className="fs-note">
          <li>Rehearse a policy draft</li>
          <li>Check an issue against the published rule</li>
          <li>Show what Teamwork Graph teams, goals and goal health contribute</li>
          <li>Check weekly drift</li>
        </ul>
        <p className="fs-note">Example prompt: <q>Rehearse: Requests over $5,000 need VP approval. Everything else goes to Finance.</q></p>
      </section>
      <DigestDelivery r={r} />
      <WorkflowGate r={r} />
      <GraphConnector r={r} />
      <div className="fs-health">
        <section className="fs-card fs-health-card">
          <p className="fs-health-label"><span className="fs-dot" aria-hidden="true" /> Teamwork Graph</p>
          <p className="fs-health-value">{graphWords}</p>
          <p className="fs-note">
            {graph === 'empty' && r.run?.mode === 'jira'
              ? 'The live Atlassian Teamwork Graph GraphQL query succeeded: 0 teams configured on this site yet. Assign teams with the requester pickers in Teams & Graph; they are saved in Forge app storage.'
              : plural(r.knownTeams?.length ?? 0, 'known team') + " · read with the app's own graph scopes."}
          </p>
        </section>
        <section className="fs-card fs-health-card">
          <p className="fs-health-label"><span className="fs-dot" aria-hidden="true" /> Forge runtime</p>
          <p className="fs-health-value">0 external hosts</p>
          <p className="fs-note">Runs on Atlassian. Requests, teams and receipts stay inside Atlassian.</p>
        </section>
        <section className="fs-card fs-health-card">
          <p className="fs-health-label"><span className="fs-dot" aria-hidden="true" /> Storage</p>
          <p className="fs-health-value">{r.context?.storageAvailable === false ? 'Kept for this session' : 'Forge app storage'}</p>
          <p className="fs-note">Team overrides and receipts are kept in Forge storage.</p>
        </section>
      </div>
    </div>
  );
}

export default function ForgeShell({ r, dashboard, onPrint }) {
  const [tab, setTab] = useState('workspace');
  const summary = r.result?.summary;
  const total = summary?.total ?? r.requests.length;
  const changed = summary?.flipped ?? 0;
  const missed = r.result?.audienceGap?.missing?.length ?? 0;
  const active = TABS.find((t) => t.id === tab);
  // A draft that cannot be replayed has no result numbers anywhere in the shell.
  const readable = r.policy?.canReplay !== false;
  const badges = {
    workspace: readable && total ? changed + '/' + total : null,
    teams: readable && missed ? missed + ' missed' : null,
  };

  const seedWanted = useRef(false);
  const [seedTick, setSeedTick] = useState(0);
  useEffect(() => {
    const want = () => { seedWanted.current = true; setTab('setup'); setSeedTick((n) => n + 1); };
    window.addEventListener('rehearsal:seed', want);
    return () => window.removeEventListener('rehearsal:seed', want);
  }, []);
  useEffect(() => {
    if (tab !== 'setup' || !seedWanted.current) return;
    seedWanted.current = false;
    // Jira & Setup is mounted now; let its own seed panel open.
    const timer = setTimeout(() => window.dispatchEvent(new CustomEvent('rehearsal:seed-open')), 0);
    return () => clearTimeout(timer);
  }, [tab, seedTick]);

  const action = publishAction(r);
  // The readiness card sits in a panel that may be closed; open it before looking inside.
  const withReadyPanel = (run) => {
    setTab('workspace');
    requestAnimationFrame(() => requestAnimationFrame(() => {
      document.querySelector('.fs-panel [data-kpi="ready"][aria-expanded="false"]')?.click();
      requestAnimationFrame(run);
    }));
  };
  const goReady = () => {
    withReadyPanel(() => {
      // Finish the replay first, so the readiness card lists the same undecided requests.
      const skip = [...document.querySelectorAll('.fs-panel .ws-ready button')].find((b) => /Skip to the end/.test(b.textContent));
      skip?.click();
      requestAnimationFrame(() => {
        const card = document.querySelector('.fs-panel .ws-ready');
        card?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        card?.querySelector('.ws-open button, .ws-open [role="combobox"]')?.focus({ preventScroll: true });
      });
    });
  };
  const topAction = () => {
    if (!readable) return setTab('workspace');
    return action.kind === 'publish' ? publish() : goReady();
  };

  const publish = () => {
    // The readiness card owns the Confluence space choice and the publish guards.
    withReadyPanel(() => {
      // Finish the replay first, so the readiness card lists the same undecided requests.
      const skip = [...document.querySelectorAll('.fs-panel .ws-ready button')].find((b) => /Skip to the end/.test(b.textContent));
      skip?.click();
      requestAnimationFrame(() => {
        const card = document.querySelector('.fs-panel .ws-ready');
        card?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        const button = card?.querySelector('.ws-button.is-primary');
        if (button && !button.disabled) button.click();
        else button?.focus({ preventScroll: true });
      });
    });
  };

  const missing = missingAmountCount(r);

  return (
    <div className="fs fs-shell" data-tab={tab}>
      <aside className="fs-rail">
        <div className="fs-brand">
          <Mark />
          <span className="fs-wordmark">Rehearsal</span>
          <span className="fs-pill">Runs on Atlassian</span>
        </div>
        <nav className="fs-nav" aria-label="Rehearsal views">
          {TABS.map((t) => (
            <button
              key={t.id} type="button" className="fs-nav-item" aria-current={tab === t.id ? 'page' : undefined}
              title={t.hint} onClick={() => setTab(t.id)}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d={ICONS[t.id]} /></svg>
              <span className="fs-nav-label">{t.label}</span>
              {badges[t.id] && <span className={'fs-badge' + (t.id === 'teams' ? ' is-alert' : '')}>{badges[t.id]}</span>}
            </button>
          ))}
        </nav>
        <div className="fs-rail-foot">
          <p className="fs-live"><span className="fs-live-dot" aria-hidden="true" />{sourceSummary(r)}</p>
          <p className="fs-rail-note">Runs on Atlassian · 0 external hosts</p>
        </div>
      </aside>

      <div className="fs-main">
        <header className="fs-top">
          <div className="fs-top-title">
            <h1>{active.label}</h1>
            {tab !== 'workspace' && <span className="fs-policy" title={r.title}>{r.title.replace(/\s*\(draft\)$/i, '')}</span>}
          </div>
          {tab === 'workspace' && (
            <div className="fs-source" role="group" aria-label="Requests come from" data-testid="source-switch">
              <button type="button" aria-pressed={r.run?.mode === 'jira'} disabled={r.status === 'loading'} onClick={() => r.loadFromJira()}>
                Jira live{r.run?.mode === 'jira' && total > 0 ? ' (' + total + ')' : ''}
              </button>
              <button type="button" aria-pressed={r.run?.mode !== 'jira'} disabled={r.status === 'loading'} onClick={() => r.useSample()}>
                48 Q4 sample
              </button>
            </div>
          )}
          {missing > 0 && (
            <>
              <button type="button" className="fs-missing" data-testid="missing-amount" aria-describedby="fs-missing-about" title={MISSING_ABOUT} onClick={() => setTab('setup')}>
                {missing} missing an amount or decision
              </button>
              <span id="fs-missing-about" hidden>{MISSING_ABOUT} Opens Jira &amp; Setup.</span>
            </>
          )}
          {readable && total > 0 && tab !== 'workspace' && (
            <p className="fs-impact"><b>{changed}/{total}</b> changed{hasDollars(r.requests) && <> <span aria-hidden="true">·</span> <b>{money(summary?.flippedAmount ?? 0)}</b></>}</p>
          )}
          <div className="fs-top-actions">
            <button type="button" className="fs-btn" onClick={onPrint} disabled={!total || !readable}>Print receipt</button>
            <button
              type="button" className={'fs-btn ' + (action.kind === 'publish' ? 'is-primary' : 'is-resolve')}
              onClick={topAction} disabled={action.disabled} title={action.title} data-action={action.kind}
            >{action.label}</button>
          </div>
        </header>

        <div className="fs-panel" role="region" aria-label={active.label}>
          <div hidden={tab !== 'workspace'} className="fs-view fs-view-workspace">{dashboard}</div>
          {!readable && (tab === 'teams' || tab === 'receipt') && (
            <div className="fs-view">
              <p className="fs-card" role="status">{r.policy.message} Fix the rule in Workspace to see results here.</p>
            </div>
          )}
          {readable && tab === 'teams' && <div className="fs-view"><TeamsView r={r} /></div>}
          {readable && tab === 'receipt' && (
            <div className="fs-view fs-view-receipt">
              <ReceiptPrinter r={r} />
              <div className="fs-receipt-actions">
                <button
                  type="button" className={'fs-btn ' + (action.kind === 'publish' ? 'is-primary' : 'is-resolve')}
                  onClick={topAction} disabled={action.disabled} title={action.title} data-action={action.kind}
                >{action.label}</button>
                <p className="fs-note">Publishing writes the receipt and its SHA-256 digest to a Confluence page.</p>
              </div>
            </div>
          )}
          {tab === 'setup' && <div className="fs-view"><SetupView r={r} /></div>}
        </div>
      </div>
    </div>
  );
}
