// Shared wording for thresholds, units and approvers. Pure and browser-safe.

export const THRESHOLD_UNITS = ['amount', 'percent', 'days'];
export const APPROVERS = ['CFO', 'VP Sales', 'Manager', 'Ops Lead'];
export const GOAL_HEALTH_LABELS = { ON_TRACK: 'on track', AT_RISK: 'at risk', OFF_TRACK: 'off track' };

const number = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });

/* "$5,000", "€5,000"; any other currency is written with its code. */
export function formatMoney(value, currency = 'USD') {
  const code = currency || 'USD';
  if (code === 'USD') return `$${number(value)}`;
  if (code === 'EUR') return `€${number(value)}`;
  return `${code} ${number(value)}`;
}

/* "15%", "10 days", "1 day", "€5,000", "$150 per person". */
export function formatThreshold(value, unit = 'amount', { currency = 'USD', per = null } = {}) {
  if (unit === 'percent') return `${Number(value)}%`;
  if (unit === 'days') return `${number(value)} ${Number(value) === 1 ? 'day' : 'days'}`;
  if (unit !== 'amount') throw new TypeError(`Unknown unit: ${unit}`);
  return `${formatMoney(value, currency)}${per === 'person' ? ' per person' : ''}`;
}

/* Every bound a compiled clause sets, ready to show or edit. */
export function clauseThresholds(clause) {
  const out = [];
  for (const unit of THRESHOLD_UNITS) {
    const range = clause?.conditions?.[unit];
    if (!range) continue;
    const currency = unit === 'amount' ? range.currency ?? 'USD' : null;
    const per = unit === 'amount' ? range.per ?? null : null;
    for (const field of ['min', 'max']) {
      if (range[field] === null || range[field] === undefined) continue;
      out.push({
        clauseId: clause.id, unit, field, value: range[field], inclusive: range[`${field}Inclusive`], currency, per,
        label: formatThreshold(range[field], unit, { currency: currency ?? 'USD', per }),
      });
    }
  }
  return out;
}
