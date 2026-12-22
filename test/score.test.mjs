import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreModel, nearestNote, describeScore, followScroll } from '../web/src/score/scoreModel.js';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { replay } from '../src/engine/replay-engine.js';
import { Q4_FINANCE_LEDGER as requests, SAMPLE_POLICIES } from '../src/data/q4-finance-ledger.js';

const teams = [...new Set(requests.flatMap((r) => r.teams ?? []))];
const { traces } = replay({ draft: compilePolicy(SAMPLE_POLICIES[0].text, { knownTeams: teams }), requests });
const model = (extra = {}) => scoreModel({ requests, traces, width: 1100, ...extra });
const count = (m) => Object.fromEntries(m.lines.map((l) => [l.verdict, l.count]));

test('lines are in order and notes sit on them, left to right by key', () => {
  const m = model();
  assert.deepEqual(m.lines.map((l) => l.label), ['Refused', 'VP', 'Finance', 'Approved', 'Undecided']);
  assert.equal(m.notes.length, 48);
  m.notes.forEach((n, i) => {
    assert.equal(n.y, m.lines.find((l) => l.verdict === n.line).y);
    if (i) assert.ok(n.x > m.notes[i - 1].x && n.key > m.notes[i - 1].key);
  });
});

test('direction has its own shape and changed notes keep their old line', () => {
  const shapes = { LOOSENED: 'circle', TIGHTENED: 'diamond', NEWLY_BLOCKED: 'square', UNDECIDED: 'question', UNCHANGED: 'dot' };
  for (const n of model().notes) {
    assert.equal(n.shape, shapes[n.direction]);
    assert.equal(n.fromY !== null, n.changed);
  }
});

test('counts match the replay', () => {
  assert.deepEqual(count(model()), { REFUSED: 5, NEEDS_VP: 9, NEEDS_FINANCE: 17, AUTO_APPROVED: 14, UNDECIDED: 3 });
});

test('playhead 0, fractional, full and back again', () => {
  const start = model({ playhead: 0 });
  assert.ok(start.notes.every((n) => !n.changed && n.line === n.previous));
  const part = model({ playhead: 10.5 });
  assert.equal(part.notes.filter((n) => n.answered).length, 11);
  assert.ok(part.notes.slice(11).every((n) => n.line === n.previous));
  assert.ok(part.playheadX > part.notes[9].x && part.playheadX < part.notes[11].x);
  assert.deepEqual(model({ playhead: 48 }), model());
  assert.deepEqual(model({ playhead: 10.5 }), part);
});

test('phone widths keep a fixed name column outside a scrolling plot of 14px slots', () => {
  for (const width of [278, 310, 350, 390, 519, 599]) {
    const m = model({ width });
    assert.equal(m.labelWidth, 92);
    assert.equal(m.viewWidth, width - 92);
    assert.equal(m.slot, 14);
    assert.equal(m.width, Math.max(width - 92, 8 * 2 + 14 * 48));
    // Every note and stem is in plot coordinates, clear of the plot's own left edge.
    for (const n of m.notes) assert.ok(n.x - m.size * 0.95 >= 0 && n.x + m.size * 0.95 <= m.width, `${n.key} at ${width}`);
    for (let i = 1; i < m.notes.length; i += 1) assert.ok(m.notes[i].x - m.notes[i - 1].x >= m.size * 1.2);
  }
});

test('a wide score fits every request beside its names', () => {
  const m = model({ width: 700 });
  assert.equal(m.labelWidth, 128);
  assert.equal(m.width, m.viewWidth);
});

test('the plot follows a point only when it leaves view, within its own range', () => {
  assert.equal(followScroll(100, 0, 258, 688), null);
  assert.equal(followScroll(400, 0, 258, 688), 271);
  assert.equal(followScroll(685, 0, 258, 688), 430);
  assert.equal(followScroll(8, 430, 258, 688), 0);
  assert.equal(followScroll(400, 0, 700, 700), null);
});

test('300 requests without a previous outcome scroll inside the score', () => {
  const many = Array.from({ length: 300 }, (_, i) => ({ id: `A-${i}`, key: `A-${i}`, previousOutcome: null }));
  const m = scoreModel({ requests: many, traces: [], width: 350 });
  assert.equal(m.notes.length, 300);
  assert.ok(m.width >= 4200);
  assert.ok(m.notes.every((n) => n.fromY === null));
});

test('nearest note picking and the text summary', () => {
  const m = model({ width: 350 });
  const target = m.notes[20];
  assert.equal(nearestNote(m.notes, target.x, target.y).id, target.id);
  assert.match(describeScore(m), /48 past requests\. 21 answers change\./);
});
