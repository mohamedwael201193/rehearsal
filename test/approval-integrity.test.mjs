// An approval covers what it was given for, a withdrawal stays withdrawn, and invented requests do not put a rule in force.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { contentDigest, createJiraAdapter, substance } from '../src/forge/jira-adapter.js';
import { createStorage } from '../src/forge/storage.js';
import { onlyInvented } from '../src/forge/sample-data.js';
import { publishNote } from '../web/src/workspace/model.js';
import { createLab, loadApp } from './gate-lab.mjs';
import { fakeKvs } from './fake-kvs.mjs';

const app = await loadApp(fileURLToPath(new URL('../src', import.meta.url)));
const text = (words, marks) => ({ type: 'text', text: words, ...(marks && { marks }) });
const doc = (...content) => ({ type: 'doc', content: [{ type: 'paragraph', content }] });

test('the digest follows words and targets, not spacing or how the text is split', () => {
  assert.equal(substance(doc(text('Three lap'), text('tops', [{ type: 'strong' }]))), substance(doc(text('  Three   laptops '))));
  const same = doc(text('Three laptops'));
  for (const other of [doc(text('Two laptops')), doc(text('Three laptops', [{ type: 'link', attrs: { href: 'https://x' } }])),
    doc(text('Three laptops'), { type: 'inlineCard', attrs: { url: 'https://x' } }), doc(text('Three laptops'), { type: 'mention', attrs: { id: 'a' } }),
    doc(text('Three laptops'), { type: 'media', attrs: { id: 'f1' } })]) assert.notEqual(substance(other), substance(same));
  const long = 'x'.repeat(9000);
  assert.notEqual(contentDigest({ comment: { comments: [{ body: `${long}a` }] } }), contentDigest({ comment: { comments: [{ body: `${long}b` }] } }), 'nothing is cut off');
  assert.equal(contentDigest({ comment: { comments: [{ body: 'secret', visibility: { type: 'role' } }] } }), contentDigest({}), 'comments not open to all differ between readers');
});

test('the approver and the gate read the same digest from the same issue', async () => {
  const issue = { id: '1', key: 'PUR-1', fields: { summary: 's', reporter: { accountId: 'rep' }, description: doc(text('Amount: $900')), comment: { comments: [{ body: doc(text('hi')) }] } } };
  const read = () => createJiraAdapter({ requestJira: async (url) => ({ ok: true, status: 200, json: async () => (url.value.endsWith('/field') ? [] : structuredClone(issue)) }) }).fetchGateIssue('PUR-1');
  const [asUser, asApp] = [await read(), await read()];
  assert.match(asUser.contentDigest, /^[0-9a-f]{64}$/);
  assert.equal(asUser.contentDigest, asApp.contentDigest);
});

test('a new comment voids the signature with a reason, and signing again lets the request through', async () => {
  const lab = await createLab(app);
  lab.issue('PUR-1', ['Amount: $900', 'Category: hardware']);
  await lab.sign('PUR-1', 'fin');
  lab.comment('PUR-1', 'Make it blue.');
  const out = await lab.move('PUR-1');
  assert.match(out.errorMessage, /the request, its description or its comments changed after approval/);
  await lab.sign('PUR-1', 'fin');
  assert.equal((await lab.move('PUR-1')).result, true);
});

test('writers at the same moment all count, and an old record is still found', async () => {
  const kvs = fakeKvs();
  const storage = createStorage({ kvs });
  await kvs.set('approval:PUR-1', { records: ['old'] });
  await Promise.all(['a', 'b', 'c', 'd'].map((x) => storage.updateApprovals('PUR-1', (held) => [...held, x])));
  assert.deepEqual((await storage.getApprovals('PUR-1')).sort(), ['a', 'b', 'c', 'd', 'old']);
  // The remembered revision is only a place to start: an outdated one changes nothing.
  await kvs.set('approval:PUR-1', { rev: 1, records: ['stale'] });
  assert.equal((await storage.getApprovals('PUR-1')).length, 5);
});

