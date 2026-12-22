// Re-checks counts, uniqueness and the split rule of locked-40.json and dev-40.json.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const load = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8')).sentences;
const locked = load('./locked-40.json');
const dev = load('./dev-40.json');
const all = [...locked, ...dev];
const hash = (s) => createHash('sha256').update(s.sentence, 'utf8').digest('hex');
const sorted = [...all].sort((a, b) => (hash(a) < hash(b) ? -1 : 1));
const ids = (list) => list.map((s) => s.id).sort().join();

const perDocument = {};
for (const s of all) perDocument[s.source.url] = (perDocument[s.source.url] ?? 0) + 1;
const rules = (list) => list.filter((s) => s.statesSpendingRule).length;

const checks = {
  'locked has 40': locked.length === 40,
  'dev has 40': dev.length === 40,
  'sentences unique': new Set(all.map((s) => s.sentence)).size === 80,
  'ids unique': new Set(all.map((s) => s.id)).size === 80,
  'locked is first 40 by digest': ids(locked) === ids(sorted.slice(0, 40)),
  'dev is last 40 by digest': ids(dev) === ids(sorted.slice(40)),
  'at least 10 documents': Object.keys(perDocument).length >= 10,
  'at most 10 per document': Object.values(perDocument).every((n) => n <= 10),
  'expected is null exactly for non-rules': all.every((s) => (s.expected === null) === !s.statesSpendingRule),
};

for (const [name, ok] of Object.entries(checks)) console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`);
console.log(`rules/non-rules: locked ${rules(locked)}/${40 - rules(locked)}, dev ${rules(dev)}/${40 - rules(dev)}`);
process.exitCode = Object.values(checks).every(Boolean) ? 0 : 1;
