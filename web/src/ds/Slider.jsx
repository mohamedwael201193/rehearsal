import { useState } from 'react';
import './ds.css';

/*
  onChange while dragging; onCommit once, on release or after a key.
  marks: [{ value, label }] printed under the track.
*/
export function Slider({ value, min, max, step = 1, onChange, onCommit, format = String, ariaLabel, disabled = false, onDark = false, marks }) {
  const [dragging, setDragging] = useState(false);
  const at = (n) => (max > min ? Math.min(1, Math.max(0, (n - min) / (max - min))) : 0);
  const release = () => { setDragging(false); onCommit?.(); };
  return (
    <span className="ds-slider" data-dark={onDark || undefined} style={{ '--fill': at(value) }}>
      <input
        type="range" min={min} max={max} step={step} value={value} disabled={disabled}
        aria-label={ariaLabel} aria-valuetext={format(value)}
        onChange={(e) => onChange?.(Number(e.target.value))}
        onPointerDown={() => setDragging(true)} onPointerCancel={() => setDragging(false)}
        onPointerUp={release} onKeyUp={() => onCommit?.()} onBlur={release}
      />
      {marks?.length > 0 && (
        <span className="ds-slider-marks" aria-hidden="true">
          {marks.map((m) => <span key={m.value} style={{ '--at': at(m.value) }}>{m.label}</span>)}
        </span>
      )}
      {dragging && !disabled && <span className="ds-slider-bubble" aria-hidden="true"><span>{format(value)}</span></span>}
    </span>
  );
}
