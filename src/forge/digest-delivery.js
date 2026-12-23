// Optional delivery of the weekly digest to a Confluence page the app created itself. Runs as the app.
// It only ever writes the page id it stored when creating, and never creates one outside an admin's enable.
import { escapeXml, markerPattern } from './confluence-adapter.js';
import { summarize } from './digest.js';

export const PAGE_TITLE = 'Rehearsal weekly spending digest';
const VERSION_MESSAGE = 'Rehearsal weekly digest';
const HEADING = 'This week’s spending';
const LAST_LINE = 'by Rehearsal. Each update replaces everything from the first heading to this line.';
// The section is found again by its own heading and last line, so the page needs no marker text. A table cell never counts
// as the last line. Pages written before this carry bracketed markers, which the next update removes.
const MARKERS = {
  bounds: [
    [/<h2\b[^>]*>\s*This week(?:’|'|&rsquo;|&#39;|&#8217;)s spending\s*<\/h2>/g, /<p\b[^>]*>\s*Generated [0-9T:.Z-]+ by Rehearsal\. Each update replaces [^<]*<\/p>(?!\s*<\/t[dh]>)/g],
    [markerPattern('[Rehearsal digest: start]'), markerPattern('[Rehearsal digest: end]')],
  ],
};
const ROWS = 50;
const FACTS = { team_membership: 'team', goal_link: 'goal link', goal_health: 'goal health', amount: 'amount', vendor: 'vendor', vendor_status: 'vendor status', category: 'category', history: 'earlier spending', scope: 'what the purchase is for' };
const MESSAGES = {
  403: 'The app cannot write in this space.',
  404: 'The page or space was not found. A deleted page is not created again. Turn delivery off and on to make a new one.',
  MARKER_CONFLICT: `The heading “${HEADING}” or the last line of the digest was changed or repeated on the page. Put it back, or delete both, and update again.`,
  409: 'The page was being changed at the same time. The next update will try again.',
  400: `Confluence refused the page. A page titled "${PAGE_TITLE}" may already exist in this space.`
};
export const deliveryMessage = (code) => (code == null ? null
  : MESSAGES[code] ?? (code >= 500 ? 'Confluence had a problem. The next update will try again.' : 'The page could not be written.'));

const p = (s) => `<p>${escapeXml(s)}</p>`;
const link = (href, label) => `<a href="${escapeXml(href)}">${escapeXml(label)}</a>`;
const issue = (key) => link(`/browse/${encodeURIComponent(key)}`, key);
const amount = (n, currency) => escapeXml(typeof n === 'number' ? `${currency ?? 'USD'} ${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}` : 'unknown');

// Cells arrive already escaped.
function section(title, head, rows, extra = 0) {
  if (!rows.length) return `<h2>${escapeXml(title)}</h2>${p('None.')}`;
  const tr = (tag, cells) => `<tr>${cells.map((c) => `<${tag}><p>${c}</p></${tag}>`).join('')}</tr>`;
  const more = Math.max(0, rows.length - ROWS) + extra;
  return `<h2>${escapeXml(title)}</h2><table><tbody>${tr('th', head.map(escapeXml))}${rows.slice(0, ROWS).map((r) => tr('td', r)).join('')}</tbody></table>${more ? p(`And ${more} more not shown.`) : ''}`;
}

const keyList = (keys) => keys.slice(0, ROWS).map(issue).join(', ') + (keys.length > ROWS ? escapeXml(` and ${keys.length - ROWS} more`) : '');

/* The page is read by everyone in its space, so issues with a Jira security level, and totals that include one, stay out. */
export function renderDigestStorage(digest, rule) {
  const items = digest.items.filter((i) => !i.restricted);
  const creep = digest.creep.filter((c) => !c.restricted);
  const day = (t) => new Date(t).toISOString().slice(0, 10);
  const end = Date.parse(digest.generatedAt);
  const head = [
    `<h2>${escapeXml(HEADING)}</h2>`,
    p(`Period: ${day(end - digest.windowDays * 86400000)} to ${day(end)}.`),
    /^\d{1,20}$/.test(rule?.pageId ?? '') ? `<p>${link(`/wiki/pages/viewpage.action?pageId=${rule.pageId}`, 'The published spending rule')}</p>` : '',
    digest.truncated ? p('Only the first matching issues were read, so counts may be low.') : ''
  ];
  const foot = [
    '<h2>What this digest cannot see</h2>',
    p('Team and goal facts, including team and goal totals, need a person’s access to Teamwork Graph. They are left unknown here.'),
    p('Jira issues protected by an issue security level are excluded from this page, and so are totals that include one.'),
    p(`Generated ${digest.generatedAt} ${LAST_LINE}`)
  ];
  if (!items.length && !creep.length) return [...head, p('Nothing happened in this period.'), ...foot].join('');
  const s = summarize(items, creep);
  const who = (c) => (c.scope === 'vendor' ? `vendor ${c.key}` : c.scope === 'requester' ? 'one requester' : 'all requests');
  return [
    ...head,
    section('Counts', ['Measure', 'Count'], [
      ['Requests', s.requests], ['Exceptions', s.exceptions], ['Caps near', s.capsNear], ['Caps over', s.capsOver],
      ['New unverified vendors', s.newUnverifiedVendors], ['Waiting for data', s.undecided]
    ].map(([k, v]) => [k, String(v)])),
    section('Exceptions', ['Issue', 'Amount', 'Rule says', 'Recorded decision'], items.filter((i) => i.exception)
      .map((i) => [issue(i.key), amount(i.amount, i.currency), escapeXml(i.exception.ruleVerdict), escapeXml(i.exception.humanDecision)])),
    section('Caps near or over', ['Applies to', 'Period', 'Total', 'Limit', 'State', 'Issues'], creep.map((c) => [
      escapeXml(who(c)), escapeXml(c.period), amount(c.total, c.currency) + (c.lowerBound ? ' or more' : ''),
      amount(c.limit, c.currency), c.over ? 'Over' : 'Near', keyList(c.issueKeys)
    ]), digest.creepMore ?? 0),
    section('New unverified vendors', ['Issue', 'Vendor', 'Amount'], items.filter((i) => i.newVendor)
      .map((i) => [issue(i.key), escapeXml(i.newVendor.vendor ?? 'not named'), amount(i.amount, i.currency)])),
    section('Requests waiting for data', ['Issue', 'Amount', 'Missing'], items.filter((i) => i.missingFacts)
      .map((i) => [issue(i.key), amount(i.amount, i.currency), escapeXml(i.missingFacts.map((f) => FACTS[f] ?? f.replace(/_/g, ' ')).join(', '))])),
    ...foot
  ].join('');
}

export function createDigestDelivery({ storage, confluence, build, now = Date.now }) {
  const status = (record) => {
    const last = record?.lastDelivery ?? null;
    return {
      enabled: Boolean(record?.active), pageId: record?.pageId ?? null, spaceId: record?.spaceId ?? null,
      url: record?.url ?? null, at: record?.at ?? null,
      lastDelivery: last ? { ...last, message: last.ok ? null : deliveryMessage(last.code) } : null
    };
  };
  const stamp = (ok, code = null) => ({ ok, at: new Date(now()).toISOString(), code });
  const codeOf = (err) => err?.status ?? err?.code ?? 'UNKNOWN';

  async function update(record, digest, rule) {
    const write = () => confluence.publish({
      pageId: record.pageId, section: renderDigestStorage(digest, rule),
      message: VERSION_MESSAGE, markers: MARKERS, currentOnly: true
    });
    try {
      return await write();
    } catch (err) {
      if (err?.status !== 409) throw err;
      return write(); // publish reads the page again first
    }
  }

  // Never throws: the scheduled job and the stored digest do not depend on Confluence.
  async function deliver(digest, rule) {
    try {
      const record = await storage.getDigestDelivery();
      if (!record?.active || !record.pageId) return status(record);
      let next;
      try {
        const page = await update(record, digest, rule);
        next = { ...record, url: page.url ?? record.url, lastDelivery: stamp(true) };
      } catch (err) {
        next = { ...record, lastDelivery: stamp(false, codeOf(err)) };
      }
      // Turned off or replaced while writing: leave the newer choice alone.
      const current = await storage.getDigestDelivery();
      if (current?.active && current.pageId === record.pageId) await storage.saveDigestDelivery(next);
      return status(next);
    } catch {
      return null;
    }
  }

  async function enable({ spaceId, by }) {
    const record = await storage.getDigestDelivery();
    if (record?.active && record.pageId) return status(record);
    const { digest, rule } = await build();
    const base = { active: true, spaceId, by, at: new Date(now()).toISOString() };
    // Turned on again in the same space: reuse the page the app already made, if it is still there.
    if (record?.pageId && record.spaceId === spaceId) {
      try {
        const page = await update(record, digest, rule);
        return status(await storage.saveDigestDelivery({ ...base, pageId: record.pageId, url: page.url ?? record.url, lastDelivery: stamp(true) }));
      } catch (err) {
        if (err?.status !== 404) {
          return status(await storage.saveDigestDelivery({ ...record, lastDelivery: stamp(false, codeOf(err)) }));
        }
      }
    }
    try {
      const page = await confluence.publish({
        spaceId, title: PAGE_TITLE, section: renderDigestStorage(digest, rule), markers: MARKERS
      });
      return status(await storage.saveDigestDelivery({ ...base, pageId: String(page.pageId), url: page.url, lastDelivery: stamp(true) }));
    } catch (err) {
      return status(await storage.saveDigestDelivery({ ...(record ?? {}), active: false, lastDelivery: stamp(false, codeOf(err)) }));
    }
  }

  return {
    get: async () => status(await storage.getDigestDelivery()),
    enable,
    async disable() {
      const record = await storage.getDigestDelivery();
      return status(record ? await storage.saveDigestDelivery({ ...record, active: false }) : null);
    },
    async sendNow() {
      const { digest, rule } = await build();
      return (await deliver(digest, rule)) ?? status(await storage.getDigestDelivery());
    },
    deliver
  };
}
