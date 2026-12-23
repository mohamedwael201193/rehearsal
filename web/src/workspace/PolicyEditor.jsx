import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { toggleClause, wantsSecondReading } from '../../../src/engine/policy-compiler.js';
import { SPRING_UI } from '../motion/tokens.js';
import { clauseParts, plural } from './model.js';
import { applyWording, readAs } from './previewModel.js';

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

function CustomText({ source, ast, onText, onLeave }) {
  const [draft, setDraft] = useState(source);
  const sent = useRef(source);
  const timer = useRef(null);
  const send = useRef(onText);
  send.current = onText;
  const leave = useRef(onLeave);
  leave.current = onLeave;
  const waiting = useRef(null);

  // Follow edits made elsewhere (tokens, undo, reset) without overwriting what is being typed.
  useEffect(() => {
    if (source === sent.current) return;
    clearTimeout(timer.current);
    waiting.current = null;
    sent.current = source;
    setDraft(source);
  }, [source]);
  useEffect(() => () => {
    clearTimeout(timer.current);
    if (waiting.current !== null) leave.current(waiting.current);
  }, []);

  const change = (value) => {
    setDraft(value);
    clearTimeout(timer.current);
    waiting.current = value;
    timer.current = setTimeout(() => { waiting.current = null; sent.current = value; send.current(value); }, 150);
  };
  const understood = ast.clauses.filter((c) => c.kind !== 'unparsed').length;
  const lost = ast.clauses.filter((c) => c.enabled && c.kind === 'unparsed');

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
        {lost.length > 0 && <span className="ws-diag"> {plural(lost.length, 'sentence')} not understood, marked below.</span>}
      </p>
    </div>
  );
}

/* A sentence the engine could not read: why, the nearest supported wording, and one button to accept it. */
function Unread({ r, note }) {
  const { suggestion } = note;
  const accept = () => {
    const next = applyWording(r.ast, note.id, suggestion.wording);
    if (next) r.acceptWording(next);
  };
  return (
    <div className="ws-suggest" data-testid="unread">
      {/* The engine's general reason already opens with these words; a specific one gets the label. */}
      <p>{!/not understood/i.test(note.reason) && <strong>Not understood. </strong>}<strong>{note.reason}</strong></p>
      {suggestion && (
        <>
          <p>Nearest supported wording: <q>{suggestion.wording}</q></p>
          {suggestion.leavesOut?.length > 0 && <p>It leaves out: {suggestion.leavesOut.join('; ')}.</p>}
          <button type="button" className="ws-mini" data-testid="use-wording" onClick={accept}>Use this wording</button>
        </>
      )}
    </div>
  );
}

/* What the language model said about one sentence. A reading is used only after a person accepts it. */
function ModelReading({ r, clause, found }) {
  if (!found) return null;
  if (found.state === 'PROPOSED') {
    return (
      <div className="ws-suggest" data-testid="model-reading">
        <p role="status"><strong>Two readings agree. Check it before you use it.</strong> {found.reading}</p>
        <button type="button" className="ws-mini" data-testid="accept-reading" onClick={() => r.acceptReading(found)}>Accept this reading</button>
      </div>
    );
  }
  if (found.state === 'NOT_A_RULE') {
    return (
      <div className="ws-suggest" data-testid="model-reading">
        <p role="status">The language models read this as a remark, not a rule.</p>
        <button type="button" className="ws-mini" onClick={() => r.setAst(toggleClause(r.ast, clause.id, false))}>Leave it out</button>
      </div>
    );
  }
  return (
    <div className="ws-suggest" data-testid="model-reading">
      <p role="status">{found.state === 'UNSURE' ? 'The readings of this sentence do not agree, so none is used. Reword it or leave it out.' : found.reason}</p>
    </div>
  );
}

const ONE_CALL = 12;

export default function PolicyEditor({ r, ast, status, decidingId, openKey, onOpen }) {
  const custom = r.policyId === 'custom';
  const loose = ast.diagnostics.filter((d) => !d.clauseIds.length && d.severity !== 'info');
  const notes = new Map((status?.notUnderstood ?? []).map((n) => [n.id, n]));
  const [all, setAll] = useState(false);
  // Model answers by sentence. They run inside Atlassian, only when someone asks, and only in Jira.
  const [said, setSaid] = useState({});
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState('');
  const open = r.mode === 'forge' ? r.ast.clauses.filter((c) => wantsSecondReading(c) && (said[c.rawText]?.state ?? 'NO_ANSWER') === 'NO_ANSWER') : [];
  const ask = async () => {
    setAsking(true);
    setRefused('');
    const response = await r.bridge.readSentences({ sentences: open.slice(0, ONE_CALL).map((c) => c.rawText) });
    setAsking(false);
    if (response.ok) {
      setSaid((now) => ({ ...now, ...Object.fromEntries(response.data.readings.map((x) => [x.sentence, x])) }));
      // Where the readers disagree the app gives up its own reading too: the sentence goes back to a person.
      r.setAsideReadings(response.data.readings.filter((x) => x.state === 'UNSURE'));
    }
    else setRefused(response.error.message);
  };
  // With the text box open, the list repeats only the sentences that have something to say.
  const attention = (c) => notes.has(c.id) || readAs(c) || !c.enabled
    || ast.diagnostics.some((d) => d.clauseIds.at(0) === c.id && d.severity !== 'info');
  const shown = custom && !all ? ast.clauses.filter(attention) : ast.clauses;

  return (
    <div className="ws-policy">
      {custom && <CustomText source={r.ast.source} ast={r.ast} onText={r.setCustomText} onLeave={r.keepCustomText} />}

      <ol className={`ws-clauses${custom ? ' is-custom' : ''}`}>
        {shown.map((clause) => (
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
            {readAs(clause) && <p className="ws-read">{readAs(clause)}</p>}
            {notes.has(clause.id) && <Unread r={r} note={notes.get(clause.id)} />}
            {wantsSecondReading(clause) && <ModelReading r={r} clause={clause} found={said[clause.rawText]} />}
            {ast.diagnostics.filter((d) => d.clauseIds.at(0) === clause.id && d.severity !== 'info'
              && !(notes.has(clause.id) && ['UNPARSED_CLAUSE', 'AMBIGUOUS_WORDING'].includes(d.code))).map((d) => (
              <p key={d.code + d.message} className="ws-diag">{d.message.replace(/\bc(\d+)\b/g, 'sentence $1')}</p>
            ))}
          </motion.li>
        ))}
      </ol>
      {custom && ast.clauses.length > 0 && (
        <button type="button" className="ws-link" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Hide the sentence list' : 'Adjust sentences one by one'}
        </button>
      )}
      {open.length > 0 && (
        <div className="ws-second-look">
          <button type="button" className="ws-mini" data-testid="ask-model" disabled={asking} onClick={ask}>
            {asking ? 'Reading' : `Ask Atlassian’s language model about ${plural(Math.min(open.length, ONE_CALL), 'sentence')}`}
          </button>
          <p className="ws-small">Two models read each sentence, and a third where they differ. You accept a reading yourself, and it never decides a request.</p>
          {refused && <p className="ws-diag" role="alert">{refused}</p>}
        </div>
      )}
      {!ast.clauses.length && <p className="ws-small">There are no rules yet.</p>}
      {loose.map((d) => <p key={d.code} className="ws-diag">{d.message}</p>)}
    </div>
  );
}
