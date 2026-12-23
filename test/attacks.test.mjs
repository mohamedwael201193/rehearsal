// The same attack suite as `npm run attacks`, so a gate change that lets one through fails the build.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { ATTACKS, HONEST, MUTATIONS, attackList, runAttacks, runHonest, runMutations } from '../scripts/attacks.mjs';
import { loadApp } from './gate-lab.mjs';

const app = await loadApp(fileURLToPath(new URL('../src', import.meta.url)));

test('every attack on the gate is blocked', async () => {
  for (const { name, stopped } of await runAttacks(app)) assert.equal(stopped, true, name);
});
test('honest requests still pass', async () => {
  for (const { name, passed } of await runHonest(app)) assert.equal(passed, true, name);
});
test('taking out a check lets its attack through and breaks nothing else', async () => {
  for (const m of await runMutations()) assert.deepEqual([m.gotThrough, m.honest], [true, true], `${m.check}: ${m.attack}`);
});
test('attack names are unique and every group is covered by a check removal', () => {
  const names = attackList().map(([name]) => name);
  assert.equal(new Set(names).size, names.length);
  const proven = new Set(MUTATIONS.map((m) => m[1]));
  for (const [group, attacks] of Object.entries(ATTACKS)) assert.ok(Object.keys(attacks).some((n) => proven.has(n)), group);
  assert.ok(Object.keys(HONEST).length >= 6);
});
