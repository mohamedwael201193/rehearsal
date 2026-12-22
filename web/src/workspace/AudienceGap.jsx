import { affectedCounts, plural } from './model.js';
import Select from '../ui/Select.jsx';

export default function AudienceGap({ r, result = r.result }) {
  if (!r.ast || !result) return null;
  const gap = result.audienceGap;
  const counts = affectedCounts(r.requests, result.traces);
  const names = [...new Set([...(r.ast.knownTeams ?? []), ...r.requests.flatMap((q) => q.teams ?? []),
    'Engineering', 'HR', 'Marketing', 'Operations', 'Sales', 'Support', 'Finance', r.announcementTeam].filter(Boolean))].sort();
  const teamOf = (id) => r.requests.find((q) => q.requester?.accountId === id && q.teams?.length)?.teams.join(', ');
  const n = gap.missing.length;

  // Kept on one line with the full stop that follows it.
  const select = (
    <span style={{ whiteSpace: 'nowrap' }}>
      <Select variant="inline" className="ws-inline-select" ariaLabel="Announcement team" value={r.announcementTeam ?? ''} placeholder="choose a team"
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
      <span>{p.displayName}</span>
      <span>{detail}</span>
      <span>{plural(counts[p.accountId] ?? 0, 'affected request')}</span>
    </li>
  );

  return (
    <section className="ws-gap" aria-label="Who has not been told">
      <p className="ws-gap-head">{headline}</p>
      <div className="ws-people" tabIndex={0} role="group" aria-label="People to check">
      {n > 0 && <ul>{gap.missing.map((p) => person(p, teamOf(p.accountId) ?? 'Another team'))}</ul>}
      {gap.unknown.length > 0 && (
        <>
          <p>We could not check {plural(gap.unknown.length, 'person', 'people')}.</p>
          <ul>{gap.unknown.map((p) => person(p, 'Team unknown'))}</ul>
        </>
      )}
      </div>
    </section>
  );
}
