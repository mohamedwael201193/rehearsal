// Fixed planning rates, integer-scaled so money comparisons stay exact.
export const FX_RATES = Object.freeze({ USD: 1, EUR: 1.08, GBP: 1.27 });
export const FX_NOTE = 'Fixed planning rates built into the app, not market rates.';

export const FX_RULE_NOTE = 'Planning rates written in the policy text, not market rates.';
export const FX_RATE_LIMITS = Object.freeze({ min: 0.01, max: 100, decimals: 4 });

/* The note that fits the rates actually used. */
export function fxNote(used = []) {
  const rule = used.some((fx) => fx?.source === 'rule');
  if (!rule) return FX_NOTE;
  return used.every((fx) => !fx || fx.source === 'rule') ? FX_RULE_NOTE : `${FX_RULE_NOTE} Rates not marked as set in the rule are built into the app.`;
}

/* Integer rate, or null for a currency that is not listed. `rates` are the ones set in the rule text:
   with them every scale is in ten-thousandths of a dollar, without them in hundredths. */
export function fxScale(currency, rates = null) {
  if (!Object.hasOwn(FX_RATES, currency)) return null;
  if (!rates) return Math.round(FX_RATES[currency] * 100);
  return Math.round((Object.hasOwn(rates, currency) ? rates[currency] : FX_RATES[currency]) * 10000);
}

/* Both scales for comparing `from` money against `to` money, or null when it cannot be done. */
export function fxPair(from, to, rates = null) {
  if (from && from === to) return { from: 1, to: 1 };
  const a = fxScale(from, rates);
  const b = fxScale(to, rates);
  return a && b ? { from: a, to: b } : null;
}

export const fxUsed = (from, to, rates = null) => ({
  from, to, rate: Math.round((fxScale(from, rates) / fxScale(to, rates)) * 1e6) / 1e6,
  ...(rates && (Object.hasOwn(rates, from) || Object.hasOwn(rates, to)) && { source: 'rule' }),
});

/* Rounded to cents; null when the amount or either currency cannot be used. */
export function toCurrency(amount, from, to, rates = null) {
  const pair = fxPair(from, to, rates);
  if (!pair || !Number.isFinite(amount)) return null;
  return Math.round((Math.round(amount * 100) * pair.from) / pair.to) / 100;
}
