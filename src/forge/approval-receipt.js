// The signed approval receipt: HMAC-SHA256 over a canonical record, with a key only this app can read.
// A receipt is evidence of one approver's decision on one request under one published rule. Everything it is
// bound to is compared again at the gate, so a receipt that was forged, copied, edited or outlived is worth nothing.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { canonicalJson, sha256 } from '../engine/receipt.js';

export const APPROVAL_SCHEMA = 'rehearsal-approval/2';
export const FACTS_SCHEMA = 'rehearsal-graph-facts/1';
export const APPROVAL_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const FACTS_TTL_MS = 24 * 60 * 60 * 1000;

const mac = (secret, body) => createHmac('sha256', secret).update(canonicalJson(body)).digest('hex');

export function sign(secret, body) {
  if (typeof secret !== 'string' || secret.length < 32) throw new TypeError('A signing key is required.');
  return { body, signature: mac(secret, body) };
}

/* Constant time. Anything malformed is simply not signed. */
export function signatureValid(secret, record) {
  if (typeof secret !== 'string' || secret.length < 32) return false;
  if (!record?.body || typeof record.signature !== 'string' || !/^[0-9a-f]{64}$/.test(record.signature)) return false;
  let expected;
  try { expected = mac(secret, record.body); } catch { return false; }
  return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(record.signature, 'hex'));
}

/* Everything besides the amount that a sentence can depend on, and a digest of the whole description and the comments:
   what is being bought is often written only there. The amount is compared on its own, to say so by name. */
export function requestFactsHash(request) {
  const pick = ['summary', 'vendor', 'vendorStatus', 'category', 'percent', 'days', 'hours', 'attendees', 'cadence', 'recurring', 'emergency'];
  return sha256(canonicalJson({
    requester: request?.requester?.accountId ?? null,
    content: request?.contentDigest ?? null,
    ...Object.fromEntries(pick.map((k) => [k, request?.[k] ?? null])),
  }));
}

export const roleKey = (name) => String(name ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const receiptId = (record) => String(record?.signature ?? '').slice(0, 16);
const money = (amount, currency) => (amount == null ? 'no amount' : `${currency} ${Number(amount).toLocaleString('en-US')}`);

export const isOwnRequest = (request, accountId) => [request?.requester?.accountId, request?.creator].includes(accountId);

/* What is wrong with a receipt for this request now, in words a person can act on. Empty means it holds. */
export function receiptFailures(record, { secret, issueKey, rule, request, approvers, now }) {
  if (!signatureValid(secret, record)) return ['its signature is not valid'];
  const b = record.body;
  const failures = [];
  if (b.schema !== APPROVAL_SCHEMA) failures.push(b.schema === 'rehearsal-approval/1' ? 'it was signed before approvals covered the description and comments' : 'it is not an approval');
  if (b.issueKey !== issueKey) failures.push('it was signed for another issue');
  if (b.policyDigest !== rule.digest) failures.push('the published rule changed after approval');
  if (b.amount !== (request.amount ?? null) || b.currency !== (request.currency ?? 'USD')) {
    failures.push(`the amount changed after approval (signed for ${money(b.amount, b.currency)}, now ${money(request.amount, request.currency ?? 'USD')})`);
  }
  if (b.factsHash !== requestFactsHash(request)) failures.push('the request, its description or its comments changed after approval');
  if (isOwnRequest(request, b.approver)) failures.push('the requester cannot approve their own request');
  const held = approvers?.[b.role];
  if (!held?.teamId || held.teamId !== b.teamId) failures.push(`the team that approves for ${b.roleName} was changed`);
  if (!(Date.parse(b.expiresAt) > now)) failures.push('it has expired');
  return failures;
}
