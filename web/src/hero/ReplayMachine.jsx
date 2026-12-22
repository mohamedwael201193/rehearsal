import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion, useAnimationFrame, useMotionValue, useReducedMotion, useTransform } from 'framer-motion';
import { SPRING_VALUE, useAmbient, useLoop } from '../motion/index.js';
import { box, cylinder, ellipseRadii, polylineLength, prism, project, slicePolyline, toPath, trace } from './iso.js';
import {
  BASE, BASE_DEPTH, BED, CARD_HEIGHT, CONDUITS, HEIGHT, HUB, PAGE, PLATE, PRINTER, REST, OPENING,
  answeredIn, changedSteps, cubesOf, factsOf, frameAt, layoutStage, teamSpots,
} from './heroModel.js';

const PULSE = 0.75;
const PAPER = { x: PRINTER.x + 0.32, y: PRINTER.y + 0.95, w: 1.55, long: 1.4 };

/* ---- Painting: everything that moves is written straight to the SVG. ---- */

function glyph(kind, cx, cy, s) {
  const f = (n) => Math.round(n * 100) / 100;
  if (kind === 'loosened') return `M${f(cx - s)} ${f(cy)}a${f(s)} ${f(s)} 0 1 0 ${f(2 * s)} 0a${f(s)} ${f(s)} 0 1 0 ${f(-2 * s)} 0Z`;
  if (kind === 'tightened') return toPath([[cx, cy - s * 1.35], [cx + s * 1.35, cy], [cx, cy + s * 1.35], [cx - s * 1.35, cy]]);
  if (kind === 'refused') return toPath([[cx - s, cy - s], [cx + s, cy - s], [cx + s, cy + s], [cx - s, cy + s]]);
  if (kind === 'undecided') {
    const r = s * 1.75;
    const q = s * 0.62;
    return `M${f(cx - r)} ${f(cy)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0Z`
      + `M${f(cx - q)} ${f(cy - q * 0.7)}c0 ${f(-q * 1.5)} ${f(q * 2)} ${f(-q * 1.5)} ${f(q * 2)} 0c0 ${f(q * 0.9)} ${f(-q)} ${f(q * 0.7)} ${f(-q)} ${f(q * 1.6)}`
      + `M${f(cx)} ${f(cy + q * 1.75)}v${f(q * 0.1)}`;
  }
  return '';
}

function cubeBox(cube, h) {
  const inset = (1 - BED.size) / 2;
  return { x: cube.col + inset, y: cube.row + inset, z: 0, w: BED.size, d: BED.size, h };
}

function paintCube(view, node, cube, kind, h) {
  const solid = cubeBox(cube, h);
  const faces = box(view, solid);
  const [cx, cy] = project(solid.x + BED.size / 2, solid.y + BED.size / 2, h, view);
  const [left, right, top, edge, hidden, mark] = node.children;
  node.setAttribute('data-kind', kind);
  left.setAttribute('d', faces.left);
  right.setAttribute('d', faces.right);
  top.setAttribute('d', faces.top);
  edge.setAttribute('d', faces.edge + faces.corner);
  hidden.setAttribute('d', kind === 'undecided' ? faces.hidden : '');
  mark.setAttribute('d', glyph(kind, cx, cy, view.scale * 0.105));
}

function paintPulse(view, node, route, progress) {
  if (progress === null) {
    node.setAttribute('d', '');
    return;
  }
  const length = polylineLength(route);
  const head = progress * (length + PULSE);
  const points = slicePolyline(route, head - PULSE, head);
  node.setAttribute('d', points.length > 1 ? trace(view, points, false) : '');
}

function paintPaper(view, node, share) {
  const { x, y, w } = PAPER;
  const top = PRINTER.h + PAPER.long * share;
  const teeth = 9;
  const cut = Array.from({ length: teeth * 2 + 1 }, (_, i) => [x + (w * i) / (teeth * 2), y, top + (i % 2 ? 0.13 : 0)]);
  const [sheet, rules, total] = node.children;
  sheet.setAttribute('d', trace(view, [[x, y, PRINTER.h], ...cut, [x + w, y, PRINTER.h]]));
  let lines = '';
  const widths = [0.62, 0.86, 0.5, 0.78, 0.7];
  widths.forEach((part, i) => {
    const z = top - 0.24 - i * 0.18;
    if (z > PRINTER.h + 0.12) lines += trace(view, [[x + 0.16, y, z], [x + 0.16 + (w - 0.32) * part, y, z]], false);
  });
  rules.setAttribute('d', lines);
  total.setAttribute('d', top - 1.22 > PRINTER.h
    ? trace(view, [[x + 0.16, y, top - 1.2], [x + w - 0.16, y, top - 1.2]], false) : '');
}

