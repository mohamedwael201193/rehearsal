import { useEffect, useState } from 'react';
import { Press } from '../motion/index.js';
import './shell.css';

export function Wordmark() {
  return (
    <a className="wordmark" href="#top">
      <svg width="24" height="22" viewBox="0 0 24 22" aria-hidden="true">
        {[1.5, 6.5, 11.5, 16.5, 21.5].map((y) => <line key={y} x1="0" x2="24" y1={y} y2={y} />)}
        <path d="M15 16.5V6.5" stroke="#059669" strokeWidth="1.5" />
        <circle cx="15" cy="16.5" r="2" fill="#fff" stroke="#059669" />
        <circle cx="15" cy="6.5" r="4" fill="#059669" />
      </svg>
      Rehearsal
    </a>
  );
}

export default function Header({ onLaunch }) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const read = () => setScrolled(window.scrollY > 0);
    read();
    window.addEventListener('scroll', read, { passive: true });
    return () => window.removeEventListener('scroll', read);
  }, []);

  return (
    <header className={scrolled ? 'site-header is-scrolled' : 'site-header'} id="top">
      <div className="wrap site-bar">
        <Wordmark />
        <nav className="site-nav" aria-label="Page">
          <a className="site-link" href="#try">Dashboard</a>
          <a className="site-link" href="#story">Story</a>
          <a className="site-link" href="#receipt">Receipt</a>
          <Press className="button button-primary" onClick={onLaunch}>Launch dashboard</Press>
        </nav>
      </div>
    </header>
  );
}
