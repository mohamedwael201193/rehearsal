import { useEffect } from 'react';
import Header from './Header.jsx';
import Hero from './Hero.jsx';
import How from './How.jsx';
import BeforeAfter from './BeforeAfter.jsx';
import GraphMap from './GraphMap.jsx';
import Receipts from './Receipts.jsx';
import ProofWall from './ProofWall.jsx';
import Closing from './Closing.jsx';
import './site.css';

export default function Site({ r, onOpenApp }) {
  // This page loads after the address is read, so a section link has to be followed here.
  useEffect(() => {
    const { hash } = window.location;
    if (/^#[\w-]+$/.test(hash)) document.querySelector(hash)?.scrollIntoView({ behavior: 'instant' });
  }, []);
  return (
    <div className="site">
      <Header onOpenApp={onOpenApp} />
      <main>
        <Hero r={r} onOpenApp={onOpenApp} />
        <How r={r} />
        <BeforeAfter />
        <GraphMap onOpenApp={onOpenApp} />
        <Receipts r={r} />
        <ProofWall />
      </main>
      <Closing onOpenApp={onOpenApp} />
    </div>
  );
}