function paintSweep(view, slots, head, frame, cubes) {
  const cols = slots.length;
  const sx = Math.min(cols - 0.001, frame.playhead / BED.rows);
  const active = Math.floor(sx);
  slots.forEach((slot, col) => {
    const on = frame.sweeping && col === active;
    slot.style.display = on ? '' : 'none';
    if (!on) return;
    const [sheet, lip, line] = slot.children;
    const [y0, y1, z] = [-0.3, BED.rows + 0.3, 1.75];
    sheet.setAttribute('d', trace(view, [[sx, y0, 0], [sx, y1, 0], [sx, y1, z], [sx, y0, z]]));
    lip.setAttribute('d', trace(view, [[sx, y0, 0], [sx, y0, z], [sx, y1, z], [sx, y1, 0]], false));
    line.setAttribute('d', trace(view, [[sx, y0, 0], [sx, y1, 0]], false));
  });
  const current = frame.sweeping ? cubes[Math.min(cubes.length - 1, Math.floor(frame.playhead))] : null;
  if (!current) head.setAttribute('d', '');
  else {
    const { x, y, w, d } = cubeBox(current, 0);
    head.setAttribute('d', trace(view, [[x - 0.08, y - 0.08, 0], [x + w + 0.08, y - 0.08, 0], [x + w + 0.08, y + d + 0.08, 0], [x - 0.08, y + d + 0.08, 0]]));
  }
}

/* A damped spring step, in small slices so a slow frame cannot throw it. */
function settle(state, target, seconds) {
  for (let left = seconds; left > 0; left -= 1 / 120) {
    const dt = Math.min(left, 1 / 120);
    state.v += (-SPRING_VALUE.stiffness * (state.h - target) - SPRING_VALUE.damping * state.v) * dt;
    state.h += state.v * dt;
  }
  if (Math.abs(state.h - target) < 0.002 && Math.abs(state.v) < 0.02) {
    state.h = target;
    state.v = 0;
  }
}

/* ---- Still drawing. ---- */

function Solid({ faces, className }) {
  return (
    <g className={className}>
      <path className="face-left" d={faces.left} />
      <path className="face-right" d={faces.right} />
      <path className="face-top" d={faces.top} />
      <path className="edge" d={faces.edge + faces.corner} />
    </g>
  );
}

function Base({ view, clip }) {
  const slab = prism(view, BASE, -BASE_DEPTH, 0);
  let grid = '';
  for (let x = -4; x <= 12.5; x += 1) grid += trace(view, [[x, -4.2], [x, 6.8]], false);
  for (let y = -4; y <= 6; y += 1) grid += trace(view, [[-4.3, y], [12.75, y]], false);
  return (
    <g className="base">
      {slab.sides.map((side) => <path key={side.d} className={side.lit ? 'face-left' : 'face-right'} d={side.d} />)}
      <path className="face-top" d={slab.top} />
      <clipPath id={clip}><path d={slab.top} /></clipPath>
      <path className="grid" d={grid} clipPath={`url(#${clip})`} />
      <path className="edge" d={slab.top} />
    </g>
  );
}

/* A channel cut into the base: dark floor, a lit far wall, then the pulse that travels in it. */
function Conduit({ view, route, pulse }) {
  const d = trace(view, route, false);
  const width = view.scale * 0.2;
  const ends = [route[0], route[route.length - 1]];
  return (
    <g className="conduit">
      <path className="channel-lip" d={d} strokeWidth={width + 2} />
      <path className="channel-floor" d={d} strokeWidth={width} />
      <path className="channel-wire" d={d} />
      {ends.map(([x, y]) => {
        const [cx, cy] = project(x, y, 0, view);
        const [rx, ry] = ellipseRadii(view, 0.13);
        return <ellipse key={`${x},${y}`} className="port" cx={cx} cy={cy} rx={rx} ry={ry} />;
      })}
      <path className="pulse" ref={pulse} strokeWidth={Math.max(2.5, view.scale * 0.09)} />
    </g>
  );
}

