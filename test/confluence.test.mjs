import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createConfluenceAdapter, renderReceiptStorage, mergeSection, storageToText, escapeXml, START_MARKER, END_MARKER
} from '../src/forge/confluence-adapter.js';

const res = (json, status = 200) => ({ ok: status < 400, status, json: async () => json });
const page = (value, extra = {}) => ({
  id: '55', title: 'Policy', spaceId: '9', status: 'current', version: { number: 3 },
  body: { storage: { value } }, _links: { base: 'https://example.atlassian.net/wiki', webui: '/spaces/A/pages/55' }, ...extra
});
function fake(handler) {
  const calls = [];
  return {
    calls,
    requestConfluence: async (url, init) => {
      const call = { path: url.value, method: init.method, body: init.body ? JSON.parse(init.body) : null };
      calls.push(call);
      return handler(call);
    }
  };
}

test('getPage returns plain text with block boundaries and decoded entities', async () => {
  const f = fake(() => res(page('<h1>T &amp; C</h1><p>Over &lt;$5&gt;<br/>next&nbsp;line &#8212; ok</p>')));
  const out = await createConfluenceAdapter(f).getPage('55');
  assert.equal(out.text, 'T & C\nOver <$5>\nnext line — ok');
  assert.equal(out.version, 3);
  assert.equal(f.calls[0].path, '/wiki/api/v2/pages/55?body-format=storage');
});

test('CDATA content stays literal and entities are decoded only once', () => {
  assert.equal(storageToText('<ac:plain-text-body><![CDATA[a <b> &amp;]]></ac:plain-text-body>'), 'a <b> &amp;');
  assert.equal(storageToText('<p>&amp;lt;</p>'), '&lt;');
});

test('hostile text is escaped in every part of the receipt', () => {
  const evil = '<script>alert("x")</script> ]]> & \u0000';
  const html = renderReceiptStorage({
    wording: evil, source: evil, label: evil,
    requests: [{ id: '1', key: evil, teamProvenance: 'UNKNOWN' }],
    decisions: { 1: evil },
    result: {
      summary: { byOutcome: { [evil]: 1 }, byDirection: {} },
      traces: [{ requestId: '1', rehearsedOutcome: 'UNDECIDED', amount: 5, missingFacts: [evil] }]
    },
    receipt: { contentHash: evil }
  });
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes(']]>'));
  assert.ok(!html.includes('\u0000'));
  assert.ok(html.includes('&lt;script&gt;'));
});

test('receipt wording never claims signing or certification', () => {
  const html = renderReceiptStorage({ result: { summary: {}, traces: [] }, receipt: { contentHash: 'abc' } });
  assert.ok(html.includes('SHA-256 digest'));
  assert.doesNotMatch(html, /signed|certified|signature/i);
});

test('publish creates a page and builds the live URL', async () => {
  const f = fake(() => res(page('')));
  const out = await createConfluenceAdapter(f).publish({ spaceId: '9', title: 'R', section: '<p>s</p>' });
  assert.equal(out.url, 'https://example.atlassian.net/wiki/spaces/A/pages/55');
  assert.equal(f.calls[0].method, 'POST');
  assert.equal(f.calls[0].body.spaceId, '9');
});

test('updating appends a section, bumps the version and keeps existing content', async () => {
  const original = '<h1>Keep me</h1><p>And me</p>';
  const f = fake((c) => res(page(original)));
  await createConfluenceAdapter(f).publish({ pageId: '55', section: '<p>new</p>' });
  const put = f.calls[1];
  assert.equal(put.method, 'PUT');
  assert.equal(put.body.version.number, 4);
  assert.equal(put.body.title, 'Policy');
  assert.ok(put.body.body.value.startsWith(original));
});

test('republishing replaces only the marked section, even with added attributes', () => {
  const existing = `<p>before</p><p local-id="a">${START_MARKER}</p><p>old</p><p local-id="b">${END_MARKER}</p><p>after</p>`;
  const merged = mergeSection(existing, '<p>new</p>');
  assert.ok(merged.startsWith('<p>before</p>') && merged.endsWith('<p>after</p>'));
  assert.ok(merged.includes('<p>new</p>') && !merged.includes('<p>old</p>'));
});

test('unbalanced markers change nothing', () => {
  assert.throws(() => mergeSection(`<p>${START_MARKER}</p><p>mine</p>`, '<p>n</p>'), { code: 'MARKER_CONFLICT' });
});

test('user text cannot forge a marker', () => {
  assert.ok(!escapeXml(END_MARKER).includes(END_MARKER));
});

