import { motion } from 'framer-motion';
import { SPRING_UI } from '../motion/tokens.js';

export const EXAMPLE = [
  'Gift cards are always refused.',
  'Purchases over $500 from unverified vendors are refused.',
  'Marketing requests under $2,000 from approved vendors are auto-approved.',
  'Purchases over $5,000 need VP approval.',
  'Everything else needs Finance approval.',
].join('\n');

/* Region A: which draft is on the desk, and its history. */
export default function DraftBar({ r }) {
  const drafts = [
    ...r.policies.filter((p) => p.id !== 'custom').map((p) => ({ id: p.id, label: p.title.replace(/\s*\(draft\)$/i, '') })),
    { id: 'custom', label: 'Write your own' },
  ];
  const choose = (id) => {
    if (id !== 'custom') r.selectPolicy(id);
    else if (r.policyId !== 'custom') {
      if (r.hasCustom) r.selectPolicy('custom');
      else r.setCustomText(EXAMPLE);
    }
  };

  return (
    <div className="ws-bar">
      <div className="ws-drafts" role="group" aria-label="Policy draft">
        {drafts.map((draft) => {
          const on = draft.id === r.policyId;
          return (
            <button type="button" key={draft.id} aria-pressed={on} onClick={() => choose(draft.id)}>
              {on && <motion.span className="ws-pill" layoutId="ws-draft-pill" transition={SPRING_UI} />}
              <span>{draft.label}</span>
            </button>
          );
        })}
      </div>
      <div className="ws-history" role="group" aria-label="Edit history">
        <button type="button" onClick={r.undo} disabled={!r.canUndo}>Undo</button>
        <button type="button" onClick={r.redo} disabled={!r.canRedo}>Redo</button>
        <button type="button" onClick={r.reset}>Reset</button>
      </div>
    </div>
  );
}
