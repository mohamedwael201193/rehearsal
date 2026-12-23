import { useState } from 'react';
import { PageHead, Segmented } from '../../ds/index.js';
import { PrinterUnit } from '../../printer/ReceiptPrinter.jsx';
import Verify from '../proof/Verify.jsx';
import Replay from '../proof/Replay.jsx';
import Blind from '../proof/Blind.jsx';
import Attacks from '../proof/Attacks.jsx';
import '../proof/proof.css';

const VIEWS = [
  { value: 'receipt', label: 'Receipt' }, { value: 'verify', label: 'Verify' }, { value: 'replay', label: 'Public replay' },
  { value: 'blind', label: 'Blind test' }, { value: 'attacks', label: 'Attacks' },
];

export default function Proof({ r }) {
  const [view, setView] = useState('receipt');
  return (
    <div className="pf">
      <PageHead title="Receipts & Proof" lead="Print what this draft would change, check that nobody edited it, and see what was measured."
        actions={<Segmented ariaLabel="Receipts and proof view" value={view} onChange={setView} options={VIEWS} />} />
      {view === 'receipt' && (
        <div className="pf-receipt">
          {r.overlayActive && <p className="pf-muted">Turn off the sample goal links before printing. They are not from your site.</p>}
          <PrinterUnit r={r} whenSeen />
        </div>
      )}
      {view === 'verify' && <Verify r={r} />}
      {view === 'replay' && <Replay />}
      {view === 'blind' && <Blind />}
      {view === 'attacks' && <Attacks />}
    </div>
  );
}
