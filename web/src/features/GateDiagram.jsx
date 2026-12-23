import { Stroke } from './Stroke.jsx';

// Each row is an attack in scripts/attacks.mjs; test/proofwall.test.mjs checks that the names still exist there.
export const SHOWN = [
  { attack: 'approval labels on a $7,500 request', words: 'Label says approved' },
  { attack: 'amount raised after approval', words: 'Amount raised after signing' },
  { attack: 'receipt copied to an identical request', words: 'Approval copied from another request' },
  { attack: 'made-up signature', words: 'Forged signature' },
  { attack: 'requester signs their own request', words: 'Requester approves themselves' },
  { attack: 'no amount on the request', words: 'Amount missing' },
];

export function GateDiagram({ draw }) {
  return (
    <ul className="gate-tries">
      {SHOWN.map(({ attack, words }, i) => (
        <li key={attack}>
          <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
            <circle cx="14" cy="14" r="12.5" className="gate-stop" />
            <Stroke draw={draw} delay={i * 0.12} duration={0.4} d="M7 14h14" className="gate-bar" />
          </svg>
          <span>{words}</span>
          <strong>Blocked</strong>
        </li>
      ))}
    </ul>
  );
}
