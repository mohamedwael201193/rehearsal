#!/usr/bin/env node
// Replays spending rules over 581 real public purchase orders. Run: npm run replay:public
// The records hold no approvals, so "today" is a rule set too: the limits below come from the law.
// Every engine answer is compared with a separate, plain calculation that does not use the engine.
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { compilePolicy } from '../src/engine/policy-compiler.js';
import { computeGraphImpact, replay } from '../src/engine/replay-engine.js';

const DATA = new URL('../data/public/dc-purchase-orders-2025-03.json', import.meta.url);
export const dataset = JSON.parse(readFileSync(DATA, 'utf8'));

// The amounts are real limits in the D.C. Code. Who approves at each level is our wording, not the District's.
export const LIMITS = [
  { amount: 10000, meaning: 'ceiling for a noncompetitive process', url: 'https://code.dccouncil.gov/us/dc/council/code/sections/2-354.07' },
  { amount: 100000, meaning: 'small purchase ceiling', url: 'https://code.dccouncil.gov/us/dc/council/code/sections/2-354.07' },
  { amount: 1000000, meaning: 'contracts that go to the Council', url: 'https://code.dccouncil.gov/us/dc/council/code/sections/1-204.51' },
];
export const TODAY = [
  'Purchases up to $10,000 are auto-approved.',
  'Purchases over $100,000 need VP approval.',
  'Everything else goes to Finance.',
].join('\n');
// Our own what-if. The District has not proposed it.
export const DRAFT = [
  'Purchases up to $25,000 are auto-approved.',
  'Purchases over $100,000 need VP approval.',
  'Everything else goes to Finance.',
].join('\n');
const SCHOOLS = 'District of Columbia Public Schools';
export const TEAM_DRAFT = [
  `${SCHOOLS} purchases up to $50,000 are auto-approved.`,
  DRAFT,
].join('\n');

/* A public record as a request. The publishing agency stands in for the requester's team. */
export const toRequest = (r) => ({
  id: r.order,
  key: r.order,
  summary: r.commodity ?? '',
  amount: r.amount,
  currency: 'USD',
  teams: r.agency ? [r.agency] : null,
  teamProvenance: r.agency ? 'PUBLIC_RECORD' : 'UNKNOWN',
  vendorStatus: null,
  category: null,
  recurring: false,
  emergency: false,
  goalLinked: null,
  goals: [],
  previousOutcome: null,
});

/* The expected answers, worked out without the engine. */
const byAmount = (low) => (r) => (r.amount <= low ? 'AUTO_APPROVED' : r.amount > 100000 ? 'NEEDS_VP' : 'NEEDS_FINANCE');
export const expected = {
  today: byAmount(10000),
  draft: byAmount(25000),
  team: (r) => {
    const usual = byAmount(25000)(r);
    if (r.amount > 50000) return usual;
    if (r.agency === null) return usual === 'AUTO_APPROVED' ? usual : 'UNDECIDED';
    return r.agency === SCHOOLS ? 'AUTO_APPROVED' : usual;
  },
};

export function run() {
  const { records } = dataset;
  const requests = records.map(toRequest);
  const knownTeams = [...new Set(records.map((r) => r.agency).filter(Boolean))].sort();
  const compile = (text) => compilePolicy(text, { knownTeams });
  const [today, draft, team] = [TODAY, DRAFT, TEAM_DRAFT].map(compile);
  const unread = [today, draft, team].flatMap((ast) => ast.clauses.filter((c) => c.kind === 'unparsed'));
  if (unread.length) throw new Error(`Not understood: ${unread[0].rawText}`);

  const byOrder = new Map(records.map((r) => [r.order, r]));
  const check = (result, want) => result.traces.filter((t) => t.rehearsedOutcome === want(byOrder.get(t.requestId))).length;
  const change = replay({ draft, baseline: today, requests });
  const withTeam = replay({ draft: team, baseline: today, requests });
  const impact = computeGraphImpact({ draft: team, baseline: today, requests });
  return {
    records: records.length,
    today: { agree: check(replay({ draft: today, requests }), expected.today) },
    draft: {
      agree: check(change, expected.draft),
      changed: change.summary.flipped,
      amount: change.summary.flippedAmount,
      undecided: change.summary.undecided,
      outcomes: change.summary.byOutcome,
      finance: change.finance,
      expectedChanged: records.filter((r) => expected.today(r) !== expected.draft(r)).length,
      expectedCents: records.filter((r) => expected.today(r) !== expected.draft(r)).reduce((sum, r) => sum + Math.round(r.amount * 100), 0),
    },
    team: {
      agree: check(withTeam, expected.team),
      changed: withTeam.summary.flipped,
      amount: withTeam.summary.flippedAmount,
      undecided: impact.undecided.full,
      undecidedWithoutTeams: impact.undecided.withoutTeams,
    },
  };
}

/* Median time of one full replay of all records. */
export function speed(rounds = 25) {
  const requests = dataset.records.map(toRequest);
  const [draft, baseline] = [compilePolicy(DRAFT), compilePolicy(TODAY)];
  const times = Array.from({ length: rounds }, () => {
    const start = performance.now();
    replay({ draft, baseline, requests });
    return performance.now() - start;
  }).sort((a, b) => a - b);
  const ms = times[Math.floor(rounds / 2)];
  return { rounds, ms: Math.round(ms * 100) / 100, perSecond: Math.round(requests.length / (ms / 1000)) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = run();
  const s = speed();
  const money = (n) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  process.stdout.write([
    `${dataset.title}`,
    `${dataset.label}. ${dataset.publisher}, ${dataset.licence}.`,
    '',
    `Records: ${r.records} orders (${dataset.rows} source rows)`,
    `What-if: raise the automatic limit from $10,000 to $25,000`,
    `  ${r.draft.changed} of ${r.records} answers change, ${money(r.draft.amount)}; ${r.draft.undecided} undecided`,
    `  Finance reviews: ${r.draft.finance.before} to ${r.draft.finance.after}`,
    `  Engine agrees with the separate calculation on ${r.draft.agree} of ${r.records}`,
    `What-if: also give one agency a $50,000 limit (agency stands in for the team)`,
    `  ${r.team.changed} of ${r.records} answers change, ${money(r.team.amount)}`,
    `  Undecided: ${r.team.undecided} with the agency known, ${r.team.undecidedWithoutTeams} without it`,
    `  Engine agrees with the separate calculation on ${r.team.agree} of ${r.records}`,
    `Speed here: ${s.ms} ms per replay, median of ${s.rounds} (${s.perSecond.toLocaleString('en-US')} records a second)`,
    '',
    'Not in these records: approvals, goals and Teamwork Graph links. No goal effect is measured on them.',
    '',
  ].join('\n'));
}
