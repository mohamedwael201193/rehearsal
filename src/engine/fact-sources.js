// Where each fact about a request came from, in the words every receipt uses. Pure and browser-safe.
export const SOURCE_WORDS = {
  field: 'Jira field', line: 'labelled line in the description', summary: 'extracted from summary',
  description: 'extracted from description', comment: 'extracted from comment',
};
export const FACT_NAMES = { amount: 'Amount', vendor: 'Vendor name', vendorStatus: 'Vendor status', category: 'Category', approverMention: 'Approver mentioned' };
const ORDER = Object.keys(SOURCE_WORDS);
export const isExtracted = (from) => ['summary', 'description', 'comment'].includes(from);

/* { counts: { amount: { 'Jira field': 3 } }, extracted: [{ requestId, fact, source }] }, or null when nothing is recorded.
   The words of an issue are never copied here, because a receipt can be read by more people than the issue. */
export function factSourcesOf(requests = []) {
  const counts = {};
  const extracted = [];
  for (const request of [...requests].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    for (const fact of Object.keys(FACT_NAMES)) {
      const from = request.factSources?.[fact]?.from;
      if (!SOURCE_WORDS[from]) continue;
      const words = SOURCE_WORDS[from];
      (counts[fact] ??= {})[words] = (counts[fact][words] ?? 0) + 1;
      if (isExtracted(from)) extracted.push({ requestId: request.id, fact, source: words });
    }
  }
  return Object.keys(counts).length ? { counts, extracted } : null;
}

/* [label, value] rows such as ['Amount: extracted from description', 2]. */
export function sourceRows(requests) {
  const found = factSourcesOf(requests);
  if (!found) return [];
  return Object.keys(FACT_NAMES).filter((f) => found.counts[f]).flatMap((fact) => ORDER.map((k) => SOURCE_WORDS[k])
    .filter((words) => found.counts[fact][words]).map((words) => [`${FACT_NAMES[fact]}: ${words}`, found.counts[fact][words]]));
}

/* { amount: 'extracted from description' } for one request, only when something was taken from ordinary words. */
export function sourcesOf(request) {
  const entries = Object.entries(request?.factSources ?? {}).filter(([fact, s]) => FACT_NAMES[fact] && SOURCE_WORDS[s?.from]);
  return entries.some(([, s]) => isExtracted(s.from)) ? Object.fromEntries(entries.map(([fact, s]) => [fact, SOURCE_WORDS[s.from]])) : null;
}

/* Lines for one request, with the words that were read. Shown only beside the request itself. */
export function sourceLines(request) {
  const lines = Object.keys(FACT_NAMES).filter((f) => isExtracted(request?.factSources?.[f]?.from)).map((fact) => {
    const { from, quote } = request.factSources[fact];
    const value = fact === 'approverMention' ? ` (${request.approverMention.who}, ${request.approverMention.state === 'approved' ? 'said to have approved; not counted as a decision' : 'approval still to be given'})` : '';
    return `${FACT_NAMES[fact]} ${SOURCE_WORDS[from]}${value}: “${quote}”`;
  });
  for (const [fact, why] of Object.entries(request?.unclearFacts ?? {})) lines.push(`${FACT_NAMES[fact]} not taken from the text: ${why}.`);
  return lines;
}
