import { useMemo } from 'react';
import { Chip, Select, Toggle } from '../../ds/index.js';
import { affectedCounts, hasDollars, money, plural } from '../../workspace/model.js';

export default function Audience({ r }) {
  const { result, requests } = r;
  const gap = result.audienceGap;
  const counts = affectedCounts(requests, result.traces);
  const names = [...new Set([...(r.ast.knownTeams ?? []), ...requests.flatMap((q) => q.teams ?? []),
    'Engineering', 'HR', 'Marketing', 'Operations', 'Sales', 'Support', 'Finance', r.announcementTeam].filter(Boolean))].sort();
  const teamOf = (id) => requests.find((q) => q.requester?.accountId === id && q.teams?.length)?.teams.join(', ');
  const n = gap.missing.length;

  const teams = useMemo(() => {
    const flipped = new Set(result.traces.filter((t) => t.flipped).map((t) => t.requestId));
    const map = new Map();
    for (const q of requests) {
      for (const name of q.teams?.length ? q.teams : ['Team unknown']) {
        const row = map.get(name) ?? { name, total: 0, changed: 0, amount: 0 };
        row.total += 1;
        if (flipped.has(q.id)) { row.changed += 1; row.amount += q.currency === 'USD' ? Number(q.amount) || 0 : 0; }
        map.set(name, row);
      }
    }
    return [...map.values()].sort((a, b) => b.changed - a.changed || b.total - a.total || a.name.localeCompare(b.name));
  }, [requests, result]);
  const most = Math.max(1, ...teams.map((t) => t.changed));
  const dollars = hasDollars(requests);

  const unknownPeople = useMemo(() => {
    const seen = new Map();
    for (const q of requests) {
      const id = q.requester?.accountId;
      if (!id || q.teams?.length) continue;
      const row = seen.get(id) ?? { accountId: id, displayName: q.requester?.displayName ?? 'Unknown requester', requests: 0 };
      row.requests += 1;
      seen.set(id, row);
    }
    return [...seen.values()];
  }, [requests]);
  const canAssign = r.mode === 'demo' || r.context?.canEditTeams !== false;
  const graph = r.run?.mode === 'jira' ? r.run.graph?.status : null;
  const choices = [...new Set(r.knownTeams ?? [])].sort();
  const live = r.mode === 'forge' ? r.liveTeams?.teams ?? [] : [];

  const select = (
    <span className="tg-nowrap">
      <Select variant="inline" ariaLabel="Announcement team" value={r.announcementTeam ?? ''} placeholder="choose a team"
        options={[{ value: '', label: 'choose a team' }, ...names.map((t) => ({ value: t, label: t }))]}
        onChange={(v) => r.setAnnouncementTeam(v || null)} />.
    </span>
  );
  let headline;
  if (gap.status === 'NOT_REQUESTED') headline = <>Who hears about this? The announcement goes to {select}</>;
  else if (n) headline = <>{plural(n, 'person', 'people')} affected by this change {n === 1 ? 'is' : 'are'} not in {select}</>;
  else if (gap.status === 'COMPLETE') headline = <>Everyone affected by this change is in {select}</>;
  else headline = <>We cannot yet tell who is affected outside {select}</>;

  const person = (p, detail) => (
    <li key={p.accountId}>
      <span className="tg-avatar" aria-hidden="true">{String(p.displayName ?? '?').slice(0, 1)}</span>
      <b>{p.displayName}</b><span>{detail}</span><span>{plural(counts[p.accountId] ?? 0, 'affected request')}</span>
    </li>
  );

  return (
    <div className="tg-audience">
      <section className="tg-hero" aria-label="Who has not been told">
        <p className="tg-head" aria-live="polite">{headline}</p>
        <dl className="tg-figures">
          <div><dt>Not told</dt><dd>{n}</dd></div>
          <div><dt>Team unknown</dt><dd>{gap.unknown.length}</dd></div>
          <div><dt>Covered</dt><dd>{gap.covered?.length ?? 0}</dd></div>
        </dl>
        {(n > 0 || gap.unknown.length > 0) && (
          <div className="tg-people" tabIndex={0} role="group" aria-label="People to check">
            {n > 0 && <ul>{gap.missing.map((p) => person(p, teamOf(p.accountId) ?? 'Another team'))}</ul>}
            {gap.unknown.length > 0 && (
              <>
                <p>We could not check {plural(gap.unknown.length, 'person', 'people')}.</p>
                <ul>{gap.unknown.map((p) => person(p, 'Team unknown'))}</ul>
              </>
            )}
          </div>
        )}
      </section>

      <div className="tg-folds">
        <details className="tg-fold" open>
          <summary>Impact by team <span>{result.summary.flipped} of {result.summary.total} changed</span></summary>
          <div className="tg-scroll">
            <table className="tg-table">
              <thead><tr><th scope="col">Team</th><th scope="col">Changed</th><th scope="col">Requests</th>{dollars && <th scope="col">Amount changed</th>}</tr></thead>
              <tbody>
                {teams.map((t) => (
                  <tr key={t.name}>
                    <th scope="row"><span className="fs-team">{t.name}{t.name === r.announcementTeam && <> <span className="fs-tag">announced</span></>}</span></th>
                    <td><span className="tg-bar" aria-hidden="true"><i style={{ transform: `scaleX(${t.changed / most})` }} /></span><b>{t.changed}</b></td>
                    <td>{t.total}</td>
                    {dollars && <td>{money(t.amount)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>

        <details className="tg-fold">
          <summary>Requesters without a team <span>{plural(unknownPeople.length, 'person', 'people')}</span></summary>
          <p className="tg-muted">
            {graph === 'empty' && 'The live Atlassian Teamwork Graph GraphQL query succeeded: 0 teams configured on this site yet. '}
            {graph === 'unavailable' && 'The Teamwork Graph lookup failed, so teams are unknown. '}
            {graph === 'partial' && 'Teamwork Graph returned teams for only some people. '}
            {unknownPeople.length
              ? (graph === 'empty' ? 'Assign a team to each requester with the pickers below. Assignments are saved in Forge app storage.' : 'Set a team so their requests can be judged by the team rules.')
              : 'Every requester is placed in a team.'}
          </p>
          {unknownPeople.length > 0 && (
            <ul className="tg-assign">
              {unknownPeople.map((p) => (
                <li key={p.accountId}>
                  <span className="tg-avatar" aria-hidden="true">{p.displayName.slice(0, 1)}</span>
                  <span><b>{p.displayName}</b><small>{plural(p.requests, 'request')}{counts[p.accountId] ? `, ${counts[p.accountId]} affected` : ''}</small></span>
                  {canAssign ? (
                    <Select ariaLabel={`Team for ${p.displayName}`} value="" placeholder="Set team" options={choices.map((t) => ({ value: t, label: t }))}
                      onChange={(v) => { if (v) r.assignTeam(p.accountId, [v]); }} />
                  ) : <small>A Jira admin can set this team.</small>}
                </li>
              ))}
            </ul>
          )}
          <Toggle checked={r.simulateEmpty} onChange={(v) => r.setSimulateEmpty(v)} label="Simulate empty Teamwork Graph" />
        </details>

        {live.length > 0 && (
          <details className="tg-fold" open data-testid="live-teams">
            <summary>Your Atlassian Teams on this site <Chip tone="emerald" dot data-testid="live-twg-badge">Live Teamwork Graph</Chip></summary>
            <p className="tg-muted">{plural(live.length, 'team')} read live with <code>atlassianUserInTeams</code>.</p>
            <ul className="tg-teams">{live.map((name) => <li key={name}><Chip tone="outline">{name}</Chip></li>)}</ul>
          </details>
        )}
      </div>
    </div>
  );
}
