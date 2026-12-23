import { useState } from 'react';
import { motion } from 'framer-motion';
import { Icon, Toggle } from '../../ds/index.js';
import { SPRING_UI } from '../../motion/tokens.js';
import proof from '../../proof.json';

/* Attack and guard names as written in scripts/attacks.mjs. */
const EXAMPLES = [
  ['approval labels on a $7,500 request', null],
  ['amount raised after approval', 'receipt bound to the amount'],
  ['requester signs their own request', 'own request, when signing'],
  ['made-up signature', 'signature check'],
  ['receipt copied to an identical request', 'receipt bound to the issue'],
  ['a rule on a page with a view restriction', 'page restriction checked'],
  ['no amount on the request', 'missing fact blocks'],
];

export default function Attacks() {
  const a = proof.attacks;
  const [chosen, setChosen] = useState(1);
  const [guard, setGuard] = useState(true);
  const [name, guardName] = EXAMPLES[chosen];
  return (
    <div className="pf-split">
      <div className="pf-story">
        <p className="pf-big">{a.blocked} <span>of {a.total} attacks blocked</span></p>
        <dl className="pf-pairs">
          <div><dt>Removal tests</dt><dd>{a.removals}</dd></div>
          <div><dt>Honest requests that still pass</dt><dd>{a.honest}</dd></div>
        </dl>
        <p>A removal test takes the guard out and the attack works. It shows that each guard is the thing doing the blocking.</p>
        <p className="pf-muted">Recorded from npm run attacks. Jira, storage and Teamwork Graph are stand-ins there; it is not a run on a live site.</p>
      </div>
      <div className="pf-lab">
        <ul aria-label="Some of the attacks">
          {EXAMPLES.map(([label], i) => (
            <li key={label}><button type="button" aria-pressed={i === chosen} onClick={() => { setChosen(i); setGuard(true); }}>{label}</button></li>
          ))}
        </ul>
        <div className="pf-gate" data-dark>
          <p className="pf-gate-label">Recorded result</p>
          <p className="pf-gate-name">{name}</p>
          {guardName
            ? <Toggle checked={guard} onChange={setGuard} label={`Guard: ${guardName}`} />
            : <p className="pf-gate-note">The gate reads signed receipts only. Labels are never read.</p>}
          <motion.p key={`${chosen}${guard}`} className="pf-gate-result" data-blocked={guard} aria-live="polite" initial={{ scale: 0.96 }} animate={{ scale: 1 }} transition={SPRING_UI}>
            <Icon name={guard ? 'tick' : 'cross'} size={24} />{guard ? 'Blocked' : 'Gets through'}
          </motion.p>
          {guardName && <p className="pf-gate-note">{guard ? 'Switch the guard off to see what the removal test recorded.' : 'With this check taken out of a copy of the code, the same attack got through.'}</p>}
        </div>
      </div>
    </div>
  );
}
