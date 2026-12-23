import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStorage } from '../src/forge/storage.js';
import { createConfluenceAdapter } from '../src/forge/confluence-adapter.js';
import { createDigestBuilder, createDigestJob } from '../src/forge/digest.js';
import { createDigestDelivery, renderDigestStorage } from '../src/forge/digest-delivery.js';
import { createHandlers } from '../src/forge/handlers.js';
import { fakeKvs } from './fake-kvs.mjs';

const NOW = () => Date.parse('2026-12-22T00:00:00Z');
const request = {
  id: '1', key: 'PUR-1', summary: 'SECRET SUMMARY', amount: 9000, currency: 'USD', vendor: 'A<b>&"Co', vendorStatus: 'new',
  createdAt: '2026-12-20T00:00:00Z', previousOutcome: 'NEEDS_FINANCE',
  requester: { accountId: 'acc-secret', displayName: 'Pat Secretname' }
};

async function setup({ admin = true } = {}) {
  const storage = createStorage({ kvs: fakeKvs() });
  await storage.saveActiveRule({ policyText: 'Purchases over $5,000 need VP approval.\nEverything else goes to Finance.', digest: 'd', pageId: '77' });
  const calls = [];
  const fail = [];
  const page = { status: 'current', version: 1, body: '' };
  const confluence = createConfluenceAdapter({
    requestConfluence: async (url, init) => {
      calls.push({ method: init.method, body: init.body && JSON.parse(init.body) });
      const status = init.method !== 'GET' && fail.length ? fail.shift() : 200;
      if (status === 200 && init.body) page.body = JSON.parse(init.body).body.value;
      return { ok: status === 200, status, json: async () => ({ id: '500', title: 't', status: page.status, version: { number: page.version }, body: { storage: { value: page.body } }, _links: { base: 'https://x/wiki', webui: '/p/500' } }) };
    }
  });
  const appJira = { fetchRequests: async () => ({ requests: [request] }) };
  const build = createDigestBuilder({ storage, appJira, now: NOW });
  const delivery = createDigestDelivery({ storage, confluence, build, now: NOW });
  const handlers = createHandlers({ storage, delivery, jira: { canEditTeams: async () => admin }, confluence: { listSpaces: async () => [{ id: '42', key: 'OPS', name: 'Operations' }, { id: '43', key: 'FIN', name: 'Finance' }] } });
  const call = (name, payload) => handlers[name]({ payload, context: { accountId: 'admin-1' } });
  const job = createDigestJob({ storage, appJira, now: NOW, delivery });
  const writes = () => calls.filter((c) => c.method !== 'GET');
  return { storage, call, job, calls, writes, fail, page };
}
const on = { spaceId: '42', confirm: true };

test('off by default, admin only, confirm needed', async () => {
  const s = await setup();
  await s.job();
  assert.equal((await s.call('getDigestDelivery')).data.enabled, false);
  assert.equal((await s.call('enableDigestDelivery', { spaceId: '42' })).error.code, 'CONFIRM_REQUIRED');
  assert.equal((await s.call('enableDigestDelivery', { spaceId: '999', confirm: true })).error.code, 'BAD_INPUT');
  assert.equal(s.calls.length, 0);
  const other = await setup({ admin: false });
  for (const name of ['enableDigestDelivery', 'disableDigestDelivery', 'sendDigestNow']) {
    assert.equal((await other.call(name, on)).error.code, 'FORBIDDEN', name);
  }
  assert.equal(other.calls.length, 0);
});

test('one page only; updates go to it; off stops writes; same space reuses it', async () => {
  const s = await setup();
  assert.equal((await s.call('enableDigestDelivery', on)).data.pageId, '500');
  await s.call('enableDigestDelivery', on);
  assert.equal(s.writes().length, 1);
  await s.job();
  await s.call('sendDigestNow');
  assert.deepEqual(s.writes().map((c) => c.method), ['POST', 'PUT', 'PUT']);
  assert.equal(s.writes()[1].body.version.message, 'Rehearsal weekly digest');
  await s.call('disableDigestDelivery');
  await s.job();
  assert.equal(s.writes().length, 3);
  await s.call('enableDigestDelivery', on);
  assert.equal(s.writes().at(-1).method, 'PUT');
});

test('failures are recorded, never thrown, and a gone page is not recreated', async () => {
  const s = await setup();
  s.fail.push(403);
  const refused = (await s.call('enableDigestDelivery', on)).data;
  assert.equal(refused.enabled, false);
  assert.equal(refused.lastDelivery.message, 'The app cannot write in this space.');
  await s.call('enableDigestDelivery', on);
  for (const code of [403, 404, 500, 503]) {
    s.fail.push(code);
    assert.equal((await s.job()).saved, true);
    assert.equal((await s.call('getDigestDelivery')).data.lastDelivery.code, code);
  }
  assert.ok(await s.storage.getDigest());
  s.page.status = 'trashed';
  const before = s.writes().length;
  await s.job();
  assert.equal(s.writes().length, before);
  assert.equal((await s.storage.getDigestDelivery()).lastDelivery.code, 404);
});

test('a conflict is read again and retried once', async () => {
  const s = await setup();
  await s.call('enableDigestDelivery', on);
  s.fail.push(409);
  assert.equal((await s.call('sendDigestNow')).data.lastDelivery.ok, true);
  assert.equal(s.writes().length, 3);
  s.fail.push(409, 409);
  assert.equal((await s.call('sendDigestNow')).data.lastDelivery.code, 409);
  assert.equal(s.writes().length, 5);
});

