/* The mark: five staff lines, one note moved up. */
export function Logo({ onDark = false, word = true, size = 26 }) {
  const line = onDark ? '#8fa3c0' : '#64748b';
  const note = onDark ? '#34d399' : '#059669';
  return (
    <span className="ds-logo" data-dark={onDark || undefined}>
      <svg width={size} height={size * 0.92} viewBox="0 0 24 22" aria-hidden="true">
        {[1.5, 6.25, 11, 15.75, 20.5].map((y) => <line key={y} x1="0" x2="24" y1={y} y2={y} stroke={line} strokeWidth="1" />)}
        <path d="M15 15.750V6.250" stroke={note} strokeWidth="1.6" />
        <circle cx="15" cy="15.75" r="2.2" fill={onDark ? '#0b1220' : '#ffffff'} stroke={note} strokeWidth="1.2" />
        <circle cx="15" cy="6.25" r="4.2" fill={note} />
      </svg>
      {word && <span>Rehearsal</span>}
    </span>
  );
}
