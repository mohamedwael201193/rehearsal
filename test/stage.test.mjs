import test from 'node:test';
import assert from 'node:assert/strict';
import { platformFigure, stageFigures, ticks } from '../web/src/stage/stageModel.js';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { replay } from '../src/engine/replay-engine.js';
import { Q4_FINANCE_LEDGER, SAMPLE_POLICIES } from '../src/data/q4-finance-ledger.js';

const run = (text, announcementTeam, requests = Q4_FINANCE_LEDGER) => replay({
  draft: compilePolicy(text, { knownTeams: ['Marketing', 'Operations', 'Support'] }), requests, announcementTeam,
});

test('figures for the first sample draft', () => {
  const result = run(SAMPLE_POLICIES[0].text, 'Operations');
  const f = stageFigures(result, Q4_FINANCE_LEDGER);
  assert.equal(f.changed, 21);
  assert.equal(f.total, 48);
  assert.equal(f.dollars, result.summary.flippedAmount);
  assert.equal(f.allDollars, Q4_FINANCE_LEDGER.reduce((s, r) => s + Math.round(r.amount * 100), 0) / 100);
  assert.deepEqual(f.counts.map((c) => c.count), [10, 6, 5, 3, 24]);
  assert.equal(f.audience.missed, result.audienceGap.missing.length);
  assert.equal(f.audience.unchecked, 3);
});

test('ticks follow request order whatever order the requests arrive in', () => {
  const reversed = [...Q4_FINANCE_LEDGER].reverse();
  const list = ticks(run(SAMPLE_POLICIES[0].text, 'Operations', reversed), reversed);
  assert.equal(list.length, 48);
  assert.equal(list[0].key, 'FIN-101');
  assert.equal(list[47].key, 'FIN-148');
  assert.equal(list[0].kind, 'loosened');
});

test('nobody missed is never claimed when nobody could be checked', () => {
  const unknown = Q4_FINANCE_LEDGER.map((r) => ({ ...r, teams: null }));
  const f = stageFigures(run('Everything goes to VP.', 'Operations', unknown), unknown);
  assert.equal(f.audience.missed, null);
  assert.ok(f.audience.unchecked > 0);
  assert.equal(stageFigures(run('Everything goes to VP.', null), Q4_FINANCE_LEDGER).audience.missed, null);
});

test('eligibility is only shown once the build record confirms it', () => {
  assert.equal(platformFigure({ runsOnAtlassian: true, externalHosts: 0 }).value, 'Eligible');
  assert.deepEqual(platformFigure({ runsOnAtlassian: null, externalHosts: 0 }), {
    value: 'Forge', label: 'Hosted on Atlassian Forge, no external hosts declared', source: 'Read from manifest.yml',
  });
  assert.equal(platformFigure({ runsOnAtlassian: null, externalHosts: 2 }).label, 'Hosted on Atlassian Forge');
});
