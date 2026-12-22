import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  box, cylinder, ellipseRadii, paintOrder, polylineLength, prism, project, slicePolyline, toPath, COS30,
} from '../web/src/hero/iso.js';
import {
  BASE, BED, CARD_HEIGHT, CONDUITS, HEIGHT, LOOP, PAGE, PHASES, PLATE, PRINTER, REST,
  answeredIn, cellOf, changedSteps, cubesOf, factsOf, frameAt, kindOf, layoutStage, teamSpots,
} from '../web/src/hero/heroModel.js';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { replay } from '../src/engine/replay-engine.js';
import { Q4_FINANCE_LEDGER as requests, SAMPLE_POLICIES } from '../src/data/q4-finance-ledger.js';

const teams = [...new Set(requests.flatMap((q) => q.teams ?? []))];
const run = (policy) => {
  const ast = compilePolicy(policy.text, { knownTeams: teams });
  return { ast, requests, title: policy.title, result: replay({ draft: ast, requests }) };
};
const r = run(SAMPLE_POLICIES[0]);

test('the projection is true isometric', () => {
  assert.deepEqual(project(1, 0, 0), [COS30, 0.5]);
  assert.deepEqual(project(0, 1, 0), [-COS30, 0.5]);
  assert.deepEqual(project(0, 0, 1), [0, -1]);
  assert.deepEqual(project(1, 1, 1, { scale: 10, ox: 5, oy: 7 }), [5, 7]);
  // All three ground and height units have the same length on screen.
  for (const p of [project(1, 0), project(0, 1), project(0, 0, 1)]) assert.ok(Math.abs(Math.hypot(...p) - 1) < 1e-9);
  assert.equal(toPath([[0, 0], [1.005, 2], [3, 4]]), 'M0 0L1 2L3 4Z');
});

test('solids have three faces and a prism shows only the sides facing the viewer', () => {
  const view = { scale: 10, ox: 0, oy: 0 };
  const faces = box(view, { x: 0, y: 0, w: 1, d: 1, h: 1 });
  for (const name of ['top', 'left', 'right', 'edge']) assert.ok(faces[name].startsWith('M'), name);
  const square = prism(view, [[0, 0], [2, 0], [2, 2], [0, 2]], 0, 1);
  assert.equal(square.sides.length, 2);
  assert.deepEqual(square.sides.map((s) => s.lit).sort(), [false, true]);
  const base = prism(view, BASE, -0.4, 0);
  assert.ok(base.sides.length >= 4);
  assert.ok(base.sides.every((s, i, all) => !i || s.depth >= all[i - 1].depth));
});

test('discs, painter order and polyline slices', () => {
  const view = { scale: 100, ox: 0, oy: 0 };
  const [rx, ry] = ellipseRadii(view, 1);
  assert.ok(Math.abs(rx / ry - Math.sqrt(3)) < 1e-9);
  assert.ok(cylinder(view, { x: 0, y: 0, r: 0.4, h: 0.2 }).wall.endsWith('Z'));
  assert.deepEqual(paintOrder([{ x: 2, y: 2 }, { x: 0, y: 0, z: 1 }, { x: 0, y: 0 }]).map((i) => `${i.x}${i.z ?? 0}`), ['00', '01', '20']);
  const route = [[0, 0], [2, 0], [2, 2]];
  assert.equal(polylineLength(route), 4);
  assert.deepEqual(slicePolyline(route, 1, 3), [[1, 0], [2, 0], [2, 1]]);
  assert.deepEqual(slicePolyline(route, -1, 0.5), [[0, 0], [0.5, 0]]);
  assert.deepEqual(slicePolyline(route, 4.5, 5), []);
});

test('the bed holds 48 cubes in request order, one column at a time', () => {
  const cubes = cubesOf(r.result, [...requests].reverse());
  assert.equal(cubes.length, BED.cols * BED.rows);
  cubes.forEach((c, i) => {
    assert.equal(c.index, i);
    assert.deepEqual({ col: c.col, row: c.row }, cellOf(i));
    if (i) assert.ok(c.key > cubes[i - 1].key && c.col >= cubes[i - 1].col);
  });
  assert.equal(new Set(cubes.map((c) => `${c.col}.${c.row}`)).size, 48);
});

test('every cube takes its real answer, for each sample draft', () => {
  for (const policy of SAMPLE_POLICIES) {
    const { result } = run(policy);
    const count = {};
    for (const c of cubesOf(result, requests)) count[c.kind] = (count[c.kind] ?? 0) + 1;
    const d = result.summary.byDirection;
    assert.equal(count.loosened ?? 0, d.LOOSENED.count);
    assert.equal(count.tightened ?? 0, d.TIGHTENED.count);
    assert.equal(count.refused ?? 0, d.NEWLY_BLOCKED.count);
    assert.equal(count.undecided ?? 0, result.summary.undecided);
  }
  assert.equal(kindOf(undefined), 'undecided');
  assert.ok(HEIGHT.loosened > HEIGHT.unchanged && HEIGHT.tightened > HEIGHT.unchanged && HEIGHT.refused < HEIGHT.unchanged);
});

