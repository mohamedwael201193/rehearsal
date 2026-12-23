import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { externalHosts, parseAttacks, parseTests, parseVerify } from '../scripts/proof.mjs';

const tap = (tests, pass, fail = 0, cancelled = 0) => `ok 1 - a\n# tests ${tests}\n# suites 0\n# pass ${pass}\n# fail ${fail}\n# cancelled ${cancelled}\n`;

test('test figures are read only from a run where all passed', () => {
  assert.deepEqual(parseTests(tap(7, 7), 0), { passed: 7, total: 7 });
  assert.throws(() => parseTests(tap(7, 6, 1), 1));
  assert.throws(() => parseTests(tap(7, 6), 0), 'a skipped test did not pass');
  assert.throws(() => parseTests(tap(7, 7, 0, 1), 0));
  assert.throws(() => parseTests(tap(7, 7), 1));
  assert.throws(() => parseTests(tap(0, 0), 0));
  assert.throws(() => parseTests('', 0));
});

test('verifier figures come from its PASS and FAIL lines', () => {
  assert.deepEqual(parseVerify('label\nPASS  a\nPASS  b\nAll checks passed\n', 0), { passed: 2, total: 2 });
  assert.throws(() => parseVerify('PASS  a\nFAIL  b\n', 1));
  assert.throws(() => parseVerify('PASS  a\n', 1));
  assert.throws(() => parseVerify('', 0));
});

test('attack figures come only from a run where everything held', () => {
  const line = (a, b = 40, honest = 6, removals = 37) => `x\n${a} of ${b} attacks blocked. ${honest} of 6 honest requests allowed. ${removals} of 37 check removals let their attack through.\n`;
  assert.deepEqual(parseAttacks(line(40), 0), { blocked: 40, total: 40, honest: 6, removals: 37 });
  for (const bad of [line(39), line(40, 40, 5), line(40, 40, 6, 36), line(0, 0), '']) assert.throws(() => parseAttacks(bad, 0));
  assert.throws(() => parseAttacks(line(40), 1));
});

test('external hosts are the distinct entries under permissions.external', () => {
  const manifest = [
    'permissions:',
    '  scopes:',
    '    - storage:app',
    '  external:',
    '    fetch:',
    '      backend:',
    "        - 'api.example.com' # comment",
    "        - address: '*.example.org'",
    '          category: analytics',
    '        - category: analytics',
    "          address: 'second.example.net'",
    '      client:',
    '      - api.example.com',
    '    images: [img.example.com]',
    '  content:',
    '    styles:',
    "      - 'unsafe-inline'",
    'app:',
    '  id: x',
  ].join('\n');
  assert.equal(externalHosts(manifest), 4);
  assert.equal(externalHosts('permissions:\n  scopes:\n    - storage:app\n'), 0);
  assert.throws(() => externalHosts('permissions:\n  external:\n    fetch: something\n'));
});

test('the real manifest declares no external host', () => {
  assert.equal(externalHosts(readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8')), 0);
});
