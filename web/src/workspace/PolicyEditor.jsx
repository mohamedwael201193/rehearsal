import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { toggleClause } from '../../../src/engine/policy-compiler.js';
import { SPRING_UI } from '../motion/tokens.js';
import { clauseParts, plural } from './model.js';

/* A wash that fades whenever `value` changes, never on the first paint. */
function Flash({ value }) {
  const last = useRef(value);
  const count = useRef(0);
  if (last.current !== value) {
    last.current = value;
    count.current += 1;
  }
  if (!count.current) return null;
  return <motion.i key={count.current} className="ws-flash" aria-hidden="true" initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ duration: 1.4, delay: 0.3 }} />;
}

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
        aria-label="Policy text, one rule in each sentence" rows={6} value={draft} maxLength={20000}
        onChange={(e) => change(e.target.value)}
        // Leaving the box keeps the last keystrokes, even when the next click changes tab.
        onBlur={() => {
          clearTimeout(timer.current);
          if (draft !== sent.current) { sent.current = draft; send.current(draft); }
        }}
      />
      <p className="ws-small" aria-live="polite">
        {draft.trim() ? `${plural(understood, 'sentence')} understood.` : 'Write a rule, for example: Purchases over $500 need Finance approval.'}
        {lost.length > 0 && <span className="ws-diag"> Not understood: {lost.map((c) => `“${c.rawText}”`).join(', ')}.</span>}
      </p>
    </div>
  );
}

export default function PolicyEditor({ r, ast, decidingId, openKey, onOpen }) {
  const custom = r.policyId === 'custom';
  const loose = ast.diagnostics.filter((d) => !d.clauseIds.length && d.severity !== 'info');

  return (
    <div className="ws-policy">
      {custom && <CustomText source={r.ast.source} ast={r.ast} onText={r.setCustomText} />}

      <ol className="ws-clauses">
        {ast.clauses.map((clause) => (
          <motion.li
            layout="position" transition={SPRING_UI}
            key={`${r.policyId}-${clause.id}`} data-clause={clause.id} tabIndex={-1}
            className={`ws-clause${clause.id === decidingId ? ' is-deciding' : ''}${clause.enabled ? '' : ' is-off'}${clause.kind === 'unparsed' ? ' is-lost' : ''}`}
          >
            <p>
              {clauseParts(clause).map((part) => {
                if (part.fact) return <mark key={`f${part.at - clause.span.start}`} className="ws-fact">{part.text}</mark>;
                if (!part.token) return <span key={`t${part.at - clause.span.start}`}>{part.text}</span>;
                const key = `${clause.id}:${part.index}`;
                return (
                  <button
                    type="button" key={key} data-token={key} className="ws-token" disabled={!clause.enabled}
                    aria-haspopup="dialog" aria-expanded={openKey === key}
                    onClick={() => onOpen(openKey === key ? null : key)}
                  >{part.text}<Flash value={part.text} /></button>
                );
              })}
              {clause.id === decidingId && <span className="ws-sr"> Decides the inspected request.</span>}
            </p>
            <label className="ws-toggle">
              <span className="ws-switch">
                <input type="checkbox" role="switch" checked={clause.enabled} onChange={() => r.setAst(toggleClause(r.ast, clause.id))} />
                <i aria-hidden="true" />
              </span>
              <span className="ws-sr">Use sentence {clause.index + 1}</span>
            </label>
            {ast.diagnostics.filter((d) => d.clauseIds.at(0) === clause.id && d.severity !== 'info').map((d) => (
              <p key={d.code + d.message} className="ws-diag">{d.message.replace(/\bc(\d+)\b/g, 'sentence $1')}</p>
            ))}
          </motion.li>
        ))}
      </ol>
      {!ast.clauses.length && <p className="ws-small">There are no rules yet.</p>}
      {loose.map((d) => <p key={d.code} className="ws-diag">{d.message}</p>)}
    </div>
  );
}
