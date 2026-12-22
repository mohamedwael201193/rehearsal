// Pure figures for the counter stage, all taken from one replay result and the build record.
import { shapeOf } from '../workspace/model.js';

const byKey = (a, b) => String(a.key).localeCompare(String(b.key), 'en', { numeric: true });
export const KINDS = [
  ['loosened', 'loosened'], ['tightened', 'tightened'], ['refused', 'refused'],
  ['undecided', 'undecided'], ['same', 'unchanged'],
];

export function ticks(result, requests) {
  const traces = new Map(result.traces.map((t) => [t.requestId, t]));
  return [...requests].sort(byKey).map((r) => ({ id: r.id, key: r.key, kind: shapeOf(traces.get(r.id)) }));
}

export function stageFigures(result, requests) {
  const gap = result.audienceGap;
  const cents = requests.reduce((sum, r) => sum + (Number.isFinite(r.amount) && r.currency === 'USD' ? Math.round(r.amount * 100) : 0), 0);
  const list = ticks(result, requests);
  const affected = gap.covered.length + gap.missing.length + gap.unknown.length;
  return {
    changed: result.summary.flipped,
    total: result.summary.total,
    ticks: list,
    counts: KINDS.map(([kind, word]) => ({ kind, word, count: list.filter((t) => t.kind === kind).length })),
    dollars: result.summary.flippedAmount,
    allDollars: cents / 100,
    hasDollars: requests.some((r) => r.currency === 'USD' && Number.isFinite(r.amount)),
    undecided: result.summary.undecided,
    audience: {
      team: gap.announcementTeam,
      // With nobody checked there is no honest number of people missed.
      missed: !gap.announcementTeam || gap.status === 'UNKNOWN' ? null : gap.missing.length,
      unchecked: gap.unknown.length,
      affected,
    },
  };
}

export function platformFigure(proof) {
  if (proof.runsOnAtlassian === true) {
    return { value: 'Eligible', label: 'Runs on Atlassian', source: 'Confirmed by the Forge CLI' };
  }
  return {
    value: 'Forge',
    label: proof.externalHosts === 0 ? 'Hosted on Atlassian Forge, no external hosts declared' : 'Hosted on Atlassian Forge',
    source: 'Read from manifest.yml',
  };
}
