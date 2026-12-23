// The Teamwork Graph connector. Two kinds of object are written, both of type atlassian:document:
//   policy revision   one published rule: its wording, its digest, and the address of its Confluence page
//   decision receipt  one signed approval, linked to its Jira issue and to the policy revision it was made under
// Writing goes through an outbox. An object counts as written only when the graph lists it as accepted. A refusal or a
// failed call is tried again later, with growing gaps, and set aside with its reason when the tries run out.
import { sha256 } from '../engine/receipt.js';
import { receiptId } from './approval-receipt.js';

export const OBJECT_TYPE = 'atlassian:document';
export const CHUNK = 20;
export const MAX_TRIES = 5;
const MINUTE = 60 * 1000;
// Wait after the 1st, 2nd, 3rd and 4th failed try.
export const BACKOFF_MS = [5 * MINUTE, 30 * MINUTE, 2 * 60 * MINUTE, 12 * 60 * MINUTE];
// How long the gate waits for a receipt's copy, and a write for the check of the rule's page.
export const WITNESS_MS = 4000;
export const AUDIENCE_MS = 6000;
const SCHEMA = '1.0';

export const policyObjectId = (digest) => `policy-${String(digest).replace(/[^a-z0-9]/gi, '').slice(0, 24)}`;
export const decisionObjectId = (record) => `decision-${receiptId(record)}`;
const user = (accountId) => ({ type: 'USER', atlassianAccountId: accountId });
const day = (iso) => String(iso ?? '').slice(0, 10);

/* The day alone does not tell two rules of one day apart, so the start of the digest follows it. */
export const ruleName = (publishedAt, digest) => `Spending rule of ${day(publishedAt)} · ${String(digest).replace(/^sha256[-:]/, '').slice(0, 8)}`;

/* What the copy must still say when it is read back. */
export const contentHash = (text) => sha256(text).slice(0, 32);

const SITE = [{ accessControls: [{ principals: [{ type: 'ATLASSIAN_WORKSPACE' }] }] }];
const only = (accountIds) => [{ accessControls: [{ principals: accountIds.map(user) }] }];
const siteReadable = (object) => JSON.stringify(object?.permissions ?? '').includes('ATLASSIAN_WORKSPACE');
const isWithdrawn = (object) => Boolean(object?.[OBJECT_TYPE]?.labels?.includes('withdrawn'));
async function within(ms, work, late) {
  let timer;
  try { return await Promise.race([work, new Promise((done) => { timer = setTimeout(() => done(late), ms); })]); } finally { clearTimeout(timer); }
}

/* It holds no request. The wording is for the publisher alone unless `siteWide`: the publisher chose that, and the page was
   checked. With no publisher known, the wording is left out and only the fact that a rule was published remains. */
export function policyObject({ rule, issueKeys = [], sequence, pageUrl, siteWide = false }) {
  const wording = siteWide || rule.publishedBy;
  const text = [
    'Published spending rule.', wording ? rule.policyText : 'Its wording is not shared here.',
    `Published ${day(rule.publishedAt)}. Digest ${rule.digest}.`,
    pageUrl ? `Confluence page: ${pageUrl}` : '',
  ].filter(Boolean).join('\n');
  return {
    schemaVersion: SCHEMA, id: policyObjectId(rule.digest), updateSequenceNumber: sequence,
    displayName: ruleName(rule.publishedAt, rule.digest),
    description: `Spending rule published with Rehearsal${rule.projectKey ? ` for project ${rule.projectKey}` : ''}.`,
    url: pageUrl, createdAt: rule.publishedAt, lastUpdatedAt: new Date(sequence).toISOString(),
    permissions: siteWide || !rule.publishedBy ? SITE : only([rule.publishedBy]),
    ...(issueKeys.length && { associations: { lastUpdatedAt: new Date(sequence).toISOString(), set: [{ associationType: 'issueIdOrKeys', values: issueKeys.slice(0, 500) }] } }),
    [OBJECT_TYPE]: { type: { category: 'PAGE' }, content: { mimeType: 'text/plain', text }, labels: ['spending-rule', `sha256-${contentHash(text)}`] },
  };
}

