// Picks sentences from the plain text of a policy without a person choosing: node select.mjs <policy.txt> [count]
// Rule: whole sentences of 6 to 50 words that name a purchase and either an amount of money or a duty, approval,
// limit or ban, and that do not open by pointing back at an earlier sentence. The lowest SHA-256 digests win.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const TOPIC = /\b(?:purchas\w*|procure\w*|orders?|requisitions?|quot(?:e|es|ation|ations)|bids?|tenders?|spend(?:ing)?|expenditures?|expenses?|costs?|invoices?|cards?|p-?cards?|contracts?|suppliers?|vendors?|reimburs\w*)\b/i;
const DUTY = /[$€£]\s?\d|\b(?:must|shall|should|cannot|(?:may|can|will)\s+(?:not|only)|require[sd]?|approved|approval|authori[sz](?:ed|ation)|prohibited|permitted|allowed)\b/i;
const POINTS_BACK = /^(?:this|these|those|such|it|they|he|she|their|its|the above|the following|for example|e\.g)\b/i;

export function sentencesOf(text) {
  const paragraphs = text.replace(/\r/g, '').replace(/\f/g, '\n\n').replace(/[ \t]+/g, ' ').split(/\n\s*\n|\n(?=\s*(?:[•●○▪–\-*]|\(?[a-z0-9]{1,3}[.)]|\d+(?:\.\d+)+\.?)\s)/i);
  return paragraphs.flatMap((p) => p.replace(/\s+/g, ' ').trim()
    .replace(/^(?:[•●○▪–\-*]|\(?[a-z0-9]{1,3}[.)]|\d+(?:\.\d+)+\.?)\s+/i, '')
    .replace(/\b(e\.g|i\.e|etc|No|Inc|vs|approx|U\.S|Dr|Mr|Mrs|Ms)\.\s/g, '$1.\u0001')
    .split(/(?<=[.!?]["”)]?)\s+(?=[“"(]?\p{Lu}|£|\$|€)/u)
    .map((s) => s.replaceAll('\u0001', ' ').trim()));
}

export function selectable(s) {
  const count = s.split(' ').length;
  return count >= 6 && count <= 50 && /^[“"(]?[\p{Lu}£$€]/u.test(s) && /[.!]["”)]?$/.test(s) && !/\.{3}|https?:|@|\|/.test(s)
    && TOPIC.test(s) && DUTY.test(s) && !POINTS_BACK.test(s);
}

export function select(text, count = 5) {
  const digest = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
  return [...new Set(sentencesOf(text).filter(selectable))].sort((a, b) => (digest(a) < digest(b) ? -1 : 1)).slice(0, count);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const s of select(readFileSync(process.argv[2], 'utf8'), Number(process.argv[3] ?? 5))) console.log(s);
}