test('a write whose answer was lost is not made twice, and a real failure is reported', async () => {
  const kvs = fakeKvs();
  const storage = createStorage({ kvs });
  const set = kvs.set;
  kvs.set = async (key, ...rest) => { await set(key, ...rest); if (key.startsWith('approvalrev:')) throw new Error('timeout'); };
  await storage.updateApprovals('PUR-1', (held) => [...held, 'a']);
  assert.deepEqual(await storage.getApprovals('PUR-1'), ['a']);
  kvs.set = async () => { throw new Error('storage is down'); };
  await assert.rejects(storage.updateApprovals('PUR-1', () => []), /storage is down/);
});

test('a copy that cannot be read blocks and says so', async () => {
  const lab = await createLab(app, { connected: true });
  lab.issue('PUR-1', ['Amount: $900', 'Category: hardware']);
  await lab.sign('PUR-1', 'fin');
  lab.world.copiesDown = true;
  assert.match((await lab.move('PUR-1')).errorMessage, /could not be read, so a withdrawal cannot be ruled out/);
  lab.world.copiesDown = false;
  assert.equal((await lab.move('PUR-1')).result, true);
});

test('a rule rehearsed on invented requests is published but not in force until a Jira administrator confirms, on record', async () => {
  const lab = await createLab(app);
  lab.world.admin = true;
  const rule = { text: 'Everything goes to Finance.', mode: 'ledger', spaceId: '9' };
  const held = await lab.ask('publishToConfluence', 'admin', rule);
  assert.deepEqual([held.data.activated, held.data.notActivated, held.data.page.pageId], [false, 'SAMPLE_ONLY', '7']);
  for (const allowSampleRehearsal of ['true', 1]) assert.equal((await lab.ask('publishToConfluence', 'admin', { ...rule, allowSampleRehearsal })).data.activated, false);
  assert.equal((await lab.storage.listActivations()).length, 0);
  const done = await lab.ask('publishToConfluence', 'admin', { ...rule, allowSampleRehearsal: true });
  assert.deepEqual([done.data.activated, done.data.notActivated], [true, null]);
  const [log] = await lab.storage.listActivations();
  assert.deepEqual([log.allowSampleRehearsal, log.by, log.digest], [true, 'admin', done.data.publication.publicationDigest]);
  assert.equal((await lab.storage.getActiveRule()).sampleBacked, true);
  // Sample issues in Jira are invented too, by their label or by their title. One real request is enough.
  lab.issue('PUR-1', ['Amount: $900'], { labels: ['rehearsal-sample'], summary: 'Renamed' });
  lab.issue('PUR-2', ['Amount: $900'], { summary: '[rehearsal-sample] Desks' });
  const live = { text: rule.text, spaceId: '9' };
  assert.equal((await lab.ask('publishToConfluence', 'admin', live)).data.notActivated, 'SAMPLE_ONLY');
  lab.issue('PUR-3', ['Amount: $900']);
  assert.equal((await lab.ask('publishToConfluence', 'admin', live)).data.activated, true);
  assert.equal((await lab.storage.getActiveRule()).sampleBacked, false);
  assert.equal(onlyInvented('jira', []), true, 'no request at all is no evidence either');
});

test('the publisher is told when the rule is not in force or was not shared', () => {
  assert.match(publishNote({ activated: false, notActivated: 'SAMPLE_ONLY' }), /not in force/);
  assert.match(publishNote({ activated: false, notActivated: 'NOT_ADMIN' }), /only a Jira administrator/);
  assert.match(publishNote({ activated: true, graphAudience: { readers: 'PUBLISHER', why: 'RESTRICTED' } }, true), /limits who can view/);
  assert.match(publishNote({ activated: true, graphAudience: { readers: 'PUBLISHER', why: 'UNVERIFIED' } }, true), /could not be confirmed/);
  assert.equal(publishNote({ activated: true, graphAudience: { readers: 'SITE' } }, true), '');
  assert.equal(publishNote({ activated: true, graphAudience: { readers: 'PUBLISHER', why: 'NOT_CHOSEN' } }, false), '');
});
