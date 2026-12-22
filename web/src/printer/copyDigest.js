/* Copy inside a click handler. The legacy path runs synchronously, while the click still counts as a user gesture. */
export function legacyCopy(text, host) {
  if (typeof document === 'undefined' || !host) return false;
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.setAttribute('aria-hidden', 'true');
  area.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none;';
  host.appendChild(area);
  const previous = document.activeElement;
  let done = false;
  try {
    area.focus({ preventScroll: true });
    area.select();
    area.setSelectionRange(0, text.length);
    done = document.execCommand('copy') === true;
  } catch {
    done = false;
  }
  area.remove();
  try { previous?.focus?.({ preventScroll: true }); } catch { /* focus is best effort */ }
  return done;
}

/* Resolves true when the digest reached the clipboard. */
export function copyDigest(text, host, nav = globalThis.navigator) {
  let pending = null;
  try {
    if (nav?.clipboard?.writeText) pending = Promise.resolve(nav.clipboard.writeText(text)).then(() => true, () => false);
  } catch {
    pending = null;
  }
  if (legacyCopy(text, host)) return Promise.resolve(true);
  if (pending) return pending;
  return Promise.resolve(false);
}