function DraftPage({ view }) {
  const { x, y, w, d, h } = PAGE;
  const fold = 0.62;
  const under = box(view, { x: x - 0.16, y: y + 0.16, z: 0, w, d, h: 0.1 });
  const z = 0.1 + h;
  const outline = [[x, y], [x + w - fold, y], [x + w, y + fold], [x + w, y + d], [x, y + d]];
  const sheet = prism(view, outline, 0.1, z);
  const at = (px, py) => [x + px, y + py, z];
  const rule = (py, from, to) => trace(view, [at(from, py), at(to, py)], false);
  const bar = [at(0.3, 1.5), at(1.62, 1.5), at(1.62, 1.86), at(0.3, 1.86)];
  return (
    <g className="page">
      <Solid faces={under} className="page-under" />
      {sheet.sides.map((side) => <path key={side.d} className={side.lit ? 'face-left' : 'face-right'} d={side.d} />)}
      <path className="face-top" d={sheet.top} />
      <path className="fold" d={trace(view, [at(w - fold, 0), at(w - fold, fold), at(w, fold)])} />
      <path className="page-head" d={rule(0.45, 0.3, 1.35)} strokeWidth={view.scale * 0.11} />
      <path className="page-rules" d={[0.95, 1.22, 2.18, 2.45, 2.72].map((py, i) => rule(py, 0.3, i % 2 ? 1.65 : 1.96)).join('')} />
      <path className="amount-bar" d={trace(view, bar)} />
      <path className="amount-mark" d={rule(1.68, 0.46, 0.98)} />
      <path className="edge" d={sheet.top} />
    </g>
  );
}

function Teams({ view, spots }) {
  const lift = 0.24;
  const links = spots.flatMap((spot, i) => (i ? [[spots[0], spot]] : []));
  const sorted = [...spots].sort((a, b) => a.x + a.y - (b.x + b.y));
  return (
    <g className="teams">
      {links.map(([a, b]) => (
        <path key={`${b.x},${b.y}`} className={b.open ? 'link link-open' : 'link'} d={trace(view, [[a.x, a.y, 0.02], [b.x, b.y, 0.02]], false)} />
      ))}
      {sorted.map((spot) => {
        const disc = cylinder(view, { x: spot.x, y: spot.y, r: HUB.r, h: spot.open ? 0.02 : lift });
        const [hx, hy] = ellipseRadii(view, HUB.r * 0.3);
        if (spot.open) {
          return (
            <g key="open" className="disc-open">
              <path d={disc.top} />
              <path className="ask" d={glyph('undecided', disc.cx, disc.cy - view.scale * 0.02, view.scale * 0.1).replace(/^[^Z]*Z/, '')} />
            </g>
          );
        }
        return (
          <g key={`${spot.x},${spot.y}`} className="disc">
            <path className="face-left" d={disc.wall} />
            <path className="face-top" d={disc.top} />
            <ellipse className="pip" cx={disc.cx} cy={disc.cy - hy * 0.9} rx={hx * 0.82} ry={hx * 0.82} />
            <path className="pip" d={`M${disc.cx - hx * 1.5} ${disc.cy + hy * 1.35}a${hx * 1.5} ${hy * 1.9} 0 0 1 ${hx * 3} 0Z`} />
          </g>
        );
      })}
    </g>
  );
}

function Bed({ view, cubes, cols, cubeRefs, slots, head }) {
  const plate = box(view, { ...PLATE, w: cols + 0.7, z: -0.001, h: 0.001 });
  const inset = (1 - BED.size) / 2 - 0.05;
  const socket = (cube) => trace(view, [
    [cube.col + inset, cube.row + inset], [cube.col + 1 - inset, cube.row + inset],
    [cube.col + 1 - inset, cube.row + 1 - inset], [cube.col + inset, cube.row + 1 - inset],
  ]);
  let ruler = '';
  for (let col = 0; col <= cols; col += 1) ruler += trace(view, [[col, BED.rows + 0.35], [col, BED.rows + (col % 4 ? 0.52 : 0.68)]], false);
  return (
    <g className="bed">
      <path className="plate" d={plate.top} />
      <path className="ruler" d={ruler} />
      <path className="sockets" d={cubes.map(socket).join('')} />
      <path className="cursor" ref={head} />
      {Array.from({ length: cols }, (_, col) => (
        <g key={col}>
          {cubes.filter((c) => c.col === col).map((cube) => (
            <g key={cube.id} className="cube" ref={(node) => { cubeRefs.current[cube.index] = node; }}>
              <path className="face-left" />
              <path className="face-right" />
              <path className="face-top" />
              <path className="edge" />
              <path className="edge-hidden" />
              <path className="mark" />
            </g>
          ))}
          <g className="sweep" ref={(node) => { slots.current[col] = node; }}>
            <path className="sweep-sheet" />
            <path className="sweep-lip" />
            <path className="sweep-line" />
          </g>
        </g>
      ))}
    </g>
  );
}

