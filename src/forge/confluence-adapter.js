// Confluence v2 pages, read and written as whoever the injected request function acts for.
import { route } from '@forge/api';
import { httpHint } from './http.js';
import { sourceRows } from '../engine/fact-sources.js';

// Written by earlier versions as visible lines. Still recognised, so that the next publication removes them.
export const START_MARKER = '[Rehearsal receipt: start]';
export const END_MARKER = '[Rehearsal receipt: end]';
export const markerPattern = (m) => new RegExp(`<p\\b[^>]*>\\s*${m.replace(/[[\]]/g, '\\$&')}\\s*</p>`, 'g');

export class ConfluenceError extends Error {
  constructor(code, message, status) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function escapeXml(value) {
  return String(value ?? '')
    .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/\[Rehearsal (receipt|digest):/gi, '(Rehearsal $1:')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—',
  rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', euro: '€', pound: '£'
};
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
  if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? all;
  const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return code <= 0x10ffff ? String.fromCodePoint(code) : all;
});

export function storageToText(storage) {
  const strip = (xml) => decode(
    xml.replace(/<ac:parameter\b[\s\S]*?<\/ac:parameter>/g, '')
      .replace(/<br\s*\/?>|<\/(p|h[1-6]|li|tr|div|blockquote|pre|ac:plain-text-body|ac:task)>/g, '\n')
      .replace(/<\/(td|th)>/g, ' ')
      .replace(/<[^>]*>/g, '')
  );
  // CDATA content is literal text: neither stripped nor entity-decoded.
  return String(storage || '')
    .split(/<!\[CDATA\[([\s\S]*?)\]\]>/)
    .map((part, i) => (i % 2 ? part : strip(part)))
    .join('')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{2,}/g, '\n').trim();
}

const HEADING = 'Rehearsal receipt';
const LAST_LINE = 'A tamper-evident SHA-256 digest shows whether this record changed. It does not show who made it.';
const money = (n, currency = 'USD') => {
  if (typeof n !== 'number') return 'unknown';
  const value = n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return currency === 'USD' ? `$${value}` : `${currency} ${value}`;
};
const cell = (tag, v) => `<${tag}><p>${escapeXml(v)}</p></${tag}>`;
const table = (head, rows) =>
  `<table><tbody><tr>${head.map((h) => cell('th', h)).join('')}</tr>${
    rows.map((r) => `<tr>${r.map((v) => cell('td', v)).join('')}</tr>`).join('')
  }</tbody></table>`;

export function renderReceiptStorage({ wording = '', result, requests = [], decisions = {}, source = '', label = '', overrideCount = 0, receipt = {}, publication = {}, graph = '' }) {
  const sampled = requests.filter((r) => r.requesterSource === 'SAMPLE_ASSIGNED').length;
  const summary = result?.summary || {};
  const byId = new Map(requests.map((r) => [r.id, r]));
  const provenance = {};
  for (const r of requests) provenance[r.teamProvenance] = (provenance[r.teamProvenance] || 0) + 1;
  const undecided = (result?.traces || []).filter((t) => t.rehearsedOutcome === 'UNDECIDED');
  return [
    `<h2>${HEADING}</h2>`,
    '<h3>Wording tested</h3>',
    ...String(wording).split('\n').filter((l) => l.trim()).map((l) => `<p>${escapeXml(l)}</p>`),
    ...(summary.openScope?.length ? [
      '<h3>Assumptions</h3>',
      '<p>A request that does not mention these words was treated as outside the sentence.</p>',
      table(['Words', 'Mentioned, so undecided', 'Not mentioned, so not applied'], summary.openScope.map((o) => [o.text, o.mentioned, o.notMentioned])),
    ] : []),
    '<h3>Outcomes</h3>',
    table(['Outcome', 'Requests'], Object.entries(summary.byOutcome || {}).map(([k, v]) => [k, typeof v === 'object' ? v.count : v])),
    '<h3>Changes by direction</h3>',
    table(['Direction', 'Requests', 'Dollars'], Object.entries(summary.byDirection || {}).map(([k, v]) => [k, v.count, money(v.amount)])),
    '<h3>Undecided cases and owner decisions</h3>',
    undecided.length ? '<p>Owner decisions were entered by the person who published this page. They are not decisions made by a team.</p>' : '',
    undecided.length
      ? table(['Request', 'Amount', 'Missing facts', 'Owner decision'], undecided.map((t) => [
        byId.get(t.requestId)?.key || t.requestId, money(t.amount, byId.get(t.requestId)?.currency), (t.missingFacts || []).join(', '), decisions[t.requestId] || 'none'
      ]))
      : '<p>No undecided cases.</p>',
    '<h3>Data and provenance</h3>',
    table(['Field', 'Value'], [
      ['Data source', source],
      ['Label', label],
      ...(graph ? [['Team lookup', graph]] : []),
      ...Object.entries(provenance).map(([k, v]) => [`Team provenance ${k}`, v]),
      ...sourceRows(requests),
      ['People with a manual team override', overrideCount],
      ...(sampled ? [['Requesters assigned by sample issues', sampled]] : [])
    ]),
    '<h3>Tamper-evident SHA-256 digest</h3>',
    table(['Field', 'Value'], [
      ['contentHash (rehearsal, without owner decisions)', receipt.contentHash],
      ['receiptHash (rehearsal, without owner decisions)', receipt.receiptHash],
      ['ownerDecisionsHash (owner decisions)', publication.ownerDecisionsHash],
      ['publicationDigest (receiptHash and owner decisions)', publication.publicationDigest],
      ['Created', receipt.timestamp]
    ]),
    `<p>${LAST_LINE}</p>`
  ].join('');
}

