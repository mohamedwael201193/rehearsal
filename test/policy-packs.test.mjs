import test from 'node:test';
import assert from 'node:assert/strict';
import { POLICY_PACKS, getPolicyPack, applyPackGoalLinks, DEFAULT_PACK_ID } from '../src/data/policy-packs.js';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { replay, computeGraphImpact } from '../src/engine/replay-engine.js';
import { suggestFixes } from '../src/engine/smallest-fix.js';
import { createDemoBridge } from '../web/src/bridge.js';

test('all 4 Business Policy Packs ship 48 requests and compile with 0 errors and 0 warnings', () => {
  assert.equal(POLICY_PACKS.length, 4);
  assert.equal(DEFAULT_PACK_ID, 'procurement');

  for (const pack of POLICY_PACKS) {
    assert.equal(pack.requests.length, 48, `${pack.id} must have 48 requests`);
    assert.ok(pack.policies.length >= 3, `${pack.id} must have at least 3 drafts`);
    assert.equal(pack.goals.length, 4, `${pack.id} must have 4 goals`);

    const knownTeams = [...new Set(pack.requests.flatMap((r) => r.teams ?? []))].sort();
    const reqs = applyPackGoalLinks(pack.requests, pack.id, { enabled: true });

    for (const pol of pack.policies) {
      const ast = compilePolicy(pol.text, { knownTeams });
      const diags = ast.diagnostics.filter((d) => d.severity === 'error' || d.severity === 'warning');
      assert.equal(diags.length, 0, `${pack.id}/${pol.id} diagnostics: ${JSON.stringify(diags)}`);

      const res = replay({ draft: ast, requests: reqs, announcementTeam: pol.announcementTeam, spaceTeams: pack.spaceTeams.teams });
      assert.equal(res.traces.length, 48);
      assert.ok(res.summary.flipped > 0, `${pack.id}/${pol.id} must produce real flips`);

      const fixes = suggestFixes({ ast, requests: reqs, goal: 'fewer_finance', announcementTeam: pol.announcementTeam, spaceTeams: pack.spaceTeams.teams, knownTeams, limit: 3 });
      assert.ok(fixes.suggestions.length > 0, `${pack.id}/${pol.id} must produce Smallest Fix suggestions`);
    }
  }
});

test('default procurement pack preserves exact verified 21/48 flips, $40,621 affected, and 2->6->21->23 ablation', () => {
  const pack = getPolicyPack('procurement');
  const knownTeams = [...new Set(pack.requests.flatMap((r) => r.teams ?? []))].sort();
  const reqs = applyPackGoalLinks(pack.requests, 'procurement', { enabled: true });

  const q1Ast = compilePolicy(pack.policies[0].text, { knownTeams });
  const q1Res = replay({ draft: q1Ast, requests: reqs, announcementTeam: pack.policies[0].announcementTeam, spaceTeams: pack.spaceTeams.teams });
  assert.equal(q1Res.summary.flipped, 21);
  assert.equal(Math.round(q1Res.summary.flippedAmount), 40621);

  const goalPol = pack.policies.find((p) => p.id === 'goal-backed');
  const goalAst = compilePolicy(goalPol.text, { knownTeams });
  const impact = computeGraphImpact({ draft: goalAst, requests: reqs, announcementTeam: goalPol.announcementTeam, spaceTeams: pack.spaceTeams.teams });
  assert.deepEqual(impact.undecided, { full: 2, withoutTeams: 6, withoutGoals: 21, withoutGraph: 23 });
});

test('every pack Goal-backed draft exhibits genuine Teamwork Graph ablation increase', () => {
  for (const pack of POLICY_PACKS) {
    const goalPol = pack.policies.find((p) => p.id.includes('goal'));
    assert.ok(goalPol, `${pack.id} must include a goal-backed draft`);
    const knownTeams = [...new Set(pack.requests.flatMap((r) => r.teams ?? []))].sort();
    const reqs = applyPackGoalLinks(pack.requests, pack.id, { enabled: true });
    const ast = compilePolicy(goalPol.text, { knownTeams });
    const impact = computeGraphImpact({ draft: ast, requests: reqs, announcementTeam: goalPol.announcementTeam, spaceTeams: pack.spaceTeams.teams });
    assert.ok(impact.undecided.withoutGraph > impact.undecided.full + 10, `${pack.id} goal-backed draft must show strong graph ablation`);
  }
});

test('demo bridge supports pack switching and computes weekly drift dollarsAtRisk per pack', async () => {
  const bridge = createDemoBridge();
  for (const pack of POLICY_PACKS) {
    const res = await bridge.getWeeklyDrift({ packId: pack.id, text: pack.policies[0].text, announcementTeam: pack.policies[0].announcementTeam });
    assert.equal(res.ok, true);
    assert.equal(res.data.total, 7);
    assert.equal(typeof res.data.dollarsAtRisk, 'number');
    assert.ok(res.data.dollarsAtRisk >= 0);
  }
});
