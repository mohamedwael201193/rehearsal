import { useEffect, useState } from 'react';
import { Segmented, Select, Slider, Toggle } from '../../ds/index.js';
import { cash, words } from './model.js';

/* Typed figures keep what was typed until it is a whole number again. */
function Figure({ label, value, onChange, prefix, wide = false }) {
  const [text, setText] = useState(value ?? '');
  useEffect(() => { if (Number(text) !== value) setText(value ?? ''); }, [value]);
  return (
    <label className={wide ? 'rc-figure is-wide' : 'rc-figure'}>
      <span>{label}</span>
      <span className="rc-input">{prefix && <i aria-hidden="true">{prefix}</i>}
        <input inputMode="decimal" value={text} placeholder="Unknown" onChange={(e) => {
          const next = e.target.value.replace(/[^\d.]/g, '');
          setText(next);
          onChange(next === '' || !Number.isFinite(Number(next)) ? null : Number(next));
        }} />
      </span>
    </label>
  );
}

const HEALTH = [['ON_TRACK', 'On track'], ['AT_RISK', 'At risk'], ['OFF_TRACK', 'Off track'], ['', 'No update']];

export default function RequestForm({ r, request, sampleId, onSample, onChange }) {
  const clauses = r.ast.clauses.flatMap((c) => [c.conditions, ...(c.exceptions ?? []).map((x) => x.conditions)]).filter(Boolean);
  const categories = [...new Set([...r.requests.map((q) => q.category), ...clauses.flatMap((c) => c.categories ?? []), request.category].filter(Boolean))].sort();
  const teams = [...new Set([...(r.knownTeams ?? []), ...(request.teams ?? [])])].sort();
  const people = [...new Map(r.requests.flatMap((q) => [q.requester, q.approver]).filter((p) => p?.accountId).map((p) => [p.accountId, p])).values()];
  const extra = [['percent', 'Discount %'], ['days', 'Days'], ['hours', 'Hours'], ['attendees', 'Attendees']]
    .filter(([key]) => r.requests.some((q) => q[key] != null));
  const top = Math.max(20000, ...r.requests.map((q) => (Number.isFinite(q.amount) ? Math.ceil(q.amount / 5000) * 5000 : 0)));
  const sample = r.run?.mode === 'ledger' || r.run?.source === 'DEMO_LEDGER';
  const linked = request.goalLinked === true ? 'yes' : request.goalLinked === false ? 'no' : 'unknown';
  const goal = (state) => ({ goalLinked: true, goals: [{ id: 'what-if-goal', name: 'What-if goal', state: state || null }] });

  return (
    <section className="rc-form" aria-label="The request">
      <label className="rc-field">
        <span>{sample ? 'Load a sample request' : 'Load a real request'}</span>
        <Select ariaLabel="Load a request" value={sampleId} placeholder="Choose a request" testId="rc-load"
          options={r.requests.map((q) => ({ value: q.id, label: `${q.key} · ${cash(q)}${q.summary ? ` · ${q.summary}` : ''}` }))}
          onChange={(id) => { const q = r.requests.find((x) => x.id === id); if (q) onSample(q); }} />
      </label>
      <div className="rc-amount">
        <Figure wide label="Amount" prefix={request.currency === 'USD' ? '$' : request.currency} value={request.amount} onChange={(amount) => onChange({ amount })} />
        <Slider ariaLabel="Amount" min={0} max={top} step={10} value={Math.min(request.amount ?? 0, top)} format={(n) => cash({ ...request, amount: n })} onChange={(amount) => onChange({ amount })} />
      </div>
      <div className="rc-two">
        <label className="rc-field"><span>Category</span>
          <Select ariaLabel="Category" value={request.category ?? ''} options={[{ value: '', label: 'Unknown' }, ...categories.map((c) => ({ value: c, label: words(c) }))]} onChange={(v) => onChange({ category: v || null })} />
        </label>
        <label className="rc-field"><span>Requester's team</span>
          <Select ariaLabel="Requester's team" value={request.teams?.[0] ?? ''} options={[{ value: '', label: 'Unknown' }, ...teams.map((t) => ({ value: t, label: t }))]} onChange={(v) => onChange({ teams: v ? [v] : null })} />
        </label>
      </div>
      <label className="rc-field"><span>Asked by</span>
        <Select ariaLabel="Asked by" value={request.requester?.accountId ?? ''} options={[{ value: '', label: 'Unknown' }, ...people.map((p) => ({ value: p.accountId, label: p.displayName }))]}
          onChange={(v) => onChange({ requester: people.find((p) => p.accountId === v) ?? null, creator: undefined })} />
      </label>
      <div className="rc-field"><span>Vendor status</span>
        <Segmented ariaLabel="Vendor status" value={request.vendorStatus ?? ''} onChange={(v) => onChange({ vendorStatus: v || null })}
          options={[{ value: 'approved', label: 'Approved' }, { value: 'new', label: 'New' }, { value: 'unverified', label: 'Unverified' }, { value: '', label: 'Unknown' }]} />
      </div>
      <div className="rc-two">
        <label className="rc-field"><span>Linked to a goal</span>
          <Select ariaLabel="Linked to a goal" value={linked} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'unknown', label: 'Unknown' }]}
            onChange={(v) => onChange(v === 'yes' ? goal(request.goals?.[0]?.state ?? 'ON_TRACK') : { goalLinked: v === 'no' ? false : null, goals: [] })} />
        </label>
        <label className="rc-field"><span>Goal health</span>
          <Select ariaLabel="Goal health" disabled={linked !== 'yes'} value={linked === 'yes' ? request.goals?.[0]?.state ?? '' : ''} placeholder="No goal"
            options={HEALTH.map(([value, label]) => ({ value, label }))} onChange={(v) => onChange(goal(v))} />
        </label>
      </div>
      {extra.length > 0 && <div className="rc-two">{extra.map(([key, label]) => <Figure key={key} label={label} value={request[key]} onChange={(v) => onChange({ [key]: v ?? undefined })} />)}</div>}
      <div className="rc-toggles">
        <Toggle checked={Boolean(request.recurring)} onChange={(recurring) => onChange({ recurring })} label="Recurring" />
        <Toggle checked={Boolean(request.emergency)} onChange={(emergency) => onChange({ emergency })} label="Emergency" />
      </div>
    </section>
  );
}