// The section is found again by its own heading and last line, so the page needs no marker text.
export const RECEIPT_MARKERS = {
  bounds: [
    [new RegExp(`<h2\\b[^>]*>\\s*${HEADING}\\s*</h2>`, 'g'), new RegExp(`<p\\b[^>]*>\\s*${LAST_LINE.replace(/\./g, '\\.')}\\s*</p>(?!\\s*</t[dh]>)`, 'g')],
    [markerPattern(START_MARKER), markerPattern(END_MARKER)],
  ],
};

/* Replaces the app's own section, or appends one. Everything outside it is kept byte for byte.
   `bounds` are the first and last elements a section may have, one pair for each form it has ever been written in.
   Forms may be nested: the outermost complete pair is the section. */
export function mergeSection(existing, section, { bounds } = RECEIPT_MARKERS) {
  const found = bounds.map((pair) => pair.map((re) => [...existing.matchAll(re)])).filter(([a, b]) => a.length || b.length);
  if (!found.length) return existing + section;
  const complete = found.every(([a, b]) => a.length === 1 && b.length === 1 && a[0].index < b[0].index);
  const outer = complete && found.find(([[a], [b]]) => found.every(([[x], [y]]) => a.index <= x.index && y.index <= b.index));
  if (!outer) {
    throw new ConfluenceError('MARKER_CONFLICT', 'The heading or the last line of the Rehearsal section on this page was changed or repeated. Nothing was changed.');
  }
  const [starts, ends] = outer;
  return existing.slice(0, starts[0].index) + section + existing.slice(ends[0].index + ends[0][0].length);
}

const numericId = (v, name) => {
  if (!/^\d{1,20}$/.test(String(v ?? ''))) throw new ConfluenceError('BAD_INPUT', `${name} must be a numeric id.`);
  return String(v);
};

