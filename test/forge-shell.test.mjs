import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (path) => readFileSync(new URL('../web/src/' + path, import.meta.url), 'utf8');

test('forge mode renders the app shell, web mode keeps the landing page', () => {
  const app = src('App.jsx');
  const forgeBranch = app.split("if (r.mode === 'forge') {")[1].split('return (')[1];
  assert.match(forgeBranch, /<ForgeShell r=\{r\} dashboard=\{dashboard\} onPrint=\{print\} \/>/);
  assert.match(app, /tools=\{r\.mode !== 'forge'\}/);
  assert.match(app, /<Header onLaunch=\{toWorkspace\} \/>/);
  assert.match(app, /<Hero r=\{r\}/);
});

test('the shell has the four views and reuses the V2 components', () => {
  const shell = src('shell/ForgeShell.jsx');
  for (const label of ['Workspace', 'Teams & Graph', 'Receipt & Proof', 'Jira & Setup']) {
    assert.ok(shell.includes("label: '" + label + "'"), label);
  }
  for (const component of ['AudienceGap', 'JiraTools', 'ReceiptPrinter']) {
    assert.match(shell, new RegExp('import ' + component + ' from '), component);
  }
  assert.match(shell, /\{dashboard\}/);
  assert.match(shell, /Runs on Atlassian · 0 external hosts/);
  assert.match(shell, /Print receipt/);
  assert.match(shell, /\{action\.label\}/);
  assert.match(src('workspace/jiraNoticeModel.js'), /Publish with proof/);
  assert.match(shell, /r\.assignTeam\(/);
});

test('the shell inside Jira does not repeat the raw Jira tools above the dashboard', () => {
  const ws = src('workspace/Workspace.jsx');
  assert.match(ws, /tools = true/);
  assert.match(ws, /r\.mode === 'forge' && tools && <JiraTools r=\{r\} \/>/);
});

test('the shell preview switch only works on this machine', () => {
  const bridge = src('bridge.js');
  assert.match(bridge, /host === 'localhost' \|\| host === '127\.0\.0\.1'/);
  assert.match(bridge, /get\('shell'\) === 'forge'/);
});

test('the shell palette is cool only', () => {
  const css = src('shell/forge-shell.css');
  assert.match(css, /#0f172a/);
  assert.match(css, /#f4f6f9/);
  assert.match(css, /#e2e8f0/);
  assert.doesNotMatch(css, /#(f59e0b|fbbf24|facc15|f97316|fb923c|fef3c7|fffbeb|fdf6e3|f5f5dc)\b/i);
  assert.match(css, /@media \(max-width: 899px\)/);
});

test('the replay machine opens mid-sweep with cubes answered, and rests finished for reduced motion', async () => {
  const { OPENING, REST, PHASES, frameAt, answeredIn, changedSteps } = await import('../web/src/hero/heroModel.js');
  assert.ok(OPENING > PHASES.sweep[0] && OPENING < PHASES.sweep[1]);
  const open = frameAt(OPENING, 48);
  assert.ok(open.sweeping);
  assert.ok(answeredIn(open) > 24 && answeredIn(open) < 48);
  const steps = changedSteps;
  assert.equal(typeof steps, 'function');
  assert.equal(answeredIn(frameAt(REST, 48)), 48);
  const machine = src('hero/ReplayMachine.jsx');
  assert.match(machine, /useRef\(reduced \? REST : OPENING\)/);
});
