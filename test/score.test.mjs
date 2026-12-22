import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreModel, nearestNote, describeScore } from '../web/src/score/scoreModel.js';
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

test('all 48 notes fit a 350px phone score', () => {
  const m = model({ width: 350 });
  assert.equal(m.width, 350);
  assert.ok(m.notes.every((n) => n.x > 0 && n.x < 350));
});

test('300 requests without a previous outcome scroll inside the score', () => {
  const many = Array.from({ length: 300 }, (_, i) => ({ id: `A-${i}`, key: `A-${i}`, previousOutcome: null }));
  const m = scoreModel({ requests: many, traces: [], width: 350 });
  assert.equal(m.notes.length, 300);
  assert.ok(m.width >= 1500);
  assert.ok(m.notes.every((n) => n.fromY === null));
});

test('nearest note picking and the text summary', () => {
  const m = model({ width: 350 });
  const target = m.notes[20];
  assert.equal(nearestNote(m.notes, target.x, target.y).id, target.id);
  assert.match(describeScore(m), /48 past requests\. 21 answers change\./);
});