/* Readable by the approver, the requester and whoever published the rule: an amount is not for the whole site. */
export function decisionObject({ record, rule, request, clauseText, withdrawn = false, sequence, issueUrl }) {
  const b = record.body;
  const amount = b.amount == null ? 'no amount' : `${b.currency} ${Number(b.amount).toLocaleString('en-US')}`;
  const text = [
    `${withdrawn ? 'Withdrawn approval' : 'Approval'} of ${b.issueKey}: ${b.roleName}, ${amount}.`,
    clauseText ? `Deciding sentence: ${clauseText}` : '',
    `Signed ${b.issuedAt}, valid until ${b.expiresAt}. Rule digest ${b.policyDigest}. Signature ${record.signature}.`,
  ].filter(Boolean).join('\n');
  const readers = [...new Set([b.approver, request?.requester?.accountId, rule?.publishedBy].filter(Boolean))];
  return {
    schemaVersion: SCHEMA, id: decisionObjectId(record), updateSequenceNumber: sequence,
    displayName: `${withdrawn ? 'Withdrawn' : 'Approved'}: ${b.issueKey} · ${b.roleName}`,
    description: `Signed approval of ${b.issueKey} under the spending rule of ${day(rule?.publishedAt)} · ${String(b.policyDigest).replace(/^sha256[-:]/, '').slice(0, 8)}.`,
    url: issueUrl, createdAt: b.issuedAt, lastUpdatedAt: new Date(sequence).toISOString(),
    parentKey: { type: OBJECT_TYPE, value: { entityId: policyObjectId(b.policyDigest) } },
    permissions: only(readers),
    associations: { lastUpdatedAt: new Date(sequence).toISOString(), set: [{ associationType: 'issueIdOrKeys', values: [b.issueKey] }] },
    [OBJECT_TYPE]: {
      type: { category: 'DOCUMENT' }, content: { mimeType: 'text/plain', text },
      labels: ['spending-approval', withdrawn ? 'withdrawn' : 'signed', `sha256-${contentHash(text)}`],
    },
  };
}

/* setObjects answers 200 even when it refuses objects, so only the lists in its body count. An object in neither list failed. */
export function tally(res, ids) {
  if (!res || res.success === false) return { accepted: [], rejected: [], error: String(res?.error ?? 'Teamwork Graph did not answer').slice(0, 200) };
  const idOf = (entityId) => (typeof entityId === 'string' ? [entityId] : Object.values(entityId ?? {})).find((v) => ids.includes(v));
  const accepted = (res.results?.accepted ?? []).map((a) => idOf(a.entityId)).filter(Boolean);
  const rejected = (res.results?.rejected ?? []).map((r) => ({
    id: idOf(r.key?.entityId), error: (r.errors ?? []).map((e) => e.message).join('; ').slice(0, 200) || 'no reason given',
  })).filter((r) => r.id);
  for (const id of ids) if (!accepted.includes(id) && !rejected.some((r) => r.id === id)) rejected.push({ id, error: 'not listed as accepted' });
  return { accepted: accepted.filter((id) => !rejected.some((r) => r.id === id)), rejected, error: null };
}

