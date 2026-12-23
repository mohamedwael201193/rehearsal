import { randomBytes } from 'node:crypto';
// Persistence over the Forge KVS client from @forge/kvs ({get, set, query}), injected.
import { RESERVED_KEYS } from './http.js';

const MAX_VALUE_BYTES = 240 * 1024;
const TIME_BASE = 1e13;

export class StorageError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const bad = (message) => new StorageError('BAD_INPUT', message);
const safe = (s) => String(s).replace(/[^a-zA-Z0-9:._-]/g, '_');
const ACCOUNT_ID = /^[a-zA-Z0-9:_-]{1,128}$/;
const validAccount = (id) => ACCOUNT_ID.test(id) && !RESERVED_KEYS.has(id);

export function text(value, name, max, { optional = false } = {}) {
  if (value == null || value === '') {
    if (optional) return '';
    throw bad(`${name} is required.`);
  }
  if (typeof value !== 'string') throw bad(`${name} must be a string.`);
  if (value.length > max) throw bad(`${name} is longer than ${max} characters.`);
  return value;
}

export function createStorage({ kvs, now = Date.now, beginsWith = (value) => ({ condition: 'BEGINS_WITH', values: [value] }) }) {
  const need = () => {
    if (!kvs) throw new StorageError('STORAGE_UNAVAILABLE', 'App storage is not configured in this deployment.');
    return kvs;
  };

  async function put(key, value) {
    if (Buffer.byteLength(JSON.stringify(value), 'utf8') > MAX_VALUE_BYTES) {
      throw new StorageError('TOO_LARGE', 'The record is larger than the 240 KiB storage limit.');
    }
    await need().set(key, value);
    return value;
  }

  async function list(prefix, limit, cap = 50) {
    const max = Math.min(Math.max(1, Math.trunc(limit) || 20), cap);
    const out = [];
    let cursor;
    do {
      let q = need().query().where('key', beginsWith(prefix)).limit(Math.min(100, max - out.length));
      if (cursor) q = q.cursor(cursor);
      const page = await q.getMany();
      out.push(...page.results);
      cursor = page.nextCursor;
    } while (cursor && out.length < max);
    return out.map((r) => r.value);
  }

  // Inverted milliseconds, so ascending key order is newest first and no index is needed.
  const timeKey = (prefix, suffix) => `${prefix}${String(TIME_BASE - now()).padStart(14, '0')}:${safe(suffix).slice(0, 40)}`;
  const iso = () => new Date(now()).toISOString();

  return {
    async saveRehearsal({ title, policyText, by }) {
      const record = {
        title: text(title, 'title', 200), policyText: text(policyText, 'policyText', 20000),
        by: text(by, 'by', 128), at: iso()
      };
      if (!validAccount(record.by)) throw bad('by has unsupported characters.');
      return put(timeKey(`rehearsal:${record.by}#`, 'r'), record);
    },
    // Private to the person who saved them: policy text may describe requests others cannot see.
    async listRehearsals(by, limit = 20) {
      if (!validAccount(text(by, 'by', 128))) return [];
      return list(`rehearsal:${by}#`, limit);
    },

    async saveOverride({ accountId, teams, by }) {
      if (!validAccount(text(accountId, 'accountId', 128))) throw bad('accountId has unsupported characters.');
      if (!Array.isArray(teams) || teams.length > 25) throw bad('teams must be a list of at most 25 names.');
      // An empty list clears the override.
      const record = {
        accountId, teams: [...new Set(teams.map((t) => text(t, 'team name', 100).trim()).filter(Boolean))],
        by: text(by, 'by', 128), at: iso()
      };
      // Log first, so no change is stored without a record of who made it.
      await put(timeKey('overridelog:', accountId), record);
      return put(`override:${accountId}`, record);
    },
    async getOverrides(accountIds) {
      const wanted = [...new Set(accountIds)].filter(validAccount);
      const out = {};
      for (let i = 0; i < wanted.length; i += 10) {
        await Promise.all(wanted.slice(i, i + 10).map(async (id) => {
          const record = await need().get(`override:${id}`);
          if (record?.teams?.length) out[id] = record;
        }));
      }
      return out;
    },

    async saveSampleKeys(projectKey, keys) {
      return put(`sample:${safe(projectKey)}`, { keys });
    },
    async getSampleKeys(projectKey) {
      return (await need().get(`sample:${safe(projectKey)}`))?.keys ?? [];
    },

    async saveReceipt(record) {
      if (!record || typeof record !== 'object') throw bad('A receipt record is required.');
      text(record.receiptHash, 'receiptHash', 100);
      return put(timeKey('receipt:', record.receiptHash), record);
    },
    listReceipts: (limit = 20) => list('receipt:', limit),

    async saveActiveRule(rule) {
      if (!rule || typeof rule !== 'object') throw bad('An active rule record is required.');
      text(rule.policyText, 'policyText', 20000);
      return put('active-rule:current', {
        policyText: rule.policyText,
        knownTeams: (Array.isArray(rule.knownTeams) ? rule.knownTeams : [])
          .filter((t) => typeof t === 'string' && t && t.length <= 100).slice(0, 100),
        readings: rule.readings && typeof rule.readings === 'object' ? rule.readings : {},
        digest: text(rule.digest, 'digest', 120),
        pageId: text(rule.pageId, 'pageId', 100, { optional: true }) || null,
        pageUrl: text(rule.pageUrl, 'pageUrl', 1000, { optional: true }) || null,
        projectKey: text(rule.projectKey, 'projectKey', 60, { optional: true }) || null,
        publishedAt: rule.publishedAt || iso(),
        publishedBy: text(rule.publishedBy, 'publishedBy', 128, { optional: true }) || null,
      });
    },
    async getActiveRule() {
      return (await need().get('active-rule:current')) ?? null;
    },

    // The signing key lives in Forge's encrypted secret store. It is made once and is never returned to a screen.
    async getSigningKey() {
      return (await need().getSecret('approval-signing-key'))?.key ?? null;
    },
    async ensureSigningKey() {
      const held = await this.getSigningKey();
      if (held) return held;
      // Two first approvals at once: the second write is refused and both use the key that was stored.
      try {
        await need().setSecret('approval-signing-key', { key: randomBytes(32).toString('hex') }, { keyPolicy: 'FAIL_IF_EXISTS' });
      } catch { /* another call made it */ }
      const key = await this.getSigningKey();
      if (!key) throw new StorageError('STORAGE_UNAVAILABLE', 'The signing key could not be stored.');
      return key;
    },
    async getApprovals(issueKey) {
      return (await need().get(`approval:${safe(text(issueKey, 'issueKey', 60))}`))?.records ?? [];
    },
    async saveApprovals(issueKey, records) {
      return put(`approval:${safe(text(issueKey, 'issueKey', 60))}`, { records: records.slice(-20) });
    },
    async getGateFacts(issueKey) {
      return (await need().get(`gatefacts:${safe(text(issueKey, 'issueKey', 60))}`)) ?? null;
    },
    async saveGateFacts(issueKey, record) {
      return put(`gatefacts:${safe(text(issueKey, 'issueKey', 60))}`, record);
    },
    // { roleKey: { name, teamId, teamName } }: the Atlassian team that approves for each role in the rule.
    async getApprovers() {
      return (await need().get('approvers:current'))?.roles ?? {};
    },
    async saveApprovers(roles, by) {
      const record = { roles, by: text(by, 'by', 128), at: iso() };
      await put(timeKey('approverslog:', 'set'), record);
      return put('approvers:current', record);
    },
    // Newest first, one per attempt, so a blocked attempt stays on record.
    async saveGateDecision(record) {
      return put(timeKey('gatelog:', record.issueKey ?? 'none'), { ...record, at: iso() });
    },
    listGateDecisions: (limit = 20) => list('gatelog:', limit, 300),

    // What the models answered for a sentence, and what was settled. The browser names a sentence; the reading itself is only
    // ever read from here.
    async saveProposal(key, proposal) {
      return put(`readings2:${safe(key)}`, proposal);
    },
    async getProposals(keys) {
      const found = await Promise.all(keys.map(async (key) => [key, await need().get(`readings2:${safe(key)}`)]));
      return Object.fromEntries(found.filter(([, v]) => v));
    },

    async getConnection() {
      return (await need().get('twgconn:current')) ?? null;
    },
    async saveConnection(record) {
      return put('twgconn:current', { ...record, at: iso() });
    },
    async deleteConnection() {
      return need().delete('twgconn:current');
    },
    // The outbox: one record per object to write to Teamwork Graph, kept with its own history of attempts.
    async getOutbox(id) {
      return (await need().get(`twgout:${safe(id)}`)) ?? null;
    },
    async saveOutbox(entry) {
      return put(`twgout:${safe(entry.id)}`, entry);
    },
    listOutbox: (limit = 500) => list('twgout:', limit, 1000),

    async saveDigest(digest) {
      return put('digest:current', digest);
    },
    async getDigest() {
      return (await need().get('digest:current')) ?? null;
    },
    async saveDigestDelivery(record) {
      return put('digest-delivery:current', record);
    },
    async getDigestDelivery() {
      return (await need().get('digest-delivery:current')) ?? null;
    },
    // One per viewer: issue keys and goal keys only.
    async saveGoalSnapshot(viewerId, links) {
      if (!validAccount(text(viewerId, 'viewerId', 128))) throw bad('viewerId has unsupported characters.');
      return put(`goalsnap:${viewerId}`, { links });
    },
    async getGoalSnapshot(viewerId) {
      if (!validAccount(text(viewerId, 'viewerId', 128))) return null;
      return (await need().get(`goalsnap:${viewerId}`)) ?? null;
    },

    // One record per issue key, overwritten on repeat events so retries are idempotent.
    async saveDriftRecord(issueKey, record) {
      const key = text(issueKey, 'issueKey', 60);
      if (!record || typeof record !== 'object') throw bad('A drift record is required.');
      return put(`drift:${safe(key)}`, { ...record, issueKey: key, recordedAt: record.recordedAt || iso() });
    },
    async getDriftRecord(issueKey) {
      const key = text(issueKey, 'issueKey', 60);
      return (await need().get(`drift:${safe(key)}`)) ?? null;
    },
    listDriftRecords: (limit = 50) => list('drift:', limit, 1000)
  };
}
