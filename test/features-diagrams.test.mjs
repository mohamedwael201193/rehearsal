import test from 'node:test';
import assert from 'node:assert/strict';
import { audienceDiagram, audienceLayout, compilerDiagram, initials, spoke } from '../web/src/features/diagramModel.js';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { replay } from '../src/engine/replay-engine.js';
import { Q4_FINANCE_LEDGER, SAMPLE_POLICIES } from '../src/data/q4-finance-ledger.js';

const run = (text, announcementTeam = 'Operations') => {
  const ast = compilePolicy(text, { knownTeams: ['Marketing', 'Operations', 'Support'] });
  return { ast, result: replay({ draft: ast, requests: Q4_FINANCE_LEDGER, announcementTeam }) };
};

test('the compiler diagram cuts a sentence at the compiler spans', () => {
  const { ast, result } = run(SAMPLE_POLICIES[0].text);
  const model = compilerDiagram(ast, result);
  assert.equal(model.sentence, 'Marketing requests under $2,000 from approved vendors are auto-approved.');
  assert.deepEqual(model.parts.map((p) => [p.field, p.value]), [
    ['Team', 'Marketing'], ['Amount', 'Under $2,000'], ['Vendor', 'Approved'], ['Answer', 'Auto-approved'],
  ]);
  for (const part of model.parts) assert.equal(ast.source.slice(part.start, part.end), part.text);
  // FIN-101 and FIN-125 are Marketing, under $2,000, approved; FIN-119 is too large.
  assert.equal(model.decidedCount, 2);
  assert.equal(model.decided.length, 48);
  assert.equal(model.flagged, null);
});

test('an unread sentence is reported, and a draft with none read has no diagram', () => {
  const some = run('Gift cards are always refused. Be sensible.');
  assert.equal(compilerDiagram(some.ast, some.result).flagged, 'Be sensible.');
  const none = run('Be sensible.');
  assert.equal(compilerDiagram(none.ast, none.result), null);
});

test('the audience diagram keeps reached, missed and unchecked people apart', () => {
  const { result } = run(SAMPLE_POLICIES[0].text);
  const model = audienceDiagram(result.audienceGap);
  assert.equal(model.covered.length, result.audienceGap.covered.length);
  assert.equal(model.missing.length, result.audienceGap.missing.length);
  assert.equal(model.unknown.length, 3);
  for (const width of [300, 520]) {
    const layout = audienceLayout(model, width);
    assert.equal(layout.people.length + layout.hidden, model.covered.length + model.missing.length + model.unknown.length);
    for (const person of layout.people) {
      const radius = Math.hypot(person.x - layout.centre, person.y - layout.centre);
      assert.equal(radius < layout.reach, person.kind === 'covered', person.name);
      assert.ok(person.x - layout.node >= 0 && person.x + layout.node <= layout.size);
      // A missed person's line has a gap in it.
      assert.equal(spoke(layout, person).length, person.kind === 'covered' ? 1 : 2);
    }
  }
});

test('no announcement team draws nobody, and initials cope with odd names', () => {
  const { result } = run(SAMPLE_POLICIES[0].text, null);
  assert.deepEqual(audienceDiagram(result.audienceGap).missing, []);
  assert.equal(initials('Ana de la Cruz'), 'AC');
  assert.equal(initials(''), '?');
});
