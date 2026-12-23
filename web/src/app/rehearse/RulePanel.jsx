import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { toggleClause } from '../../../../src/engine/policy-compiler.js';
import { Button, Card, Select, Slider, Toggle } from '../../ds/index.js';
import { SPRING_UI } from '../../motion/tokens.js';
import { clauseParts, parseAmount, sliderSpec } from '../../workspace/model.js';
import { readAs } from '../../workspace/previewModel.js';
import { draftTitle, EDITABLE, showValue, tellingToken } from './draft.js';
import { diagnosticsFor, Unread } from './Sentence.jsx';

const TEAMS = ['Engineering', 'Finance', 'HR', 'Marketing', 'Operations', 'Sales', 'Support'];

function Value({ r, clause, index, sentence, onPreview, onCommit }) {
  const token = clause.tokens[index];
  const unit = token.type === 'cap' ? 'amount' : token.type;
  // The range is fixed while this editor is open, so the thumb does not jump under the finger.
  const [spec] = useState(() => (token.type === 'team' ? null : sliderSpec(token.value, unit)));
  const [typed, setTyped] = useState(null);
  if (token.type === 'team') {
    const teams = [...new Set([...TEAMS, ...(r.knownTeams ?? []), token.value])].sort();
    return (
      <div className="rh-editor">
        <Select ariaLabel={`Team in sentence ${sentence}`} value={token.value} options={teams.map((t) => ({ value: t, label: t }))}
          onChange={(team) => { onPreview(team); onCommit(); }} />
      </div>
    );
  }
  const name = { percent: 'Percentage', days: 'Days', hours: 'Hours' }[unit] ?? (token.type === 'cap' ? 'Period limit' : 'Amount');
  const submit = () => {
    const next = typed === null ? null : parseAmount(typed, unit);
    setTyped(null);
    if (next !== null && next !== token.value) { onPreview(next); onCommit(); }
  };
  return (
    <div className="rh-editor">
      <Slider
        value={token.value} min={spec.min} max={Math.max(spec.max, token.value)} step={spec.step}
        format={(n) => showValue(token, n)} ariaLabel={`${name} in sentence ${sentence}`}
        onChange={(n) => { setTyped(null); onPreview(n); }} onCommit={onCommit}
      />
      <input
        className="rh-typed" inputMode="decimal" aria-label={`Type the ${name.toLowerCase()} for sentence ${sentence}`}
        value={typed ?? showValue(token, token.value)}
        onChange={(e) => setTyped(e.target.value)} onBlur={submit}
        onKeyDown={(e) => { if (e.key === 'Enter') submit(); }}
      />
    </div>
  );
}

export default function RulePanel({ r, ast, status, onPreview, onCommit, onWrite }) {
  // undefined: not chosen yet, so the most telling sentence is shown. null: closed by hand.
  const [open, setOpen] = useState(undefined);
  const [first, setFirst] = useState(() => tellingToken(r.ast, r.result.traces));
  useEffect(() => { setOpen(undefined); setFirst(tellingToken(r.ast, r.result.traces)); }, [r.policyId, r.packId, r.requests.length]);
  const shown = open === undefined ? first : open;
  const notes = new Map(status.notUnderstood.map((n) => [n.id, n]));

  const drafts = [
    ...r.policies.filter((p) => p.id !== 'custom').map((p) => ({ value: p.id, label: draftTitle(p) })),
    ...(r.hasCustom || r.policyId === 'custom' ? [{ value: 'custom', label: 'Your own policy' }] : []),
  ];
  const loose = ast.diagnostics.filter((d) => !d.clauseIds.length && d.severity !== 'info');

  return (
    <Card className="rh-rule" aria-labelledby="rh-rule-title">
      <div className="rh-rule-head">
        <h2 id="rh-rule-title">Your draft</h2>
        <div className="rh-history" role="group" aria-label="Edit history">
          <Button size="sm" variant="ghost" onClick={r.undo} disabled={!r.canUndo}>Undo</Button>
          <Button size="sm" variant="ghost" onClick={r.redo} disabled={!r.canRedo}>Redo</Button>
          <Button size="sm" variant="ghost" onClick={r.reset}>Reset</Button>
        </div>
      </div>
      <Select className="rh-draft" ariaLabel="Policy draft" value={r.policyId} options={drafts} onChange={r.selectPolicy} />

      <ol className="rh-clauses">
        {ast.clauses.map((clause) => {
          const [openClause, openIndex] = shown?.split(':') ?? [];
          const index = openClause === clause.id ? Number(openIndex) : null;
          const editing = index !== null && clause.enabled && EDITABLE.includes(clause.tokens[index]?.type);
          const note = notes.get(clause.id);
          const lost = clause.kind === 'unparsed';
          const number = clause.index + 1;
          return (
            <motion.li
              layout="position" transition={SPRING_UI} key={`${r.policyId}-${clause.id}`} data-clause={clause.id}
              className={`rh-clause${clause.enabled ? '' : ' is-off'}${lost ? ' is-lost' : ''}${editing ? ' is-open' : ''}`}
            >
              <Toggle hideLabel label={`Use sentence ${number}`} checked={clause.enabled} onChange={(on) => r.setAst(toggleClause(r.ast, clause.id, on))} />
              <div className="rh-clause-body">
                <p>
                  {clauseParts(clause).map((part) => {
                    if (part.fact) return <mark key={part.at}>{part.text}</mark>;
                    if (!part.token) return <span key={part.at}>{part.text}</span>;
                    const key = `${clause.id}:${part.index}`;
                    return (
                      <button type="button" key={part.at} className="rh-token" data-token={key} disabled={!clause.enabled}
                        aria-expanded={shown === key} onClick={() => { onCommit(); setOpen(shown === key ? null : key); }}
                      >{part.text}</button>
                    );
                  })}
                </p>
                {editing && (
                  <>
                    <Value key={`${r.policyId}:${shown}`} r={r} clause={clause} index={index} sentence={number}
                      onPreview={(value) => onPreview(clause.id, index, value)} onCommit={onCommit} />
                    {readAs(clause) && <p className="rh-small">{readAs(clause)}</p>}
                  </>
                )}
                {lost && !note && <p className="rh-small"><b>Not understood.</b></p>}
                {note && <Unread r={r} note={note} />}
                {diagnosticsFor(ast, clause, note).map((d) => <p key={d.key} className="rh-diag">{d.text}</p>)}
              </div>
            </motion.li>
          );
        })}
      </ol>
      {!ast.clauses.length && <p className="rh-small">There are no rules yet. <button type="button" className="rh-link" onClick={onWrite}>Write one</button></p>}
      {loose.map((d) => <p key={d.code} className="rh-diag">{d.message}</p>)}
    </Card>
  );
}
