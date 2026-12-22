import { useEffect, useRef, useState } from 'react';
import { toggleClause } from '../../../src/engine/policy-compiler.js';
import { clauseParts, plural } from './model.js';

const EXAMPLE = [
  'Gift cards are always refused.',
  'Purchases over $500 from unverified vendors are refused.',
  'Marketing requests under $2,000 from approved vendors are auto-approved.',
  'Purchases over $5,000 need VP approval.',
  'Everything else needs Finance approval.',
].join('\n');

function CustomText({ source, ast, onText }) {
  const [draft, setDraft] = useState(source);
  const sent = useRef(source);
  const timer = useRef(null);
  const send = useRef(onText);
  send.current = onText;

  // Follow edits made elsewhere (tokens, undo, reset) without overwriting what is being typed.
  useEffect(() => {
    if (source === sent.current) return;
    clearTimeout(timer.current);
    sent.current = source;
    setDraft(source);
  }, [source]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const change = (value) => {
    setDraft(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { sent.current = value; send.current(value); }, 150);
  };
  const understood = ast.clauses.filter((c) => c.kind !== 'unparsed').length;
  const lost = ast.clauses.filter((c) => c.kind === 'unparsed');

  return (
    <div className="ws-custom">
      <textarea
        aria-label="Policy text, one rule in each sentence" rows={7} value={draft} maxLength={20000}
        onChange={(e) => change(e.target.value)}
        // Leaving the box keeps the last keystrokes, even when the next click changes tab.
        onBlur={() => {
          clearTimeout(timer.current);
          if (draft !== sent.current) { sent.current = draft; send.current(draft); }
        }}
      />
      <p className="ws-small" aria-live="polite">
        {draft.trim() ? `${plural(understood, 'sentence')} understood.` : 'Write a rule, for example: Purchases over $500 need Finance approval.'}
        {lost.length > 0 && ` Not understood: ${lost.map((c) => `“${c.rawText}”`).join(', ')}.`}
      </p>
    </div>
  );
}

export default function PolicyEditor({ r, ast, decidingId, openKey, onOpen }) {
  const custom = r.policyId === 'custom';
  const loose = ast.diagnostics.filter((d) => !d.clauseIds.length && d.severity !== 'info');

  return (
    <div className="ws-policy">
      <div className="ws-tabs" role="group" aria-label="Policy draft">
        {r.policies.filter((p) => p.id !== 'custom').map((p) => (
          <button type="button" key={p.id} aria-pressed={p.id === r.policyId} onClick={() => r.selectPolicy(p.id)}>
            {p.title.replace(/\s*\(draft\)$/i, '')}
          </button>
        ))}
        <button type="button" aria-pressed={custom} onClick={() => { if (custom) return; if (r.hasCustom) r.selectPolicy('custom'); else r.setCustomText(EXAMPLE); }}>
          Write your own
        </button>
      </div>

      {custom && <CustomText source={r.ast.source} ast={r.ast} onText={r.setCustomText} />}

      <ol className="ws-clauses">
        {ast.clauses.map((clause) => (
          <li
            key={clause.id} data-clause={clause.id} tabIndex={-1}
            className={`ws-clause${clause.id === decidingId ? ' is-deciding' : ''}${clause.enabled ? '' : ' is-off'}`}
          >
            <p>
              {clauseParts(clause).map((part) => {
                if (!part.token) return <span key={`t${part.at - clause.span.start}`}>{part.text}</span>;
                const key = `${clause.id}:${part.index}`;
                return (
                  <button
                    type="button" key={key} data-token={key} className="ws-token" disabled={!clause.enabled}
                    aria-haspopup="dialog" aria-expanded={openKey === key}
                    onClick={() => onOpen(openKey === key ? null : key)}
                  >{part.text}</button>
                );
              })}
              {clause.id === decidingId && <span className="ws-sr"> Decides the selected request.</span>}
            </p>
            <label className="ws-toggle">
              <input type="checkbox" role="switch" checked={clause.enabled} onChange={() => r.setAst(toggleClause(r.ast, clause.id))} />
              <span className="ws-sr">Use sentence {clause.index + 1}</span>
            </label>
            {ast.diagnostics.filter((d) => d.clauseIds.at(0) === clause.id && d.severity !== 'info').map((d) => (
              <p key={d.code + d.message} className="ws-diag">{d.message.replace(/\bc(\d+)\b/g, 'sentence $1')}</p>
            ))}
          </li>
        ))}
      </ol>
      {!ast.clauses.length && <p className="ws-small">There are no rules yet.</p>}
      {loose.map((d) => <p key={d.code} className="ws-diag">{d.message}</p>)}

      <div className="ws-history">
        <button type="button" className="ws-link" onClick={r.undo} disabled={!r.canUndo}>Undo</button>
        <button type="button" className="ws-link" onClick={r.redo} disabled={!r.canRedo}>Redo</button>
        <button type="button" className="ws-link" onClick={r.reset}>Reset</button>
      </div>
    </div>
  );
}
