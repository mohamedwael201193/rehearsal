import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const manifest = readFileSync(resolve(root, 'manifest.yml'), 'utf8');

test('app id and runtime are unchanged', () => {
  assert.match(manifest, /id: ari:cloud:ecosystem::app\/61cb3d9c-49e4-4072-8f75-c5c442b275e7\s/);
  assert.match(manifest, /name: nodejs24\.x/);
});

test('scopes are exactly the agreed set', () => {
  const block = manifest.split('  scopes:\n')[1].split('\napp:')[0];
  assert.deepEqual(block.split('\n').map((l) => l.trim().replace(/^- /, '')).filter(Boolean), [
    'storage:app', 'read:jira-work', 'write:jira-work', 'read:jira-user',
    'read:graph:user:atlassian', 'read:graph:team:atlassian', 'read:graph:issue:jira',
    'read:graph:goal:atlassian', 'read:graph:goal-update:atlassian', 'read:graph:space:confluence',
    'read:page:confluence', 'write:page:confluence', 'read:space:confluence'
  ]);
});

test('no external permissions and no llm module', () => {
  assert.doesNotMatch(manifest, /external:|^\s*llm:|remotes:/m);
});

test('all three page modules exist and every resource path does too', () => {
  for (const module of ['jira:globalPage', 'jira:issueContext', 'confluence:globalPage', 'confluence:contentBylineItem', 'trigger']) {
    assert.ok(manifest.includes(`  ${module}:\n`), module);
  }
  assert.ok(manifest.includes('key: rehearsal-page'));
  for (const [, path] of manifest.matchAll(/^\s*path: (\S+)/gm)) {
    if (existsSync(resolve(root, path, 'index.html'))) continue;
    // A build output may be absent before building, but only if it is ignored and the build writes there.
    assert.ok(readFileSync(resolve(root, '.gitignore'), 'utf8').split('\n').includes(`${path}/`), path);
    assert.ok(readFileSync(resolve(root, 'web/vite.config.js'), 'utf8').includes(`path('../${path}')`), path);
  }
});

test('no probe module or model-call code ships', () => {
  assert.doesNotMatch(manifest, /probe|llm/i);
  const seen = new Set();
  const walk = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const source = readFileSync(file, 'utf8');
    for (const [, spec] of source.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"](\.[^'"]+)['"]/g)) {
      walk(resolve(dirname(file), spec));
    }
  };
  walk(resolve(root, 'src/index.js'));
  assert.ok(seen.size > 8);
  assert.ok(![...seen].some((f) => /llm|probe/i.test(f.slice(root.length))));
  for (const file of seen) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /chat\/completions|\/v1\/messages|@forge\/llm|api\.fetch\(/, file);
  }
  assert.ok(!existsSync(resolve(root, 'src/llm-parser.js')));
});

const moduleBlock = (name) => manifest.split(`\n  ${name}:\n`)[1].split(/\n(?=  \S|\S)/)[0];
const ACTIONS = ['rehearse-policy-draft', 'check-issue-policy', 'ablate-teamwork-graph', 'weekly-drift-check'];

test('the Rovo agent offers exactly the four actions and forbids invented numbers', () => {
  const agent = moduleBlock('rovo:agent');
  assert.match(agent, /key: rehearsal-policy-agent\n/);
  assert.ok(agent.match(/name: (.+)/)[1].length <= 30);
  assert.deepEqual(agent.split('      actions:\n')[1].trim().split('\n').map((l) => l.trim().slice(2)), ACTIONS);
  for (const rule of [/Never invent/, /Quote action results/, /say "undecided"/]) assert.match(agent, rule);
  const starters = agent.split('      conversationStarters:\n')[1].split('      actions:')[0].trim().split('\n');
  for (const line of starters) assert.ok(line.trim().replace(/^- "?|"$/g, '').length <= 85, line);
});

test('every action is read-only and wired to an exported function', () => {
  const actions = moduleBlock('action');
  assert.deepEqual([...actions.matchAll(/^    - key: (\S+)/gm)].map((m) => m[1]), ACTIONS);
  assert.equal(actions.match(/actionVerb: GET\n/g).length, 4);
  const index = readFileSync(resolve(root, 'src/index.js'), 'utf8');
  for (const [, fn] of actions.matchAll(/^      function: (\S+)/gm)) {
    assert.ok(manifest.includes(`    - key: ${fn}\n      handler: index.${fn}\n`), fn);
    assert.ok(index.includes(`export const ${fn} =`), fn);
  }
});

test('graph scopes cover goal updates and nothing asks for Jira projects', () => {
  assert.ok(manifest.includes('- read:graph:goal-update:atlassian\n'));
  assert.ok(!manifest.includes('read:graph:project:jira'));
  const handlers = readFileSync(resolve(root, 'src/forge/handlers.js'), 'utf8');
  assert.deepEqual([...handlers.matchAll(/const spaceAri = `ari:cloud:(\w+):/g)].map((m) => m[1]), ['confluence']);
});
