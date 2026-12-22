// Fixed planning rates, integer-scaled so money comparisons stay exact.
export const FX_RATES = Object.freeze({ USD: 1, EUR: 1.08, GBP: 1.27 });
export const FX_NOTE = 'Fixed planning rates built into the app, not market rates.';

/* Rate in hundredths of a dollar, or null for a currency that is not listed. */
export const fxScale = (currency) => (Object.hasOwn(FX_RATES, currency) ? Math.round(FX_RATES[currency] * 100) : null);

/* Both scales for comparing `from` money against `to` money, or null when it cannot be done. */
export function fxPair(from, to) {
  if (from && from === to) return { from: 1, to: 1 };
  const a = fxScale(from);
  const b = fxScale(to);
  return a && b ? { from: a, to: b } : null;
}

export const fxUsed = (from, to) => ({ from, to, rate: Math.round((fxScale(from) / fxScale(to)) * 1e6) / 1e6 });

/* Rounded to cents; null when the amount or either currency cannot be used. */
export function toCurrency(amount, from, to) {
  const pair = fxPair(from, to);
  if (!pair || !Number.isFinite(amount)) return null;
  return Math.round((Math.round(amount * 100) * pair.from) / pair.to) / 100;
}