test('page is escaped and names no person or summary', async () => {
  const s = await setup();
  await s.call('enableDigestDelivery', on);
  const body = s.writes()[0].body.body.value;
  assert.match(body, /href="\/browse\/PUR-1"/);
  assert.match(body, /A&lt;b&gt;&amp;&quot;Co/);
  assert.doesNotMatch(body, /SECRET|Secretname|acc-secret|admin-1|<b>/);
  const empty = renderDigestStorage({ generatedAt: '2026-12-22T00:00:00.000Z', windowDays: 7, items: [], creep: [] }, {});
  assert.match(empty, /Nothing happened in this period\./);
  const many = Array.from({ length: 53 }, (_, i) => ({ key: `PUR-${i}`, amount: 1, missingFacts: ['goal_link'] }));
  assert.match(renderDigestStorage({ generatedAt: '2026-12-22T00:00:00.000Z', windowDays: 7, items: many, creep: [] }, {}), /And 3 more not shown/);
});

test('issues with a Jira security level, and totals that include one, stay off the page', () => {
  const digest = {
    generatedAt: '2026-12-22T00:00:00.000Z', windowDays: 7, projectKey: null,
    items: [{ key: 'PUR-1', exception: { ruleVerdict: 'NEEDS_VP', humanDecision: 'NEEDS_FINANCE' } }, { key: 'PUR-2', restricted: true, exception: { ruleVerdict: 'NEEDS_VP', humanDecision: 'NEEDS_FINANCE' } }],
    creep: [{ clauseId: 'c1', sentence: 'CAP SENTENCE', scope: 'vendor', key: 'HIDDEN VENDOR', period: 'month', total: 900, limit: 1000, currency: 'USD', over: false, lowerBound: false, issueKeys: ['PUR-1', 'PUR-2'], restricted: true }],
  };
  const page = renderDigestStorage(digest, { digest: 'd', pageId: '77' });
  assert.match(page, /PUR-1/);
  assert.doesNotMatch(page, /PUR-2|HIDDEN VENDOR/);
  assert.match(page, /protected by an issue security level are excluded/);
  const open = renderDigestStorage({ ...digest, items: digest.items.slice(0, 1), creep: [] }, { digest: 'd', pageId: '77' });
  assert.match(open, /protected by an issue security level are excluded/, 'said on every page, so it never tells whether there are any');
});

test('the digest marks a restricted issue and a total that holds one', async () => {
  const storage = createStorage({ kvs: fakeKvs() });
  await storage.saveActiveRule({ policyText: 'Purchases over $5,000 need VP approval.\nEverything else goes to Finance.', digest: 'd', pageId: '77' });
  const appJira = { fetchRequests: async () => ({ requests: [request, { ...request, id: '2', key: 'PUR-2', restricted: true }] }) };
  await createDigestJob({ storage, appJira, now: NOW })();
  const { items } = await storage.getDigest();
  assert.deepEqual(items.map((i) => [i.key, Boolean(i.restricted)]).sort(), [['PUR-1', false], ['PUR-2', true]]);
});

test('the page shows no marker text, and each update replaces the section and nothing else', async () => {
  const s = await setup();
  await s.call('enableDigestDelivery', on);
  assert.doesNotMatch(s.page.body, /\[Rehearsal|<!--/);
  // Confluence adds attributes, and people write around the section.
  const mine = (body) => `<p>Before</p>${body.replace('<h2>', '<h2 local-id="a1">').replace(/<p>(?=Generated)/, '<p local-id="b2">')}<h2>After</h2>`;
  s.page.body = mine(s.page.body);
  for (let i = 0; i < 2; i++) assert.equal((await s.call('sendDigestNow')).data.lastDelivery.ok, true);
  assert.match(s.page.body, /^<p>Before<\/p><h2>This week/);
  assert.match(s.page.body, /to this line\.<\/p><h2>After<\/h2>$/);
  assert.equal(s.page.body.match(/<h2>Counts<\/h2>/g).length, 1);
});

test('a page written with bracketed markers loses them at the next update', async () => {
  const s = await setup();
  await s.call('enableDigestDelivery', on);
  s.page.body = '<p>Before</p><p local-id="x">[Rehearsal digest: start]</p><p>old</p><p>Generated 2026-12-23T09:41:17.822Z.</p><p>[Rehearsal digest: end]</p><p>After</p>';
  assert.equal((await s.call('sendDigestNow')).data.lastDelivery.ok, true);
  assert.doesNotMatch(s.page.body, /\[Rehearsal|<p>old/);
  assert.match(s.page.body, /^<p>Before<\/p><h2>.*<\/p><p>After<\/p>$/);
});

test('a changed or repeated last line stops the update, and a vendor name cannot pose as one', async () => {
  const s = await setup();
  await s.call('enableDigestDelivery', on);
  const good = s.page.body;
  for (const bad of [good.replace('by Rehearsal.', 'by me.'), good + good]) {
    s.page.body = bad;
    const { lastDelivery } = (await s.call('sendDigestNow')).data;
    assert.equal(lastDelivery.ok, false);
    assert.match(lastDelivery.message, /changed or repeated/);
    assert.equal(s.page.body, bad);
  }
  const line = /<p>(Generated [^<]*)<\/p>$/.exec(good)[1];
  s.page.body = good.replace('A&lt;b&gt;&amp;&quot;Co', line);
  assert.notEqual(s.page.body, good);
  assert.equal((await s.call('sendDigestNow')).data.lastDelivery.ok, true);
});
