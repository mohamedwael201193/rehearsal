import { useEffect, useState } from 'react';
import { Button, Drawer, Icon, Logo } from '../ds/index.js';
import { INSTALL_URL } from '../links.js';

export const LINKS = [
  ['#how', 'How it works'],
  ['#graph', 'Teamwork Graph'],
  ['#receipts', 'Receipts'],
  ['#proof', 'Proof'],
];

export default function Header({ onOpenApp }) {
  const [solid, setSolid] = useState(false);
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    const read = () => {
      // Light from the moment the white preview window slides under it.
      const peek = document.querySelector('.site-window') ?? document.getElementById('top');
      setSolid(Boolean(peek) && peek.getBoundingClientRect().top < 84);
    };
    read();
    window.addEventListener('scroll', read, { passive: true });
    window.addEventListener('resize', read);
    return () => { window.removeEventListener('scroll', read); window.removeEventListener('resize', read); };
  }, []);
  useEffect(() => {
    if (!menu) return undefined;
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => { root.style.overflow = before; };
  }, [menu]);

  // The page is locked while the sheet is open, so the jump waits for it to close.
  const jump = (event, hash) => {
    event.preventDefault();
    setMenu(false);
    setTimeout(() => {
      window.history.pushState(null, '', hash);
      document.querySelector(hash)?.scrollIntoView();
    }, 30);
  };

  return (
    <header className="site-header" data-solid={solid || undefined}>
      <div className="site-pill">
        <a className="site-brand" href="#top" aria-label="Rehearsal, back to top"><Logo onDark={!solid} /></a>
        <nav aria-label="Sections">
          {LINKS.map(([href, label]) => <a key={href} href={href}>{label}</a>)}
        </nav>
        <Button variant={solid ? 'primary' : 'light'} onClick={() => onOpenApp()}>Open the app</Button>
        <button type="button" className="site-menu" aria-label="Open menu" aria-haspopup="dialog" aria-expanded={menu} onClick={() => setMenu(true)}>
          <Icon name="menu" />
        </button>
      </div>
      <Drawer open={menu} onClose={() => setMenu(false)} title="Menu" width={360}>
        <div className="site-sheet">
          {LINKS.map(([href, label]) => <a key={href} href={href} onClick={(e) => jump(e, href)}>{label}</a>)}
          <Button variant="primary" size="lg" onClick={() => { setMenu(false); onOpenApp(); }}>Open the app</Button>
          <Button variant="secondary" size="lg" href={INSTALL_URL} target="_blank" rel="noreferrer">Install in Jira</Button>
        </div>
      </Drawer>
    </header>
  );
}