export function createTwgConnector({ graph, storage, siteUrl = async () => null, openToSite = null, witnessMs = WITNESS_MS, now = Date.now, log = console }) {
  async function onConnectionChange(request) {
    const event = request?.body ?? request ?? {};
    if (event.action === 'DELETED') {
      await storage.deleteConnection();
    } else {
      await storage.saveConnection({ connectionId: event.connectionId, name: event.name ?? null });
      // A new connection starts empty, so everything is due again.
      for (const e of await storage.listOutbox(1000)) {
        if (e.connectionId !== event.connectionId) await storage.saveOutbox({ ...e, state: 'PENDING', tries: 0, nextAt: 0, error: null });
      }
      const rule = await storage.getActiveRule();
      if (rule?.policyText) await queuePolicy(rule);
      await sync({ deadline: now() + 12000 }).catch((err) => log?.error?.(`Teamwork Graph sync on connect failed: ${err?.message ?? err}`));
    }
    return { success: true, message: `Connection ${String(event.action ?? 'saved').toLowerCase()}` };
  }

  async function queue(kind, object, audience = null) {
    const old = await storage.getOutbox(object.id);
    const entry = {
      id: object.id, kind, object, ...(audience && { audience }), hash: labelHash(object), issueKeys: (object.associations?.set ?? []).flatMap((a) => a.values),
      state: 'PENDING', tries: 0, attempts: old?.attempts ?? 0, refusals: old?.refusals ?? 0, retries: old?.retries ?? 0,
      nextAt: 0, error: null, queuedAt: new Date(now()).toISOString(), acceptedAt: old?.acceptedAt ?? null, connectionId: old?.connectionId ?? null,
    };
    await storage.saveOutbox(entry);
    return entry;
  }
  const labelHash = (object) => (object[OBJECT_TYPE].labels.find((l) => l.startsWith('sha256-')) ?? '').slice(7) || null;

  async function queuePolicy(rule, issueKeys = null) {
    const old = await storage.getOutbox(policyObjectId(rule.digest));
    const site = await siteUrl();
    const pageUrl = rule.pageUrl ?? (site && rule.pageId ? `${site}/wiki/pages/viewpage.action?pageId=${rule.pageId}` : site);
    if (!pageUrl) return null;
    const audience = await audienceOf(rule);
    const object = policyObject({ rule, issueKeys: [...new Set([...(old?.issueKeys ?? []), ...(issueKeys ?? [])])], sequence: now(), pageUrl, siteWide: audience.readers === 'SITE' });
    await queue('policy', object, audience.readers);
    return audience;
  }

  /* Asked again at every write. The publisher's choice alone is not enough: a page with a view restriction, or one whose
     restrictions could not be read, is never opened to the site. */
  async function audienceOf(rule) {
    if (rule.audience !== 'SITE') return { readers: 'PUBLISHER', why: 'NOT_CHOSEN' };
    const unread = { open: false, why: 'UNVERIFIED' };
    const page = openToSite && rule.pageId ? await within(AUDIENCE_MS, openToSite(rule.pageId).catch(() => unread), unread) : unread;
    return page.open === true ? { readers: 'SITE', why: null } : { readers: 'PUBLISHER', why: page.why ?? 'UNVERIFIED' };
  }

  /* Rules written before readers were checked were open to the whole site. They are written again for the publisher only. */
  async function narrowOld(entries) {
    const old = entries.filter((e) => e.kind === 'policy' && !e.audience && siteReadable(e.object));
    if (!old.length) return entries;
    const reader = (await storage.getActiveRule())?.publishedBy;
    const narrowed = [];
    for (const e of old) {
      const doc = e.object[OBJECT_TYPE];
      const text = reader ? doc.content.text : 'Published spending rule.\nIts wording is not shared here.';
      const object = {
        ...e.object, updateSequenceNumber: now(), lastUpdatedAt: new Date(now()).toISOString(), permissions: reader ? only([reader]) : SITE,
        [OBJECT_TYPE]: { ...doc, content: { ...doc.content, text }, labels: ['spending-rule', `sha256-${contentHash(text)}`] },
      };
      narrowed.push(await storage.saveOutbox({ ...e, object, audience: 'PUBLISHER', hash: labelHash(object), state: 'PENDING', tries: 0, nextAt: 0, error: null }));
    }
    return entries.map((e) => narrowed.find((n) => n.id === e.id) ?? e);
  }

  /* Called when an approval is signed or withdrawn: the receipt, and the policy revision it links to. */
  async function publishDecision({ record, rule, request, clauseText, withdrawn = false }) {
    const site = await siteUrl();
    if (!site) return;
    await queuePolicy(rule, [record.body.issueKey]);
    await queue('decision', decisionObject({ record, rule, request, clauseText, withdrawn, sequence: now(), issueUrl: `${site}/browse/${record.body.issueKey}` }));
    await sync({ deadline: now() + 5000 });
  }
  async function publishPolicy(rule) {
    const audience = await queuePolicy(rule);
    await sync({ deadline: now() + 5000 });
    return audience;
  }

  async function settle(entry, error, connectionId) {
    // Written again meanwhile, for example as withdrawn: this answer is about the older copy and must not replace the newer one.
    const held = await storage.getOutbox(entry.id);
    if (held && (held.hash !== entry.hash || held.object.updateSequenceNumber !== entry.object.updateSequenceNumber)) return held;
    const at = now();
    const base = { ...entry, connectionId, tries: entry.tries + 1, attempts: entry.attempts + 1, retries: entry.retries + (entry.tries > 0 ? 1 : 0), lastTriedAt: new Date(at).toISOString() };
    if (!error) return storage.saveOutbox({ ...base, state: 'ACCEPTED', error: null, nextAt: 0, acceptedAt: new Date(at).toISOString() });
    const spent = base.tries >= MAX_TRIES;
    return storage.saveOutbox({ ...base, refusals: entry.refusals + 1, state: spent ? 'SET_ASIDE' : 'RETRYING', error, nextAt: spent ? 0 : at + BACKOFF_MS[base.tries - 1] });
  }

  /* Writes what is due, policies first so a receipt's parent exists, until the deadline. */
  async function sync({ deadline = now() + 20000 } = {}) {
    const connection = await storage.getConnection();
    if (!connection?.connectionId) return { connected: false, accepted: 0, refused: 0 };
    const due = (await narrowOld(await storage.listOutbox(1000)))
      .filter((e) => ['PENDING', 'RETRYING'].includes(e.state) && (e.nextAt ?? 0) <= now())
      .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'policy' ? -1 : 1));
    let accepted = 0;
    let refused = 0;
    for (let i = 0; i < due.length && now() < deadline; i += CHUNK) {
      const batch = due.slice(i, i + CHUNK);
      let result;
      try {
        result = tally(await graph.setObjects({ objects: batch.map((e) => e.object), connectionId: connection.connectionId }), batch.map((e) => e.id));
      } catch (err) {
        result = { accepted: [], rejected: [], error: String(err?.message ?? err).slice(0, 200) };
      }
      for (const entry of batch) {
        const refusal = result.error ?? result.rejected.find((r) => r.id === entry.id)?.error ?? null;
        await settle(entry, refusal, connection.connectionId);
        if (refusal) refused += 1; else accepted += 1;
      }
      // A failed call says nothing about single objects, so the rest waits for the next run.
      if (result.error) break;
    }
    return { connected: true, accepted, refused };
  }

  /* An administrator puts set-aside objects back in line and writes everything that waits, without the pause between tries. */
  async function requeue() {
    const all = await storage.listOutbox(1000);
    const aside = all.filter((e) => e.state === 'SET_ASIDE');
    for (const e of aside) await storage.saveOutbox({ ...e, state: 'PENDING', tries: 0, nextAt: 0 });
    for (const e of all) if (e.state === 'RETRYING' && e.nextAt > now()) await storage.saveOutbox({ ...e, nextAt: 0 });
    await sync({ deadline: now() + 10000 });
    return aside.length;
  }

  /* One object as the graph holds it now, compared with what was sent. */
  async function readBack(id) {
    const connection = await storage.getConnection();
    if (!connection?.connectionId) return { state: 'NOT_CONNECTED' };
    const sent = await storage.getOutbox(id);
    try {
      const key = { objectType: OBJECT_TYPE, externalId: id, connectionId: connection.connectionId };
      const res = await graph.getObjectByExternalId(key);
      if (!res?.success) return { state: 'UNREAD', error: String(res?.error ?? 'no answer').slice(0, 160) };
      if (!res.object) return { state: 'NOT_FOUND' };
      const o = res.object;
      // The graph answers with the document's own fields at the top level; the nested form is accepted too.
      const doc = o[OBJECT_TYPE] ?? o;
      const labels = doc.labels ?? [];
      const body = doc.content?.text;
      const hash = typeof body === 'string' ? contentHash(body) : labels.find((l) => l.startsWith('sha256-'))?.slice(7) ?? null;
      const linked = (o.associations?.set ?? (Array.isArray(o.associations) ? o.associations : [])).filter((a) => a.associationType === 'issueIdOrKeys').flatMap((a) => a.values ?? []);
      return {
        state: !hash || !sent ? 'READ' : hash === sent.hash ? 'MATCHES' : 'DIFFERS', hash, displayName: o.displayName ?? null, issues: [...new Set(linked)], labels,
        withdrawn: labels.includes('withdrawn') || /^Withdrawn/.test(o.displayName ?? ''), updatedAt: o.lastUpdatedAt ?? o.lastUpdated ?? null,
      };
    } catch (err) {
      return { state: 'UNREAD', error: String(err?.message ?? err).slice(0, 160) };
    }
  }

  /* The gate's second look at a receipt. A copy the graph never took says nothing. One it did take has to be read:
     a failed, late or empty answer could hide a withdrawal. */
  async function witness(record) {
    const id = decisionObjectId(record);
    const sent = await storage.getOutbox(id);
    if (isWithdrawn(sent?.object)) return 'WITHDRAWN';
    const connection = await storage.getConnection();
    if (sent?.state !== 'ACCEPTED' || !connection?.connectionId || sent.connectionId !== connection.connectionId) return 'NOT_WRITTEN';
    const found = await within(witnessMs, readBack(id), { state: 'UNREAD' });
    if (found.withdrawn) return 'WITHDRAWN';
    return ['MATCHES', 'DIFFERS'].includes(found.state) ? found.state : 'READ_FAILED';
  }

  async function indexed(id) {
    const connection = await storage.getConnection();
    if (!connection?.connectionId) return null;
    try {
      const res = await graph.getObjectIndexStatusByExternalId({ objectType: OBJECT_TYPE, externalId: id, connectionId: connection.connectionId });
      return res?.success ? res.status : null;
    } catch { return null; }
  }

  /* The counts an administrator sees. `newest` accepted objects are read back live. */
  async function status({ newest = 4 } = {}) {
    const connection = await storage.getConnection();
    const all = await storage.listOutbox(1000);
    const count = (state, kind = null) => all.filter((e) => e.state === state && (!kind || e.kind === kind)).length;
    const sum = (k) => all.reduce((n, e) => n + (e[k] ?? 0), 0);
    const recent = all.filter((e) => e.state === 'ACCEPTED').sort((a, b) => String(b.acceptedAt).localeCompare(String(a.acceptedAt))).slice(0, newest);
    return {
      connected: Boolean(connection?.connectionId), connectedAt: connection?.at ?? null,
      objects: all.length, policies: all.filter((e) => e.kind === 'policy').length, decisions: all.filter((e) => e.kind === 'decision').length,
      accepted: count('ACCEPTED'), pending: count('PENDING'), retrying: count('RETRYING'), setAside: count('SET_ASIDE'),
      attempts: sum('attempts'), refusals: sum('refusals'), retries: sum('retries'),
      problems: all.filter((e) => ['RETRYING', 'SET_ASIDE'].includes(e.state)).slice(0, 5)
        .map((e) => ({ id: e.id, kind: e.kind, state: e.state, tries: e.tries, error: e.error, nextAt: e.nextAt ? new Date(e.nextAt).toISOString() : null })),
      readBack: connection?.connectionId ? await Promise.all(recent.map(async (e) => ({ id: e.id, kind: e.kind, name: e.object.displayName, url: e.object.url, links: e.issueKeys.length, ...(await readBack(e.id)), index: await indexed(e.id) }))) : [],
    };
  }

  return { onConnectionChange, publishDecision, publishPolicy, sync, requeue, readBack, witness, status };
}

