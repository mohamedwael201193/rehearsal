/* One mark per answer change, so meaning never rests on colour: circle, diamond, square, ring, dot. */
export function Mark({ kind, size = 12 }) {
  return (
    <svg className={`mk mk-${kind}`} width={size} height={size} viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      {kind === 'loosened' && <circle cx="6" cy="6" r="5" />}
      {kind === 'tightened' && <path d="M6 0L12 6L6 12L0 6Z" />}
      {kind === 'refused' && <rect x="1.2" y="1.2" width="9.6" height="9.6" />}
      {kind === 'undecided' && <circle cx="6" cy="6" r="4.8" />}
      {kind === 'same' && <circle cx="6" cy="6" r="2.2" />}
    </svg>
  );
}

export default Mark;
