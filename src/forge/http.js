// Shared HTTP and consent helpers for the adapters.
const HINTS = {
  401: 'Your Atlassian session is not authorised. Reload the page and allow access.',
  403: 'You do not have permission for this, or the app has not been granted access.',
  429: 'Atlassian is limiting requests. Wait a minute and try again.'
};
export const httpHint = (status) => (HINTS[status] ? ` ${HINTS[status]}` : '');
export const needsConsent = (err) =>
  err?.name === 'NeedsAuthenticationError' || String(err?.message).includes('NEEDS_AUTHENTICATION');
// Object keys that must never be taken from a caller.
export const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
