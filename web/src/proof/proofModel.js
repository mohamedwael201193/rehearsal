// Pure content of the proof wall: the build record and the requests the draft would change.
import { shapeOf, verdictWords } from '../workspace/model.js';
import { platformFigure } from '../stage/stageModel.js';

/* Fewer changes than this read better as a still list than as a moving band. */
export const MARQUEE_MIN = 8;

export function checks(proof) {
  const run = (record) => ({ figure: `${record.passed}/${record.total}`, ok: record.total > 0 && record.passed === record.total });
  const platform = platformFigure(proof);
  return [
    { id: 'tests', ...run(proof.tests), title: 'tests passing', source: 'Recorded from npm test' },
    ...(proof.fuzz ? [{
      id: 'fuzz',
      figure: proof.fuzz.cases.toLocaleString('en-US'),
      ok: proof.fuzz.cases > 0 && proof.fuzz.passed === proof.fuzz.cases,
      title: 'fuzz invariants passing',
      source: `Seeded property suite (seed ${proof.fuzz.seed})`,
    }] : []),
    { id: 'verify', ...run(proof.verify), title: 'verifier checks passing', source: 'Recorded from npm run verify' },
    ...(proof.attacks ? [{
      id: 'attacks', figure: `${proof.attacks.blocked}/${proof.attacks.total}`, ok: proof.attacks.total > 0 && proof.attacks.blocked === proof.attacks.total,
      title: 'attacks on the approval gate blocked', source: 'Recorded from npm run attacks',
    }] : []),
    { id: 'platform', figure: platform.value, ok: true, title: platform.label, source: platform.source },
    {
      id: 'hosts', figure: String(proof.externalHosts), ok: proof.externalHosts === 0,
      title: 'external hosts declared', source: 'Read from manifest.yml',
    },
  ];
}

export function changedRows(result, requests, first) {
  const byId = new Map(requests.map((r) => [r.id, r]));
  return result.traces
    .filter((t) => t.flipped && byId.has(t.requestId))
    .map((t) => {
      const request = byId.get(t.requestId);
      return {
        id: t.requestId,
        key: request.key,
        amount: request.amount, percent: request.percent, days: request.days, attendees: request.attendees,
        currency: request.currency,
        before: verdictWords(t.previousOutcome, first) ?? 'No record',
        after: verdictWords(t.rehearsedOutcome, first),
        kind: shapeOf(t),
      };
    })
    .sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }));
}

/* Two rows taking turns, so neighbouring keys are never stacked on one another. */
export const twoRows = (rows) => [rows.filter((_, i) => i % 2 === 0), rows.filter((_, i) => i % 2 === 1)];
