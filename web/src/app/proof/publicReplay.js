// The same what-if as scripts/replay-public-records.mjs, run here. The script itself reads files, so it cannot be imported.
import { compilePolicy } from '../../../../src/engine/policy-compiler.js';
import { replay } from '../../../../src/engine/replay-engine.js';
import dataset from '../../../../data/public/dc-purchase-orders-2025-03.json';

export const TODAY = ['Purchases up to $10,000 are auto-approved.', 'Purchases over $100,000 need VP approval.', 'Everything else goes to Finance.'].join('\n');
export const DRAFT = ['Purchases up to $25,000 are auto-approved.', 'Purchases over $100,000 need VP approval.', 'Everything else goes to Finance.'].join('\n');

/* The expected answers, worked out without the engine. */
const plain = (low) => (amount) => (amount <= low ? 'AUTO_APPROVED' : amount > 100000 ? 'NEEDS_VP' : 'NEEDS_FINANCE');

export function runPublicReplay() {
  const { records } = dataset;
  const requests = records.map((r) => ({
    id: r.order, key: r.order, amount: r.amount, currency: 'USD', teams: r.agency ? [r.agency] : null,
    teamProvenance: r.agency ? 'PUBLIC_RECORD' : 'UNKNOWN', vendorStatus: null, category: null,
    recurring: false, emergency: false, goalLinked: null, goals: [], previousOutcome: null,
  }));
  const result = replay({ draft: compilePolicy(DRAFT), baseline: compilePolicy(TODAY), requests });
  const answer = new Map(result.traces.map((t) => [t.requestId, t.rehearsedOutcome]));
  const before = plain(10000), after = plain(25000);
  const cells = records.map((r) => ({ id: r.order, amount: r.amount, agrees: answer.get(r.order) === after(r.amount), changed: before(r.amount) !== after(r.amount) }));
  return {
    cells,
    records: records.length,
    agree: cells.filter((c) => c.agrees).length,
    changed: result.summary.flipped,
    amount: result.summary.flippedAmount,
    undecided: result.summary.undecided,
    publisher: dataset.publisher,
    licence: dataset.licence,
    licenceUrl: dataset.licenceUrl,
    source: dataset.source,
  };
}
