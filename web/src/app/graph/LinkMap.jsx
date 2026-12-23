import { motion, useReducedMotion } from 'framer-motion';
import { useWidth } from '../../features/useWidth.js';
import { SPRING_UI, SPRING_VALUE } from '../../motion/tokens.js';
import { Icon } from '../../ds/index.js';

const H = 424;
const ROW = [104, 236, 368];

const lerp = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const d = ([a, b, c, e]) => `M${a}C${b} ${c} ${e}`;
const curve = (from, to) => { const mx = (from[0] + to[0]) / 2; return [from, [mx, from[1]], [mx, to[1]], to]; };
/* Both halves of a curve; the second one runs backwards so it retracts towards its own end. */
function halves([p0, p1, p2, p3]) {
  const a = lerp(p0, p1), b = lerp(p1, p2), c = lerp(p2, p3), e = lerp(a, b), f = lerp(b, c), mid = lerp(e, f);
  return [[p0, a, e, mid], [p3, c, f, mid]];
}

function Edge({ points, link, still, plain = false, dashed = false }) {
  const broken = Boolean(link?.broken);
  const unused = link && !link.used;
  const state = broken ? 'broken' : unused ? 'unused' : dashed ? 'quiet' : 'live';
  return (
    <g className="tg-edge" data-state={state}>
      {plain ? <path d={d(points)} className="tg-line" /> : (
        <>
          <path d={d(points)} className="tg-ghost" />
          {halves(points).map((half, i) => (
            <motion.path key={i} d={d(half)} className="tg-line" initial={false} animate={{ pathLength: broken ? 0.68 : 1 }} transition={SPRING_VALUE} />
          ))}
        </>
      )}
      {!still && !broken && !unused && (
        <circle r="3" className="tg-pulse"><animateMotion dur="2.6s" repeatCount="indefinite" path={d(points)} /></circle>
      )}
    </g>
  );
}

function LinkButton({ link, selected, onPress, style }) {
  const inactive = !link.used || link.locked;
  return (
    <motion.button
      type="button" className="tg-pill" style={style} data-testid={`edge-${link.id}`}
      data-state={link.broken ? 'broken' : link.used ? 'live' : 'unused'} data-selected={selected || undefined}
      aria-pressed={inactive ? undefined : link.broken}
      aria-label={inactive ? `${link.name}: ${link.used ? 'removed with the goal links' : 'not used in this draft'}` : `${link.broken ? 'Restore' : 'Break'} link: ${link.name}`}
      onClick={() => onPress(link)} whileTap={{ scale: 0.96 }} transition={SPRING_UI}
    >
      <i aria-hidden="true">{link.broken ? <Icon name="cross" size={14} /> : link.used ? <Icon name="tick" size={14} /> : <Icon name="question" size={14} />}</i>
      <span><b>{link.name}</b><small>{link.used ? link.source : 'Not used'}</small></span>
    </motion.button>
  );
}

function Node({ node, x, y, w, kind }) {
  return (
    <div className={`tg-node ${kind ? `is-${kind}` : ''}`} style={x == null ? undefined : { left: x - w / 2, top: y - 33, width: w }}>
      <b>{node.title}</b><span>{node.sub}</span>
    </div>
  );
}

export default function LinkMap({ model, undecided, selected, onPress }) {
  const [ref, width] = useWidth(780);
  const still = useReducedMotion();
  const { links, nodes } = model;
  const rule = { title: 'The rule', sub: `${undecided} undecided` };
  const wide = width >= 620;

  if (!wide) {
    const chain = (parts) => (
      <li className="tg-chain">
        {parts.map((p, i) => (p.link
          ? <div key={i} className="tg-drop" data-state={p.link.broken ? 'broken' : p.link.used ? 'live' : 'unused'}><LinkButton link={p.link} selected={selected === p.link.id} onPress={onPress} /></div>
          : <Node key={i} node={p.node} />))}
      </li>
    );
    return (
      <div className="tg-map is-tall" ref={ref}>
        <ul>
          {chain([{ node: nodes.requester }, { link: links.teams }, { node: nodes.team }])}
          {chain([{ node: nodes.request }, { link: links.goals }, { node: nodes.goal }, { link: links.health }, { node: nodes.health }])}
          {chain([{ node: nodes.space }, { link: links.space }, { node: nodes.audience }])}
        </ul>
        <p className="tg-into">All feed</p>
        <Node node={rule} kind="rule" />
      </div>
    );
  }

  const w = Math.round(Math.max(108, Math.min(width * 0.17, 144)));
  const first = w / 2 + 14;
  const last = width - w / 2 - 14;
  const at = (share) => Math.round(first + (last - first) * share);
  const c0 = first, c1 = at(0.34), c2 = at(0.68), end = [last - w / 2, ROW[1]];
  const e = {
    teams: curve([c0 + w / 2, ROW[0]], [c2 - w / 2, ROW[0]]),
    goals: curve([c0 + w / 2, ROW[1]], [c1 - w / 2, ROW[1]]),
    health: curve([c1 + w / 2, ROW[1]], [c2 - w / 2, ROW[1]]),
    space: curve([c0 + w / 2, ROW[2]], [c2 - w / 2, ROW[2]]),
  };
  const out = [curve([c2 + w / 2, ROW[0]], end), curve([c2 + w / 2, ROW[1]], end), curve([c2 + w / 2, ROW[2]], end)];
  // What reaches the rule from each row: nothing, when the draft does not read it or its link is broken.
  const feeds = [links.teams, {
    used: links.goals.used || links.health.used,
    broken: links.goals.broken || (!links.goals.used && links.health.broken),
  }, links.space];
  const pill = (id) => {
    const [p0, , , p3] = e[id];
    return { left: (p0[0] + p3[0]) / 2, top: p0[1] - 82 };
  };
  return (
    <div className="tg-map is-wide" ref={ref} style={{ height: H }}>
      <svg width={width} height={H} viewBox={`0 0 ${width} ${H}`} aria-hidden="true">
        {Object.entries(e).map(([id, points]) => <Edge key={id} points={points} link={links[id]} still={still} dashed={id === 'space'} />)}
        {out.map((points, i) => <Edge key={i} points={points} link={feeds[i]} plain still={still} dashed={i === 2} />)}
        {Object.values(e).map((points, i) => {
          const x = (points[0][0] + points[3][0]) / 2, y = points[0][1];
          return <path key={i} className="tg-stalk" d={`M${x} ${y - 36}V${y - 8}`} />;
        })}
      </svg>
      <Node node={nodes.requester} x={c0} y={ROW[0]} w={w} />
      <Node node={nodes.team} x={c2} y={ROW[0]} w={w} />
      <Node node={nodes.request} x={c0} y={ROW[1]} w={w} />
      <Node node={nodes.goal} x={c1} y={ROW[1]} w={w} />
      <Node node={nodes.health} x={c2} y={ROW[1]} w={w} />
      <Node node={nodes.space} x={c0} y={ROW[2]} w={w} />
      <Node node={nodes.audience} x={c2} y={ROW[2]} w={w} />
      <Node node={rule} x={last} y={ROW[1]} w={w} kind="rule" />
      {['teams', 'goals', 'health', 'space'].map((id) => <LinkButton key={id} link={links[id]} selected={selected === id} onPress={onPress} style={pill(id)} />)}
    </div>
  );
}