test('a 409 is a clear error and is never retried', async () => {
  const f = fake((c) => (c.method === 'PUT' ? res({}, 409) : res(page('<p>x</p>'))));
  await assert.rejects(createConfluenceAdapter(f).publish({ pageId: '55', section: '<p>n</p>' }), { code: 'CONFLICT' });
  assert.equal(f.calls.filter((c) => c.method === 'PUT').length, 1);
});

test('a missing body or a bad id never leads to a write', async () => {
  const f = fake(() => res(page('', { body: {} })));
  const adapter = createConfluenceAdapter(f);
  await assert.rejects(adapter.publish({ pageId: '55', section: '<p>n</p>' }), { code: 'CONFLUENCE_FAILED' });
  await assert.rejects(adapter.getPage('1/../2'), { code: 'BAD_INPUT' });
  assert.equal(f.calls.length, 1);
});

const SECTION = renderReceiptStorage({ wording: 'New rule.', result: { summary: {}, traces: [] }, receipt: { contentHash: 'abc' } });
const OLD = SECTION.replace('New rule.', 'Old rule.');

test('a published page carries no marker lines, and publishing again replaces the section in place', async () => {
  const f = fake((c) => res(page(`<h1>Mine</h1>${OLD.replace('<h2>', '<h2 local-id="q">')}<p>After</p>`)));
  await createConfluenceAdapter(f).publish({ spaceId: '9', title: 'R', section: SECTION });
  assert.equal(f.calls[0].body.body.value, SECTION);
  assert.doesNotMatch(SECTION, /\[Rehearsal/);
  await createConfluenceAdapter(f).publish({ pageId: '55', section: SECTION });
  assert.equal(f.calls.at(-1).body.body.value, `<h1>Mine</h1>${SECTION}<p>After</p>`);
});

test('the marker lines of an earlier version go at the next publication, and nothing else does', () => {
  const old = `<p>Before</p><p>${START_MARKER}</p>${OLD}<p local-id="z">${END_MARKER}</p><p>After</p>`;
  assert.equal(mergeSection(old, SECTION), `<p>Before</p>${SECTION}<p>After</p>`);
  for (const broken of [`${OLD}${OLD}`, SECTION.replace(/<p>A tamper-evident[^<]*<\/p>$/, ''), `<p>${START_MARKER}</p>${OLD}`, `${OLD}<p>${START_MARKER}</p><p>x</p><p>${END_MARKER}</p>`]) {
    assert.throws(() => mergeSection(broken, SECTION), { code: 'MARKER_CONFLICT' });
  }
});

test('a page counts as open only when it, every page above it and its space are, and all of that was read', async () => {
  const check = (pages, viewers = ['group'], more = false) => {
    const f = fake(({ path }) => {
      if (path.includes('/spaces/')) return viewers ? res({ results: viewers.map((type) => ({ principal: { type }, operation: { key: 'read', targetType: 'space' } })), _links: more ? { next: '/n' } : {} }) : res({}, 404);
      const [, id, state] = /pages\/(\d+)(\/restriction-state)?/.exec(path);
      const p = pages[id];
      if (!p) return res({}, 404);
      return res(state ? { state: p.state } : { id, status: 'current', spaceId: '9', parentId: p.up ?? null, parentType: p.up ? p.kind ?? 'page' : null, ...p.extra });
    });
    return createConfluenceAdapter(f).openToSite('1');
  };
  assert.deepEqual(await check({ 1: { state: 'OPEN', up: '2' }, 2: { state: 'EDIT_RESTRICTED' } }), { open: true, why: null });
  assert.equal((await check({ 1: { state: 'OPEN' } }, ['role'])).open, true);
  const closed = {
    RESTRICTED: [[{ 1: { state: 'VIEW_RESTRICTED' } }], [{ 1: { state: 'OPEN', up: '2' }, 2: { state: 'VIEW_RESTRICTED' } }], [{ 1: { state: 'OPEN' } }, ['user']]],
    UNVERIFIED: [[{}], [{ 1: {} }], [{ 1: { state: 'SOMETHING_NEW' } }], [{ 1: { state: 'OPEN', up: '2' } }], [{ 1: { state: 'OPEN', up: '2', kind: 'folder' } }],
      [{ 1: { state: 'OPEN', extra: { status: 'trashed' } } }], [{ 1: { state: 'OPEN' } }, null], [{ 1: { state: 'OPEN' } }, []], [{ 1: { state: 'OPEN' } }, ['user'], true], [{ 1: { state: 'OPEN', up: '1' } }]],
  };
  for (const [why, cases] of Object.entries(closed)) for (const c of cases) assert.deepEqual(await check(...c), { open: false, why }, JSON.stringify(c));
});
