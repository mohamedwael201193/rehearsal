/*
  The one isometric kernel. Ground axes: +x runs down and to the right, +y down and to
  the left, +z straight up.   screen x = (x - y) * cos30,  screen y = (x + y) * sin30 - z
  A view adds a scale and an origin in pixels. Light comes from the top left, so of the two
  side faces a viewer sees, the +y one (left) is lit more than the +x one (right).
*/
export const COS30 = Math.sqrt(3) / 2;
export const SIN30 = 0.5;

const UNIT = { scale: 1, ox: 0, oy: 0 };
const round = (n) => Math.round(n * 100) / 100 || 0;

export function project(x, y, z = 0, view = UNIT) {
  return [
    view.ox + view.scale * (x - y) * COS30,
    view.oy + view.scale * ((x + y) * SIN30 - z),
  ];
}

/* Screen points to path data. */
export function toPath(points, closed = true) {
  const body = points.map(([x, y], i) => `${i ? 'L' : 'M'}${round(x)} ${round(y)}`).join('');
  return closed ? `${body}Z` : body;
}

/* A path through ground points [x, y, z]. */
export const trace = (view, points, closed = true) => toPath(points.map(([x, y, z = 0]) => project(x, y, z, view)), closed);

/* The three faces of a box a viewer can see, plus its bright edges. */
export function box(view, { x, y, z = 0, w, d, h }) {
  const [x1, y1, z1] = [x + w, y + d, z + h];
  return {
    top: trace(view, [[x, y, z1], [x1, y, z1], [x1, y1, z1], [x, y1, z1]]),
    left: trace(view, [[x, y1, z1], [x1, y1, z1], [x1, y1, z], [x, y1, z]]),
    right: trace(view, [[x1, y, z1], [x1, y1, z1], [x1, y1, z], [x1, y, z]]),
    edge: trace(view, [[x, y1, z1], [x, y, z1], [x1, y, z1]], false)
      + trace(view, [[x, y1, z1], [x1, y1, z1], [x1, y, z1]], false),
    corner: trace(view, [[x1, y1, z1], [x1, y1, z]], false),
    /* The three edges hidden behind the faces, for wireframes. */
    hidden: trace(view, [[x, y, z], [x, y, z1]], false)
      + trace(view, [[x, y, z], [x1, y, z]], false)
      + trace(view, [[x, y, z], [x, y1, z]], false),
  };
}

/*
  A right prism over a ground polygon listed with rising angle (x to y). Only the sides
  that face the viewer are returned, far ones first. `lit` marks faces turned to +y.
*/
export function prism(view, polygon, z0, z1) {
  const sides = [];
  polygon.forEach(([ax, ay], i) => {
    const [bx, by] = polygon[(i + 1) % polygon.length];
    const nx = by - ay;
    const ny = ax - bx;
    if (nx + ny <= 1e-9) return;
    sides.push({
      lit: ny > nx,
      depth: (ax + bx + ay + by) / 2,
      d: trace(view, [[ax, ay, z1], [bx, by, z1], [bx, by, z0], [ax, ay, z0]]),
    });
  });
  sides.sort((a, b) => a.depth - b.depth);
  return { top: trace(view, polygon.map(([x, y]) => [x, y, z1])), sides };
}

/* A circle lying on a level plane projects to an upright ellipse with these radii. */
export function ellipseRadii(view, r) {
  return [view.scale * r * Math.SQRT2 * COS30, view.scale * r * Math.SQRT2 * SIN30];
}

/* A solid disc: its curved wall and its top. */
export function cylinder(view, { x, y, z = 0, r, h }) {
  const [rx, ry] = ellipseRadii(view, r);
  const [cx, cy] = project(x, y, z + h, view);
  const depth = view.scale * h;
  const arc = `A${round(rx)} ${round(ry)} 0 0`;
  return {
    wall: `M${round(cx - rx)} ${round(cy)}v${round(depth)}${arc} 0 ${round(cx + rx)} ${round(cy + depth)}v${round(-depth)}Z`,
    top: `M${round(cx - rx)} ${round(cy)}${arc} 1 ${round(cx + rx)} ${round(cy)}${arc} 1 ${round(cx - rx)} ${round(cy)}Z`,
    cx, cy, rx, ry,
  };
}

/* Painter's order: far to near by x + y, then bottom to top. */
export function paintOrder(items) {
  return [...items].sort((a, b) => (a.x + a.y) - (b.x + b.y) || (a.z ?? 0) - (b.z ?? 0));
}

const span = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

export function polylineLength(points) {
  return points.reduce((sum, p, i) => (i ? sum + span(points[i - 1], p) : 0), 0);
}

/* The part of a ground polyline between two distances along it, as ground points. */
export function slicePolyline(points, from, to) {
  const out = [];
  let start = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const length = span(a, b);
    const lo = Math.max(from, start);
    const hi = Math.min(to, start + length);
    if (length > 0 && hi > lo) {
      const at = (s) => {
        const t = (s - start) / length;
        return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      };
      if (!out.length) out.push(at(lo));
      out.push(at(hi));
    }
    start += length;
  }
  return out;
}
