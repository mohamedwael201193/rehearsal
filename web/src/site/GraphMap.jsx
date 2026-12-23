import { useMemo, useState } from 'react';
import { AnimatedNumber, Button, Icon, Segmented } from '../ds/index.js';
import { graphImpactOf, loadSample, NO_EDGES, reads, replayWithEdges } from './sample.js';
import { Appear, SectionHead } from './bits.jsx';

const DRAFTS = [
  { value: 'team', label: 'Team rule', pack: 'procurement', policy: 'q1-2027' },
  { value: 'goal', label: 'Goal rule', pack: 'procurement', policy: 'goal-backed' },
  { value: 'discount', label: 'Discount rule', pack: 'sales-discounts', policy: 'revops-goal' },
];

/* Positions on a 1000 by 460 map. */
const NODES = {
  team: [115, 66, 'Atlassian team', 'who the requester is with'],
  goal: [885, 66, 'Company goal', 'what the request serves'],
  status: [885, 394, 'Latest goal status', 'on track or off track'],
  space: [115, 394, 'Announcement space', 'where the rule is posted'],
  rule: [500, 230, 'Your draft rule', 'answers each request'],
};
const EDGES = [
  { id: 'teams', name: 'Team membership', from: 'team', to: 'rule' },
  { id: 'goals', name: 'Goal links', from: 'goal', to: 'rule' },
  { id: 'health', name: 'Goal health', from: 'status', to: 'goal' },
  { id: 'space', name: 'Space audience', from: 'space', to: 'rule' },
];

export default function GraphMap({ onOpenApp }) {
  const [draft, setDraft] = useState('team');
  const [off, setOff] = useState(NO_EDGES);
  const chosen = DRAFTS.find((d) => d.value === draft);
  const sample = useMemo(() => loadSample(chosen.pack, chosen.policy), [chosen]);
  const full = useMemo(() => replayWithEdges(sample, NO_EDGES), [sample]);
  const now = useMemo(() => replayWithEdges(sample, off), [sample, off]);
  const impact = useMemo(() => graphImpactOf(sample), [sample]);
  const read = useMemo(() => reads(sample.ast), [sample]);

  const { traces, summary, audienceGap: gap } = now.result;
  const lost = traces.filter((t) => t.rehearsedOutcome === 'UNDECIDED'
    && full.result.traces.find((f) => f.requestId === t.requestId)?.rehearsedOutcome !== 'UNDECIDED');
  const keys = lost.map((t) => now.requests.find((q) => q.id === t.requestId)?.key).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const audienceUnknown = gap.status === 'UNKNOWN';
  const anyOff = Object.values(off).some(Boolean);
  const toggle = (id) => setOff((o) => ({ ...o, [id]: !o[id] }));

  const note = (id) => {
    if (id === 'space') return 'Changes who is told, not the answers.';
    if (!read[id]) return 'This draft does not read it.';
    return 'This draft reads it.';
  };

  return (
    <section className="site-graph" id="graph" aria-labelledby="site-graph-title">
      <div className="site-wrap">
        <SectionHead id="site-graph-title" title="Break a link and watch the answers go.">Teamwork Graph supplies facts the ticket does not carry. Cut one here and the sample is replayed without it.</SectionHead>
        <Appear className="site-graph-pick">
          <Segmented value={draft} onChange={(v) => { setDraft(v); setOff(NO_EDGES); }} options={DRAFTS.map(({ value, label }) => ({ value, label }))} ariaLabel="Sample draft" />
          <p>{sample.policy.title}. Sample data, {summary.total} requests.</p>
        </Appear>

        <Appear className="site-map">
          <svg viewBox="0 0 1000 460" aria-hidden="true">
            {EDGES.map((e) => {
              const [x1, y1] = NODES[e.from];
              const [x2, y2] = NODES[e.to];
              const cut = off[e.id];
              const idle = e.id !== 'space' && !read[e.id];
              return (
                <g key={e.id} className="site-edge" data-cut={cut || undefined} data-idle={idle || undefined}>
                  <line x1={x1} y1={y1} x2={cut ? x1 + (x2 - x1) * 0.34 : x2} y2={cut ? y1 + (y2 - y1) * 0.34 : y2} />
                  {cut && <line x1={x1 + (x2 - x1) * 0.66} y1={y1 + (y2 - y1) * 0.66} x2={x2} y2={y2} />}
                </g>
              );
            })}
          </svg>
          {Object.entries(NODES).map(([id, [x, y, title, sub]]) => (
            <div key={id} className="site-node" data-node={id} style={{ left: `${x / 10}%`, top: `${y / 4.6}%` }}>
              <b>{title}</b><span>{sub}</span>
            </div>
          ))}
          <ul className="site-links">
            {EDGES.map((e) => {
              const [x1, y1] = NODES[e.from];
              const [x2, y2] = NODES[e.to];
              return (
                <li key={e.id} data-edge={e.id} style={{ left: `${(x1 + x2) / 20}%`, top: `${(y1 + y2) / 9.2}%` }}>
                  <button type="button" className="site-link" aria-pressed={Boolean(off[e.id])} onClick={() => toggle(e.id)} aria-describedby={`site-link-${e.id}`}>
                    <Icon name={off[e.id] ? 'cross' : 'tick'} size={16} />
                    {e.name}
                    <em>{off[e.id] ? 'Restore' : 'Break'}</em>
                  </button>
                  <span id={`site-link-${e.id}`} className="site-link-note">{note(e.id)}</span>
                </li>
              );
            })}
          </ul>
        </Appear>

        <Appear className="site-graph-result">
          <div aria-live="polite">
            <p className="site-big-num"><AnimatedNumber value={summary.undecided} /></p>
            <p>requests cannot be decided. With every link: {impact.undecided.full}.</p>
          </div>
          <div aria-live="polite">
            <p className="site-big-num">{audienceUnknown ? '?' : <AnimatedNumber value={gap.missing.length} />}</p>
            <p>{audienceUnknown
              ? `Who the announcement to ${gap.announcementTeam} would miss cannot be checked without teams.`
              : `affected people the announcement would miss. ${off.space ? 'Space audience left out.' : `Space teams counted: ${now.spaceTeams.join(' and ')}.`}`}</p>
          </div>
          <div className="site-graph-lost">
            <p>{keys.length ? `${keys.length} lost their answer:` : anyOff ? 'No request lost its answer.' : 'Break a link to see which requests lose their answer.'}</p>
            {keys.length > 0 && <ul>{keys.slice(0, 16).map((k) => <li key={k}>{k}</li>)}{keys.length > 16 && <li>and {keys.length - 16} more</li>}</ul>}
            <div>
              <Button variant="secondary" disabled={!anyOff} onClick={() => setOff(NO_EDGES)}>Restore all links</Button>
              <Button variant="ghost" onClick={() => onOpenApp('graph')}>Open the graph in the app <Icon name="arrow" size={18} /></Button>
            </div>
          </div>
        </Appear>
      </div>
    </section>
  );
}
