import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Button, Card, Icon, Segmented, Verdict } from '../../ds/index.js';
import { SPRING_UI } from '../../motion/tokens.js';
import { plural, valueWords } from '../../workspace/model.js';
import { undecidedGroups } from '../../workspace/previewModel.js';

const FEW = 5;
const FILTERS = [
  ['changed', 'All', (t) => t.flipped],
  ['LOOSENED', 'Loosened', (t) => t.flipDirection === 'LOOSENED'],
  ['TIGHTENED', 'Tightened', (t) => t.flipDirection === 'TIGHTENED'],
  ['NEWLY_BLOCKED', 'Newly blocked', (t) => t.flipDirection === 'NEWLY_BLOCKED'],
  ['undecided', 'Undecided', (t) => t.rehearsedOutcome === 'UNDECIDED'],
];

export default function Changed({ r, result, rows, onPick }) {
  const [filter, setFilter] = useState('changed');
  const [all, setAll] = useState(false);
  const test = FILTERS.find(([id]) => id === filter)[2];
  const list = rows.filter((x) => test(x.trace));
  const shown = all ? list : list.slice(0, FEW);
  const groups = filter === 'undecided' ? undecidedGroups(r.requests, result.traces) : [];

  return (
    <Card className="rh-changed" aria-labelledby="rh-changed-title">
      <div className="rh-changed-head">
        <h2 id="rh-changed-title">Changed requests</h2>
        <Segmented ariaLabel="Show" value={filter} onChange={(v) => { setFilter(v); setAll(false); }}
          options={FILTERS.map(([value, label, pick]) => ({ value, label, count: rows.filter((x) => pick(x.trace)).length }))} />
      </div>
      {groups.length > 0 && (
        <ul className="rh-missing">
          {groups.map((g) => (
            <li key={g.id}><b>{plural(g.items.length, 'request')}: missing {g.words}.</b> {g.how} Or open a request and record your decision.</li>
          ))}
        </ul>
      )}
      {!list.length && <p className="rh-small">{filter === 'changed' ? 'This draft changes no answers on these requests.' : 'No request is in this group.'}</p>}
      <ul className="rh-rows">
        <AnimatePresence initial={false} mode="popLayout">
          {shown.map(({ request, trace }) => (
            <motion.li layout="position" key={request.id} data-row={request.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={SPRING_UI}>
              <button type="button" className="rh-row" onClick={() => onPick(request.id)}>
                <span className="rh-key">{request.key}</span>
                <span className="rh-what">
                  <span className="rh-summary">{request.summary}</span>
                  <span className="rh-team">{request.teams?.join(', ') || 'Team unknown'}</span>
                </span>
                <span className="rh-amount">{valueWords(request)}</span>
                <span className="rh-move">
                  {trace.previousOutcome ? <Verdict size="sm" verdict={trace.previousOutcome} first={r.firstReview} /> : <span className="rh-small">No record</span>}
                  <Icon name="arrow" size={16} /><span className="visually-hidden"> to </span>
                  <Verdict size="sm" verdict={trace.rehearsedOutcome} first={r.firstReview} />
                </span>
              </button>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      {list.length > FEW && (
        <Button variant="ghost" className="rh-all" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length}`}</Button>
      )}
    </Card>
  );
}
