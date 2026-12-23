import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (path) => readFileSync(new URL('../web/src/' + path, import.meta.url), 'utf8');

test('Jira shows the same app as the web page, and only the web page has the site', () => {
  const app = src('App.jsx');
  const forgeBranch = app.split("if (r.mode === 'forge') {")[1].split("if (route.page === 'app')")[0];
  assert.match(forgeBranch, /<ForgeShell r=\{r\} onPrint=\{print\} onPublished=\{published\} \/>/);
  assert.doesNotMatch(forgeBranch, /<Site/);
  assert.match(src('shell/ForgeShell.jsx'), /<AppShell r=\{r\} host="forge"/);
  assert.match(app, /<AppShell\s+r=\{r\} host="web"/);
  assert.match(app, /const Site = lazy\(/);
});

test('the app has six views and every one the old shell had is reachable', () => {
  const rail = src('app/Sidebar.jsx');
  for (const label of ['Home', 'Rehearse', 'Teamwork Graph', 'Rule Check', 'Receipts & Proof', 'Jira & Setup']) {
    assert.ok(rail.includes("label: '" + label + "'"), label);
  }
  assert.match(rail, /Runs on Atlassian\. 0 external hosts\./);
  assert.match(src('app/tabs/Rehearse.jsx'), /\{action\.label\}/);
  assert.match(src('workspace/jiraNoticeModel.js'), /Publish with proof/);
  assert.match(src('app/drawers/PublishDrawer.jsx'), /Print receipt/);
  assert.match(src('app/tabs/Proof.jsx'), /PrinterUnit/);
  assert.match(src('app/graph/Audience.jsx'), /r\.assignTeam\(/);
  assert.match(src('app/setup/Requests.jsx'), /JiraTools/);
});

test('publishing waits for owner decisions, and the two ticks start empty at every opening', () => {
  const drawer = src('app/drawers/PublishDrawer.jsx');
  assert.match(drawer, /const unlocked = readable && whole\.ready && r\.status !== 'loading'/);
  assert.match(drawer, /disabled=\{!unlocked \|\| busy \|\| \(spaces !== null && !spaceId\)\}/);
  assert.match(drawer, /setAsked\(false\); setShared\(false\); setSampleOk\(false\);/);
  assert.match(drawer, /graphAudience: shared \? 'SITE' : undefined, allowSampleRehearsal: invented && sampleOk/);
});

test('team pickers are shown only to people who may set teams', () => {
  for (const file of ['app/setup/Access.jsx', 'app/graph/Audience.jsx']) {
    assert.match(src(file), /r\.mode === 'demo' \|\| r\.context\?\.canEditTeams !== false/, file);
    assert.match(src(file), /A Jira admin can set this team\./, file);
  }
});

test('the shell preview switch only works on this machine', () => {
  const bridge = src('bridge.js');
  assert.match(bridge, /host === 'localhost' \|\| host === '127\.0\.0\.1'/);
  assert.match(bridge, /get\('shell'\) === 'forge'/);
});

test('the shell palette is cool only', () => {
  const css = ['app/shell.css', 'styles/tokens.css', 'ds/ds.css'].map(src).join('\n');
  assert.match(css, /#0b1220/);
  assert.match(css, /#f8fafc/);
  assert.match(css, /#e2e8f0/);
  assert.doesNotMatch(css, /#(f59e0b|fbbf24|facc15|f97316|fb923c|fef3c7|fffbeb|fdf6e3|f5f5dc)\b/i);
  assert.match(src('app/shell.css'), /@media \(max-width: 959px\)/);
});

test('the replay model opens mid-sweep with requests answered, and rests finished', async () => {
  const { OPENING, REST, PHASES, frameAt, answeredIn, changedSteps } = await import('../web/src/hero/heroModel.js');
  assert.ok(OPENING > PHASES.sweep[0] && OPENING < PHASES.sweep[1]);
  const open = frameAt(OPENING, 48);
  assert.ok(open.sweeping);
  assert.ok(answeredIn(open) > 24 && answeredIn(open) < 48);
  const steps = changedSteps;
  assert.equal(typeof steps, 'function');
  assert.equal(answeredIn(frameAt(REST, 48)), 48);
});
