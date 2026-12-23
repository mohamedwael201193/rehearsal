import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TAB_IDS, appHref, parseRoute } from '../web/src/route.js';
import { withoutGoalHealth } from '../web/src/rehearsalModel.js';
import { INSTALL_URL } from '../web/src/links.js';

const root = fileURLToPath(new URL('../web/src/', import.meta.url));
const walk = (dir) => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));
const src = (path) => readFileSync(join(root, path), 'utf8');

test('the root is the site; the hash and the path both open the app', () => {
  assert.deepEqual(parseRoute({ pathname: '/', hash: '' }), { page: 'site', tab: null });
  assert.deepEqual(parseRoute({ pathname: '/', hash: '#proof' }), { page: 'site', tab: null });
  assert.deepEqual(parseRoute({ pathname: '/', hash: '#/app' }), { page: 'app', tab: 'home' });
  assert.deepEqual(parseRoute({ pathname: '/app', hash: '' }), { page: 'app', tab: 'home' });
  assert.deepEqual(parseRoute({ pathname: '/app/graph', hash: '' }), { page: 'app', tab: 'graph' });
  assert.deepEqual(parseRoute({ pathname: '/app/graph', hash: '#/app/proof' }), { page: 'app', tab: 'proof' });
  assert.deepEqual(parseRoute({ pathname: '/', hash: '#/app/nothing' }), { page: 'app', tab: 'home' });
  for (const id of TAB_IDS) assert.equal(parseRoute({ pathname: '/', hash: appHref(id).slice(1) }).tab, id);
});

test('the site never contains the app', () => {
  for (const file of walk(join(root, 'site')).filter((f) => /\.jsx?$/.test(f))) {
    const text = readFileSync(file, 'utf8');
    assert.doesNotMatch(text, /AppShell|app\/tabs|Workspace\.jsx|<Workspace/, file);
  }
  const page = src('App.jsx');
  assert.match(page.slice(page.lastIndexOf('return (\n    <Suspense')), /^return \(\n    <Suspense[^]*?<Site r=\{r\}/);
});

test('no native select is written anywhere in the web sources', () => {
  for (const file of walk(root).filter((f) => /\.jsx$/.test(f))) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /<select[\s>]/, file);
  }
});

test('the install link on the page is the one in the README', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.ok(readme.includes(`(${INSTALL_URL})`));
});

test('goal health switched off keeps the links, forgets their state, and is never published', () => {
  const requests = [{ id: 'a', goalLinked: true, goals: [{ key: 'G', state: 'ON_TRACK' }] }, { id: 'b', goals: null }];
  assert.equal(withoutGoalHealth(requests, false), requests);
  assert.deepEqual(withoutGoalHealth(requests), [
    { id: 'a', goalLinked: true, goals: [{ key: 'G', state: null }] }, { id: 'b', goals: [] }]);
  const hook = src('useRehearsal.js');
  assert.ok(hook.indexOf('if (disabledEdges.health)') > 0 && hook.indexOf('if (disabledEdges.health)') < hook.indexOf('bridge.publishToConfluence('));
});
