import { audienceLayout, initials, spoke } from './diagramModel.js';
import { Stroke } from './Stroke.jsx';
import { useWidth } from './useWidth.js';

const STATE_WORDS = { covered: 'would hear the announcement', missing: 'would miss it', unknown: 'team unknown, could not be checked' };

function ring(c, r) {
  return `M${c} ${c - r}a${r} ${r} 0 1 1 0 ${2 * r}a${r} ${r} 0 1 1 0 ${-2 * r}`;
}

export function AudienceDiagram({ model, draw }) {
  const [box, width] = useWidth(460);
  const layout = audienceLayout(model, width);
  const { size, centre, node, hub, reach } = layout;
  const summary = model.team
    ? `Announcement to ${model.team}: ${model.covered.length} affected people would hear it, ${model.missing.length} would miss it, ${model.unknown.length} could not be checked.`
    : 'No announcement team is chosen.';
  const lines = model.team && model.team.length > 11 ? model.team.split(' ') : [model.team ?? 'No team'];

  return (
    <div ref={box} className="aud">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={summary}>
        <circle className="aud-field" cx={centre} cy={centre} r={reach} />
        <Stroke draw={draw} d={ring(centre, reach)} className="aud-ring" duration={1.1} />
        {layout.people.map((person, i) => spoke(layout, person).map((d, j) => (
          <Stroke key={`${person.id}-${j}`} draw={draw} d={d} delay={0.3 + i * 0.045 + j * 0.3} duration={0.45} className={`aud-spoke aud-spoke-${person.kind}${j ? '' : ' aud-spoke-inner'}`} />
        )))}
        <circle className="aud-hub" cx={centre} cy={centre} r={hub} />
        <text className="aud-team" x={centre} y={centre - (lines.length - 1) * 9} dy="0.35em">
          {lines.map((line, i) => <tspan key={i} x={centre} dy={i ? 18 : '0.35em'}>{line}</tspan>)}
        </text>
        {layout.people.map((person) => (
          <g key={person.id} className={`aud-person aud-${person.kind}`}>
            <title>{`${person.name}: ${STATE_WORDS[person.kind]}`}</title>
            <circle cx={person.x} cy={person.y} r={node} />
            <text x={person.x} y={person.y} dy="0.36em">{person.kind === 'unknown' ? '?' : initials(person.name)}</text>
          </g>
        ))}
      </svg>
      <ul className="aud-legend">
        <li><span className="aud-key aud-key-covered" aria-hidden="true" /><strong>{model.covered.length}</strong> would hear it</li>
        <li><span className="aud-key aud-key-missing" aria-hidden="true" /><strong>{model.missing.length}</strong> would miss it</li>
        <li><span className="aud-key aud-key-unknown" aria-hidden="true">?</span><strong>{model.unknown.length}</strong> could not be checked</li>
        {layout.hidden > 0 && <li>{layout.hidden} more not drawn</li>}
      </ul>
    </div>
  );
}

export default AudienceDiagram;