function Printer({ view, paper }) {
  const { x, y, w, d, h } = PRINTER;
  const body = box(view, { x, y, w, d, h });
  const slot = [[x + 0.22, y + 0.82, h], [x + w - 0.22, y + 0.82, h], [x + w - 0.22, y + 1.14, h], [x + 0.22, y + 1.14, h]];
  const [lx, ly] = project(x + 0.35, y + d, h * 0.55, view);
  return (
    <g className="printer">
      <Solid faces={body} />
      <path className="slot" d={trace(view, slot)} />
      <g className="paper" ref={paper}>
        <path className="paper-sheet" />
        <path className="paper-rules" />
        <path className="paper-total" />
      </g>
      <path className="slot-lip" d={trace(view, [slot[3], slot[2]], false)} />
      <path className="vent" d={[0.3, 0.45, 0.6].map((z) => trace(view, [[x + w, y + 0.5, z * h], [x + w, y + 1.5, z * h]], false)).join('')} />
      <path className="tray" d={trace(view, [[x + 0.75, y + d, h * 0.3], [x + w - 0.3, y + d, h * 0.3]], false)} />
      <circle className="led-halo" cx={lx} cy={ly} r={Math.max(4, view.scale * 0.14)} />
      <circle className="led" cx={lx} cy={ly} r={Math.max(2, view.scale * 0.065)} />
    </g>
  );
}

/* ---- Cards. ---- */

function Card({ name, label, at, children }) {
  return (
    <li className={`hero-card hero-card-${name}`} style={at ? { left: at.x, top: at.y, width: at.w, height: CARD_HEIGHT } : undefined}>
      <p className="hero-card-label">{label}</p>
      {children}
    </li>
  );
}

const KEYS = [['loosened', 'Looser'], ['tightened', 'Tighter'], ['refused', 'Refused'], ['undecided', 'Unknown']];

function Legend() {
  return (
    <ul className="hero-legend">
      {KEYS.map(([kind, label]) => (
        <li key={kind}>
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path className={`key key-${kind}`} d={kind === 'undecided' ? 'M1.5 6a4.5 4.5 0 1 0 9 0a4.5 4.5 0 1 0-9 0Z' : glyph(kind, 6, 6, kind === 'tightened' ? 3.8 : 4.2)} />
          </svg>
          {label}
        </li>
      ))}
    </ul>
  );
}