test('card facts and the running count follow the replay', () => {
  const facts = factsOf(r);
  assert.equal(facts.total, 48);
  assert.equal(facts.first, 'FIN-101');
  assert.equal(facts.last, 'FIN-148');
  assert.equal(facts.teams, teams.length);
  assert.equal(facts.unknown, new Set(requests.filter((q) => !q.teams?.length).map((q) => q.requester.accountId)).size);
  assert.equal(facts.changed, r.result.summary.flipped);
  assert.equal(facts.undecided, r.result.summary.undecided);
  const steps = changedSteps(r.result, requests);
  assert.equal(steps.length, 49);
  assert.equal(steps[0], 0);
  assert.equal(steps[48], facts.changed);
  assert.ok(steps.every((n, i) => !i || n === steps[i - 1] || n === steps[i - 1] + 1));
});

test('the loop rests finished and runs in causal order with a three second hold', () => {
  const rest = frameAt(REST, 48);
  assert.equal(answeredIn(rest), 48);
  assert.equal(rest.paper, 1);
  assert.equal(rest.sweeping, false);
  assert.deepEqual(rest.pulses, { draft: null, teams: null, send: null });
  assert.equal(LOOP - REST, 3);
  assert.ok(PHASES.draft[0] < PHASES.teams[0] && PHASES.teams[0] < PHASES.sweep[0] + 0.1);
  assert.ok(PHASES.teams[1] <= PHASES.sweep[0] + 0.1 && PHASES.sweep[1] <= PHASES.send[0] && PHASES.send[0] < PHASES.print[0]);
  let last = 0;
  for (let t = PHASES.sweep[0]; t <= PHASES.sweep[1]; t += 0.05) {
    const { playhead } = frameAt(t, 48);
    assert.ok(playhead >= last);
    last = playhead;
  }
  assert.equal(answeredIn(frameAt(1, 48)), 0);
  assert.deepEqual(frameAt(REST + LOOP, 48), rest);
});

test('one disc per team, and an open one only for an unknown team', () => {
  const spots = teamSpots(6, 2);
  assert.equal(spots.length, 7);
  assert.equal(spots.filter((s) => s.open).length, 1);
  assert.equal(teamSpots(6, 0).filter((s) => s.open).length, 0);
  for (const [i, a] of spots.entries()) {
    for (const b of spots.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 0.8);
  }
});

/* Screen bounds of a ground block, for checking that cards stay off the drawing. */
function bounds(view, { x, y, w, d }, z0, z1) {
  const points = [[x, y], [x + w, y], [x, y + d], [x + w, y + d]]
    .flatMap(([px, py]) => [project(px, py, z0, view), project(px, py, z1, view)]);
  return points;
}
const inside = ([px, py], card) => px > card.x && px < card.x + card.w && py > card.y && py < card.y + CARD_HEIGHT;

test('wide stages fit the machine and keep the cards off the stations', () => {
  for (const [w, h] of [[626, 696], [670, 760], [740, 660], [600, 620], [1000, 660]]) {
    const { compact, view, cards, leaders, width } = layoutStage(w, h);
    assert.equal(compact, false);
    for (const [x, y] of BASE) {
      const [sx, sy] = project(x, y, 0, view);
      assert.ok(sx >= 0 && sx <= width && sy >= 0 && sy <= h, `${w}x${h}`);
    }
    const solids = [
      ...bounds(view, PAGE, 0, PAGE.h + 0.1), ...bounds(view, PLATE, 0, HEIGHT.unchanged),
      ...bounds(view, PRINTER, 0, PRINTER.h), ...CONDUITS.draft.map(([x, y]) => project(x, y, 0, view)),
    ];
    for (const [name, card] of Object.entries(cards)) {
      assert.ok(card.x >= 0 && card.x + card.w <= w && card.y + CARD_HEIGHT <= h, `${name} leaves ${w}x${h}`);
      assert.ok(solids.every((p) => !inside(p, card)), `${name} covers a station at ${w}x${h}`);
    }
    assert.equal(leaders.length, 4);
  }
});

test('narrow stages draw the machine alone', () => {
  const layout = layoutStage(350, 336);
  assert.equal(layout.compact, true);
  assert.equal(layout.cards, null);
  assert.ok(layout.view.scale > 18);
});
