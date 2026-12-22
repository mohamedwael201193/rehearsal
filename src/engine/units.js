// Shared wording for thresholds, units and approvers. Pure and browser-safe.

export const THRESHOLD_UNITS = ['amount', 'percent', 'days', 'hours', 'cap'];
export const APPROVERS = [
  'CFO', 'VP Sales', 'Manager', 'Ops Lead', 'CEO', 'COO', 'CTO', 'CIO', 'CISO', 'CMO', 'CPO', 'CRO', 'CHRO', 'DPO',
  'Director', 'Legal', 'Security', 'Procurement', 'Department Head', 'IT Admin', 'HR',
];
export const GOAL_HEALTH_LABELS = { ON_TRACK: 'on track', AT_RISK: 'at risk', OFF_TRACK: 'off track' };

const number = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });

/* "$5,000", "€5,000"; any other currency is written with its code. */
export function formatMoney(value, currency = 'USD') {
  const code = currency || 'USD';
  if (code === 'USD') return `$${number(value)}`;
  if (code === 'EUR') return `€${number(value)}`;
  if (code === 'GBP') return `£${number(value)}`;
  return `${code} ${number(value)}`;
}

/* "15%", "10 days", "2 weeks (14 days)", "8 hours", "€5,000", "$150 per person", "£40 per month". */
export function formatThreshold(value, unit = 'amount', { currency = 'USD', per = null, weeks = false, period = null, scope = null } = {}) {
  if (unit === 'cap') {
    return `${formatMoney(value, currency)}${period ? ` per ${period}` : ''}${scope ? ` (${scope === 'all' ? 'company' : scope} total)` : ''}`;
  }
  if (unit === 'percent') return `${Number(value)}%`;
  const count = (n, word) => `${number(n)} ${Number(n) === 1 ? word : `${word}s`}`;
  if (unit === 'days') {
    return weeks && Number(value) % 7 === 0 ? `${count(value / 7, 'week')} (${count(value, 'day')})` : count(value, 'day');
  }
  if (unit === 'hours') return count(value, 'hour');
  if (unit !== 'amount') throw new TypeError(`Unknown unit: ${unit}`);
  return `${formatMoney(value, currency)}${per ? ` per ${per}` : ''}`;
}

/* Every bound a compiled clause sets, ready to show or edit. */
export function clauseThresholds(clause) {
  const out = [];
  for (const unit of THRESHOLD_UNITS) {
    const range = clause?.conditions?.[unit];
    if (!range) continue;
    const currency = unit === 'amount' || unit === 'cap' ? range.currency ?? 'USD' : null;
    const per = unit === 'amount' ? range.per ?? null : null;
    for (const field of ['min', 'max']) {
      if (range[field] === null || range[field] === undefined) continue;
      const weeks = Boolean(clause.tokens?.some((t) => t.type === unit && t.field === field && t.scope !== 'exception' && t.weeks));
      out.push({
        clauseId: clause.id, unit, field, value: range[field], inclusive: range[`${field}Inclusive`], currency, per,
        ...(unit === 'cap' && { period: range.period, scope: range.scope }),
        label: formatThreshold(range[field], unit, { currency: currency ?? 'USD', per, weeks, period: range.period, scope: range.scope }),
      });
    }
  }
  return out;
}
