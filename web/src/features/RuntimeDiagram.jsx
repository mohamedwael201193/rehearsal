import { Stroke } from './Stroke.jsx';
import { useWidth } from './useWidth.js';

const NODES = [
  { id: 'jira', name: 'Jira', does: 'purchase requests' },
  { id: 'graph', name: 'Teamwork Graph', does: 'who is in which team' },
  { id: 'confluence', name: 'Confluence', does: 'the published page' },
  { id: 'storage', name: 'Forge storage', does: 'receipts and overrides' },
];

function Glyph({ id }) {
  if (id === 'jira') return <path d="M-8 -7h16v14h-16zM-4 -2h8M-4 2h5" />;
  if (id === 'graph') return <path d="M-6 5a3 3 0 1 0 .1 0M6 5a3 3 0 1 0 .1 0M0 -8a3 3 0 1 0 .1 0M-4.5 3L-1.5 -3M4.5 3L1.5 -3M-3 8h6" />;
  if (id === 'confluence') return <path d="M-6 -9h8l4 4v14h-12zM2 -9v4h4M-3 0h6M-3 4h6" />;
  return <path d="M-8 -5c0 -4 16 -4 16 0s-16 4 -16 0v11c0 4 16 4 16 0v-11M-8 .5c0 4 16 4 16 0" />;
}

function layoutFor(width) {
  const wide = width >= 560;
  if (wide) {
    const outside = 132;
    const boundary = { x: 1, y: 14, w: width - outside - 2, h: 270 };
    const nodeW = Math.min(184, (boundary.w - 130) / 2);
    const left = boundary.x + 16;
    const right = boundary.x + boundary.w - 16 - nodeW;
    const top = boundary.y + 46;
    const bottom = boundary.y + boundary.h - 80;
    const spots = [[left, top], [right, top], [left, bottom], [right, bottom]];
    const hub = { x: boundary.x + boundary.w / 2, y: (top + bottom + 56) / 2 };
    return { wide, width, height: 298, boundary, nodeW, nodeH: 56, spots, hub, out: { x: width - outside / 2 + 6, y: hub.y } };
  }
  const boundary = { x: 1, y: 14, w: width - 2, h: 344 };
  const nodeW = (boundary.w - 30) / 2;
  const top = boundary.y + 44;
  const bottom = boundary.y + boundary.h - 96;
  const left = 11;
  const right = width - 11 - nodeW;
  const spots = [[left, top], [right, top], [left, bottom], [right, bottom]];
  const hub = { x: width / 2, y: (top + bottom + 82) / 2 };
  return { wide, width, height: 452, boundary, nodeW, nodeH: 82, spots, hub, out: { x: width / 2, y: 406 } };
}

function boundaryPath({ x, y, w, h }, r = 18) {
  return `M${x + r} ${y}H${x + w - r}a${r} ${r} 0 0 1 ${r} ${r}V${y + h - r}a${r} ${r} 0 0 1 ${-r} ${r}H${x + r}a${r} ${r} 0 0 1 ${-r} ${-r}V${y + r}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
}

export function RuntimeDiagram({ hosts, draw }) {
  const [box, width] = useWidth(620);
  const { wide, height, boundary, nodeW, nodeH, spots, hub, out } = layoutFor(width);
  const summary = `Rehearsal runs on Atlassian Forge and works with Jira, Teamwork Graph, Confluence and Forge storage, all inside one Atlassian boundary. External hosts declared: ${hosts}.`;

  return (
    <div ref={box} className="run">
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={summary}>
        <rect className="run-ground" x={boundary.x} y={boundary.y} width={boundary.w} height={boundary.h} rx="18" />
        <Stroke draw={draw} d={boundaryPath(boundary)} className="run-boundary" duration={1.3} />
        <rect className="run-tag-bg" x={boundary.x + 18} y={boundary.y - 12} width="92" height="24" rx="12" />
        <text className="run-tag" x={boundary.x + 64} y={boundary.y} dy="0.35em">Atlassian</text>
        {spots.map(([x, y], i) => {
          const fromX = x + nodeW / 2;
          const fromY = y < hub.y ? y + nodeH : y;
          const side = x < hub.x ? 1 : -1;
          const start = side > 0 ? x + nodeW : x;
          const end = hub.x - side * 30;
          const mid = (start + end) / 2;
          const d = wide
            ? `M${start} ${y + nodeH / 2}C${mid} ${y + nodeH / 2} ${mid} ${hub.y} ${end} ${hub.y}`
            : `M${fromX} ${fromY}C${fromX} ${hub.y} ${fromX} ${hub.y} ${end} ${hub.y}`;
          return <Stroke key={i} draw={draw} d={d} delay={0.8 + i * 0.12} duration={0.6} className="wire" />;
        })}
        {NODES.map((node, i) => {
          const [x, y] = spots[i];
          const icon = wide ? { x: x + 24, y: y + nodeH / 2 } : { x: x + nodeW / 2, y: y + 20 };
          const tx = wide ? x + 46 : x + nodeW / 2;
          const ty = wide ? y + 23 : y + 50;
          return (
            <g key={node.id} className={wide ? 'run-node' : 'run-node run-node-stacked'}>
              <rect x={x} y={y} width={nodeW} height={nodeH} rx="10" />
              <g className="run-glyph" transform={`translate(${icon.x} ${icon.y})`}><Glyph id={node.id} /></g>
              <text className="run-name" x={tx} y={ty}>{node.name}</text>
              <text className="run-does" x={tx} y={ty + 19}>{node.does}</text>
            </g>
          );
        })}
        <g className="run-hub">
          <circle cx={hub.x} cy={hub.y} r="30" />
          <path d={`M${hub.x - 13} ${hub.y - 7}h26M${hub.x - 13} ${hub.y}h26M${hub.x - 13} ${hub.y + 7}h26`} />
          <circle className="run-hub-note" cx={hub.x + 4} cy={hub.y} r="4.5" />
        </g>
        <text className="run-app" x={hub.x} y={hub.y + 48}>Rehearsal</text>
        <g className="run-out">
          {wide ? (
            <>
              <circle cx={out.x} cy={out.y - 26} r="28" />
              <text className="run-zero" x={out.x} y={out.y - 26} dy="0.35em">{hosts}</text>
              <text className="run-does" x={out.x} y={out.y + 26}>external hosts</text>
              <text className="run-does" x={out.x} y={out.y + 45}>declared</text>
            </>
          ) : (
            <>
              <circle cx={out.x - 88} cy={out.y + 8} r="24" />
              <text className="run-zero" x={out.x - 88} y={out.y + 8} dy="0.35em">{hosts}</text>
              <text className="run-does run-left" x={out.x - 52} y={out.y + 13}>external hosts declared</text>
            </>
          )}
        </g>
      </svg>
    </div>
  );
}

export default RuntimeDiagram;
