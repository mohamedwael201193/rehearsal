import { useCallback, useEffect, useState } from 'react';

export const TAB_IDS = ['home', 'rehearse', 'graph', 'check', 'proof', 'setup'];

/* '/' is the site. '/#/app/<tab>' and '/app/<tab>' are the app. */
export function parseRoute({ pathname = '/', hash = '' } = {}) {
  const fromHash = hash.match(/^#\/app(?:\/([\w-]*))?\/?$/);
  const fromPath = pathname.match(/^\/app(?:\/([\w-]*))?\/?$/);
  const hit = fromHash ?? fromPath;
  if (!hit) return { page: 'site', tab: null };
  return { page: 'app', tab: TAB_IDS.includes(hit[1]) ? hit[1] : 'home' };
}

export const appHref = (tab = 'home') => (tab === 'home' ? '/#/app' : `/#/app/${tab}`);

export function useRoute() {
  const [route, setRoute] = useState(() => parseRoute(window.location));
  useEffect(() => {
    const read = () => setRoute((now) => {
      const next = parseRoute(window.location);
      return next.page === now.page && next.tab === now.tab ? now : next;
    });
    window.addEventListener('hashchange', read);
    window.addEventListener('popstate', read);
    return () => { window.removeEventListener('hashchange', read); window.removeEventListener('popstate', read); };
  }, []);
  const go = useCallback((href) => {
    window.history.pushState(null, '', href);
    setRoute(parseRoute(window.location));
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);
  return { ...route, go };
}
