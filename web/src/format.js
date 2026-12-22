export const VERDICTS = ['REFUSED', 'NEEDS_VP', 'NEEDS_FINANCE', 'AUTO_APPROVED', 'UNDECIDED'];
export const VERDICT_LABEL = {
  REFUSED: 'Refused', NEEDS_VP: 'VP', NEEDS_FINANCE: 'Finance', AUTO_APPROVED: 'Approved', UNDECIDED: 'Undecided',
};
export const DIRECTION_LABEL = {
  LOOSENED: 'Loosened', TIGHTENED: 'Tightened', NEWLY_BLOCKED: 'Refused', UNCHANGED: 'Unchanged', UNRESOLVED: 'Undecided',
};
export const verdictLabel = (verdict, first) => (verdict === 'NEEDS_FINANCE' && first) || (VERDICT_LABEL[verdict] ?? 'No earlier answer');

const whole = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const cents = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 });
export function formatMoney(amount, currency = 'USD') {
  if (!Number.isFinite(amount)) return 'Amount unknown';
  if (currency && currency !== 'USD') return `${amount.toLocaleString('en-US')} ${currency}`;
  return (Number.isInteger(amount) ? whole : cents).format(amount);
}
export const money = formatMoney;

export const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

export function formatDateTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.toISOString().slice(0, 10)} ${date.toISOString().slice(11, 16)} UTC`;
}
export const formatDate = (iso) => formatDateTime(iso).slice(0, 10);
