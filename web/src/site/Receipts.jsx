import { PrinterUnit } from '../printer/ReceiptPrinter.jsx';
import { Appear } from './bits.jsx';

export default function Receipts({ r }) {
  return (
    <section className="site-receipts" id="receipts" aria-labelledby="site-receipts-title">
      <div className="site-wrap">
        <Appear>
          <PrinterUnit
            r={r}
            whenSeen
            intro={(
              <header className="site-head site-head-left">
                <h2 id="site-receipts-title">Leave with proof.</h2>
                <p>Print what this draft would change. The digest covers the draft, the requests, their teams and the counts, so an edited record shows.</p>
              </header>
            )}
          />
        </Appear>
      </div>
    </section>
  );
}