export function createConfluenceAdapter({ requestConfluence }) {
  async function call(url, init, what) {
    const res = await requestConfluence(url, {
      ...init,
      headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}) }
    });
    if (res.status === 409) {
      throw new ConfluenceError('CONFLICT', 'The page changed or a page with this title already exists. Nothing was overwritten.', 409);
    }
    if (!res.ok) {
      let detail = '';
      try {
        const errBody = await res.json();
        const raw = errBody?.errors?.[0]?.title || errBody?.errors?.[0]?.detail || errBody?.message || '';
        if (typeof raw === 'string' && raw.trim()) detail = ` ${raw.trim().slice(0, 140)}`;
      } catch {}
      throw new ConfluenceError('CONFLUENCE_FAILED', `Confluence ${what} failed with HTTP ${res.status}.${detail}${httpHint(res.status)}`, res.status);
    }
    return res.json();
  }

  async function read(id) {
    const pageId = numericId(id, 'pageId');
    const page = await call(route`/wiki/api/v2/pages/${pageId}?body-format=storage`, { method: 'GET' }, 'read');
    if (typeof page?.body?.storage?.value !== 'string') {
      throw new ConfluenceError('CONFLUENCE_FAILED', 'Confluence did not return the page body.');
    }
    return page;
  }

  async function getPage(id) {
    const page = await read(id);
    return {
      pageId: page.id, title: page.title, spaceId: page.spaceId,
      version: page.version.number, text: storageToText(page.body.storage.value)
    };
  }

  const result = (page) => ({
    pageId: page.id,
    version: page.version?.number,
    url: page._links?.base && page._links?.webui ? `${page._links.base}${page._links.webui}` : null
  });

  async function publish({ pageId, spaceId, parentId, title, section, message = 'Rehearsal receipt', markers, currentOnly = false }) {
    if (typeof section !== 'string' || !section) throw new ConfluenceError('BAD_INPUT', 'Nothing to publish.');
    if (!pageId) {
      const body = {
        spaceId: numericId(spaceId, 'spaceId'), status: 'current', title,
        body: { representation: 'storage', value: mergeSection('', section, markers) }
      };
      if (parentId) body.parentId = numericId(parentId, 'parentId');
      return result(await call(route`/wiki/api/v2/pages`, { method: 'POST', body: JSON.stringify(body) }, 'create'));
    }
    const id = numericId(pageId, 'pageId');
    const page = await read(id);
    // A trashed or archived page counts as gone.
    if (currentOnly && page.status && page.status !== 'current') {
      throw new ConfluenceError('CONFLUENCE_FAILED', 'The page is no longer there.', 404);
    }
    const body = {
      id: String(page.id), status: page.status || 'current', title: page.title,
      body: { representation: 'storage', value: mergeSection(page.body.storage.value, section, markers) },
      version: { number: page.version.number + 1, message }
    };
    return result(await call(route`/wiki/api/v2/pages/${id}`, { method: 'PUT', body: JSON.stringify(body) }, 'update'));
  }

  async function listSpaces() {
    const page = await call(route`/wiki/api/v2/spaces?limit=50`, { method: 'GET' }, 'space list');
    return (page?.results || []).slice(0, 50).map(({ id, key, name }) => ({ id: String(id), key, name }));
  }

  /* Whether nothing keeps people on the site from viewing this page: { open, why }. Its own view restriction and those of
     every page above it are read, then who may view the space. Whatever cannot be read counts as closed. */
  async function openToSite(pageId) {
    const closed = (why) => ({ open: false, why });
    try {
      let id = numericId(pageId, 'pageId');
      let spaceId = null;
      for (let depth = 0; id; depth++) {
        if (depth === 20) return closed('UNVERIFIED');
        const { state } = await call(route`/wiki/api/v2/pages/${id}/restriction-state`, { method: 'GET' }, 'restriction check');
        if (state === 'VIEW_RESTRICTED') return closed('RESTRICTED');
        if (!['OPEN', 'EDIT_RESTRICTED'].includes(state)) return closed('UNVERIFIED');
        const page = await call(route`/wiki/api/v2/pages/${id}`, { method: 'GET' }, 'read');
        // A folder or another kind of parent can be restricted too, and the app may not read those.
        if (page.status !== 'current' || (page.parentId && page.parentType !== 'page')) return closed('UNVERIFIED');
        spaceId ??= page.spaceId;
        id = page.parentId ? numericId(page.parentId, 'parentId') : null;
      }
      const list = await call(route`/wiki/api/v2/spaces/${numericId(spaceId, 'spaceId')}/permissions?limit=250`, { method: 'GET' }, 'space check');
      const viewers = (list?.results ?? []).filter((p) => p.operation?.key === 'read' && p.operation?.targetType === 'space');
      // Which people a group holds is not readable here. A space open to single people only is certainly not for everyone.
      if (viewers.some((p) => ['group', 'role'].includes(p.principal?.type))) return { open: true, why: null };
      return closed(list?._links?.next || !viewers.length ? 'UNVERIFIED' : 'RESTRICTED');
    } catch {
      return closed('UNVERIFIED');
    }
  }

  return { getPage, publish, listSpaces, openToSite };
}
