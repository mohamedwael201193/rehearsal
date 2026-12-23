// Words that limit a sentence but are not a known category, tested against one request. Pure.
// The request data often cannot show them, so a sentence only stays open for a request that mentions them.
// `details` is the text of the issue. Only the approval gate fills it in, so that a word there cannot be overlooked.

const IGNORED = new Set(`a an the of for to in on at by with from as per and or nor not no non if when where which who whose that this these those
there it its their our your is are be been being was were has have had do does will would shall should must may can could any all each every some
such other more than over under above below into new also only involve involves involving include includes including relate relates related
purchase contract service good request order item spend spending expense cost`.split(/\s+/));

const fold = (word) => (word.length > 3 && word.endsWith('ies') ? `${word.slice(0, -3)}y`
  : /(?:ss|x|ch|sh)es$/.test(word) ? word.slice(0, -2)
    : word.length > 2 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word);
const words = (text) => String(text ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(fold);
const significant = (entry) => words(entry).filter((w) => !IGNORED.has(w));

/* true, false or 'unknown'. `assumed` says how it was read when the person gave no answer of their own:
   'mentioned' or 'notMentioned'. `hasAmount`: the sentence also has an amount. */
export function testOpenScope(request, entry, { hasAmount = false } = {}) {
  if (Array.isArray(request.scopes)) {
    const listed = request.scopes.some((s) => String(s).trim().toLowerCase() === entry.trim().toLowerCase());
    return { state: listed };
  }
  const wanted = significant(entry);
  // Nothing to look for: an amount sentence stays open, any other is not applied.
  if (!wanted.length) return hasAmount ? { state: 'unknown' } : { state: false, assumed: 'notMentioned' };
  const said = new Set(words(`${request.summary ?? ''} ${request.category ?? ''} ${request.vendor ?? ''} ${request.details ?? ''}`));
  return wanted.some((w) => said.has(w)) ? { state: 'unknown', assumed: 'mentioned' } : { state: false, assumed: 'notMentioned' };
}

/* One row per sentence and entry: how many requests were read each way. */
export function openScopeRows(ast, requests) {
  const rows = [];
  for (const clause of ast.clauses) {
    if (clause.enabled === false) continue;
    const sets = [clause.conditions, ...(clause.exceptions ?? []).map((x) => x.conditions)];
    for (const set of sets) {
      for (const text of set?.scopeText ?? []) {
        const row = { clauseId: clause.id, text, mentioned: 0, notMentioned: 0 };
        const hasAmount = Boolean(set.amount || set.cap);
        for (const request of requests) {
          const { assumed } = testOpenScope(request, text, { hasAmount });
          if (assumed) row[assumed] += 1;
        }
        if (row.mentioned || row.notMentioned) rows.push(row);
      }
    }
  }
  return rows;
}
