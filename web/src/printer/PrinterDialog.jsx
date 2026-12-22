import { useEffect, useRef, useState } from 'react';
import { PrinterUnit } from './ReceiptPrinter.jsx';

export default function PrinterDialog({ r, open, onClose, publication = null }) {
  const dialog = useRef(null);
  const close = useRef(null);
  const [shown, setShown] = useState(false);

  /* The printer mounts only once the dialog is visible, so it can be measured. */
  useEffect(() => {
    if (!open) return undefined;
    const node = dialog.current;
    const opener = document.activeElement;
    if (!node.open) node.showModal();
    close.current.focus();
    setShown(true);
    return () => {
      setShown(false);
      if (node.open) node.close();
      opener?.focus?.();
    };
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className="rp-dialog"
      aria-label="Receipt printer"
      /* A close event queued by an earlier cleanup must not close a reopened dialog. */
      onClose={() => { if (!dialog.current.open) onClose?.(); }}
    >
      <div className="rp-dialog-bar">
        <button type="button" className="rp-btn" ref={close} onClick={() => dialog.current.close()}>Close</button>
      </div>
      {shown && <PrinterUnit r={r} publication={publication} autoPrint />}
    </dialog>
  );
}
export { PrinterDialog };