export default function ReplayMachine({ r }) {
  const stage = useRef(null);
  const canvas = useRef(null);
  const [size, setSize] = useState(null);
  const clip = useId();
  const { paused, toggle } = useAmbient();
  const playing = useLoop(stage);
  const reduced = Boolean(useReducedMotion());

  const cubes = useMemo(() => cubesOf(r.result, r.requests), [r.result, r.requests]);
  const facts = useMemo(() => factsOf(r), [r.result, r.requests, r.ast, r.title]);
  const steps = useMemo(() => changedSteps(r.result, r.requests), [r.result, r.requests]);
  const spots = useMemo(() => teamSpots(facts.teams, facts.unknown), [facts.teams, facts.unknown]);
  const layout = useMemo(() => (size ? layoutStage(size.w, size.h) : null), [size]);
  const cols = Math.max(BED.cols, Math.ceil(cubes.length / BED.rows));

  // Open mid-sweep, with cubes already answered, so the first paint is alive; reduced motion shows the finished rest.
  const clock = useRef(reduced ? REST : OPENING);
  const springs = useRef([]);
  const cubeRefs = useRef([]);
  const slots = useRef([]);
  const head = useRef(null);
  const paper = useRef(null);
  const pulses = { draft: useRef(null), teams: useRef(null), send: useRef(null) };
  const changed = useMotionValue(facts.changed);
  const changedText = useTransform(changed, (n) => String(n));

  useLayoutEffect(() => {
    const node = canvas.current;
    const measure = () => {
      const w = node.clientWidth;
      const h = node.clientHeight;
      if (w && h) setSize((old) => (old && old.w === w && old.h === h ? old : { w, h }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  /* Writes one moment of the loop. `seconds` of zero means: show it settled. */
  const paint = (seconds, redraw) => {
    if (!layout) return;
    const { view } = layout;
    const frame = frameAt(clock.current, cubes.length);
    const answered = answeredIn(frame);
    cubes.forEach((cube, i) => {
      const node = cubeRefs.current[i];
      if (!node) return;
      const kind = i < answered ? cube.kind : 'pending';
      const target = HEIGHT[kind];
      const spring = springs.current[i] ??= { h: target, v: 0, drawn: null };
      if (seconds > 0) settle(spring, target, seconds);
      else Object.assign(spring, { h: target, v: 0 });
      const stamp = `${kind} ${spring.h.toFixed(3)}`;
      if (redraw || spring.drawn !== stamp) {
        paintCube(view, node, cube, kind, spring.h);
        spring.drawn = stamp;
      }
    });
    paintSweep(view, slots.current.slice(0, cols), head.current, frame, cubes);
    Object.entries(pulses).forEach(([name, ref]) => paintPulse(view, ref.current, CONDUITS[name], frame.pulses[name]));
    paintPaper(view, paper.current, frame.paper);
    changed.set(steps[Math.min(answered, steps.length - 1)]);
  };

  /* After every render the drawing is painted again. A still machine shows its result settled. */
  const shown = useRef(cubes);
  useLayoutEffect(() => {
    // A new result on a still machine is shown whole, not at the point where the loop stopped.
    if (reduced || (!playing && shown.current !== cubes)) clock.current = REST;
    shown.current = cubes;
    paint(playing ? 0.001 : 0, true);
  }, [layout, cubes, steps, spots, reduced, playing]);

  /* The one clock. */
  useAnimationFrame((_, delta) => {
    if (!playing) return;
    const seconds = Math.min(delta, 64) / 1000;
    clock.current += seconds;
    paint(seconds, false);
  });

  const view = layout?.view;
  const at = layout?.cards ?? {};
  const summary = `Replay machine. A draft rule and ${facts.teams} teams feed a bed of ${facts.total} requests, then a receipt. ${facts.changed} answers change and ${facts.undecided} are undecided.`;

  return (
    <div ref={stage} className="hero-stage stage-dark stage-rounded" data-compact={layout?.compact ? 'true' : 'false'}>
      <div className="hero-canvas" ref={canvas}>
        {layout && (
          <svg className="machine" width={layout.width} height={layout.height} viewBox={`0 0 ${layout.width} ${layout.height}`} role="img" aria-label={summary}>
            <Base view={view} clip={clip} />
            {Object.entries(CONDUITS).map(([name, route]) => <Conduit key={name} view={view} route={route} pulse={pulses[name]} />)}
            <Teams view={view} spots={spots} />
            <DraftPage view={view} />
            <Bed view={view} cubes={cubes} cols={cols} cubeRefs={cubeRefs} slots={slots} head={head} />
            <Printer view={view} paper={paper} />
            {layout.leaders.map(({ name, points }) => (
              <g key={name} className="leader">
                <path d={toPath(points, false)} />
                <circle cx={points[points.length - 1][0]} cy={points[points.length - 1][1]} r="3" />
              </g>
            ))}
          </svg>
        )}
      </div>
      <ul className="hero-cards">
        <Card name="draft" label="Confluence draft" at={at.draft}>
          <p className="hero-card-fact hero-card-title" title={facts.title}>{facts.title.replace(/\s*\(draft\)$/i, '')}</p>
          <p className="hero-card-note">{facts.rules} rules to rehearse</p>
        </Card>
        <Card name="teams" label="Teamwork Graph" at={at.teams}>
          <p className="hero-card-fact">{facts.teams} {facts.teams === 1 ? 'team' : 'teams'}</p>
          <p className="hero-card-note">
            {facts.unknown ? `${facts.unknown} ${facts.unknown === 1 ? 'requester' : 'requesters'} unknown` : 'Every requester placed'}
          </p>
        </Card>
        <Card name="requests" label="Jira requests" at={at.requests}>
          <p className="hero-card-fact">{facts.total} requests</p>
          <p className="hero-card-note hero-keys">{facts.first ? `${facts.first} to ${facts.last}` : 'None loaded'}</p>
        </Card>
        <Card name="receipt" label="Verdict and receipt" at={at.receipt}>
          <p className="hero-card-fact">
            <motion.span aria-hidden="true">{changedText}</motion.span>
            <span className="visually-hidden">{facts.changed}</span> answers change
          </p>
          <p className="hero-card-note">{facts.undecided ? `${facts.undecided} still undecided` : 'None undecided'}</p>
        </Card>
      </ul>
      <Legend />
      {!reduced && (
        <button type="button" className="hero-pause" onClick={toggle}>
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path d={paused ? 'M2.5 1.5L10.5 6l-8 4.5Z' : 'M2.5 1.5h2.5v9H2.5ZM7 1.5h2.5v9H7Z'} />
          </svg>
          {paused ? 'Play motion' : 'Pause motion'}
        </button>
      )}
    </div>
  );
}
