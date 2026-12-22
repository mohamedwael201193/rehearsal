import Select from '../ui/Select.jsx';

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
    <Select
      variant="compact" prefix="Draft" ariaLabel="Policy draft" className="ws-draft"
      value={r.policyId} options={drafts.map((d) => ({ value: d.id, label: d.label }))} onChange={choose}
    />
  );
}

export function History({ r }) {
  return (
    <div className="ws-history" role="group" aria-label="Edit history">
      <button type="button" onClick={r.undo} disabled={!r.canUndo}>Undo</button>
      <button type="button" onClick={r.redo} disabled={!r.canRedo}>Redo</button>
      <button type="button" onClick={r.reset}>Reset</button>
    </div>
  );
}
