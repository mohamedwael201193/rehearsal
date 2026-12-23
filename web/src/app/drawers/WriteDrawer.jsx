import { useEffect, useRef, useState } from 'react';
import { toggleClause, wantsSecondReading } from '../../../../src/engine/policy-compiler.js';
import { Button, Drawer, Toggle } from '../../ds/index.js';
import { plural } from '../../workspace/model.js';
import { headline, readAs } from '../../workspace/previewModel.js';
import { diagnosticsFor, ModelReading, Unread } from '../rehearse/Sentence.jsx';
import { EXAMPLE } from '../rehearse/draft.js';

const ONE_CALL = 12;

function Text({ source, ast, onText, onLeave }) {
  const [draft, setDraft] = useState(source);
  const sent = useRef(source);
  const timer = useRef(null);
  const send = useRef(onText);
  send.current = onText;
  const leave = useRef(onLeave);
  leave.current = onLeave;
  const waiting = useRef(null);

  // Follow edits made elsewhere (undo, reset, accepted wording) without overwriting what is being typed.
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
    <div className="rh-write">
      <textarea autoFocus
        aria-label="Policy text, one rule in each sentence" rows={8} value={draft} maxLength={20000}
        placeholder="Purchases over $500 need Finance approval."
        onChange={(e) => change(e.target.value)}
        onBlur={() => {
          clearTimeout(timer.current);
          waiting.current = null;
          if (draft !== sent.current) { sent.current = draft; send.current(draft); }
        }}
      />
      <p className="rh-small" aria-live="polite">
        {draft.trim() ? `${plural(understood, 'sentence')} understood.` : 'Write a rule, for example: Purchases over $500 need Finance approval.'}
        {lost.length > 0 && <b> {plural(lost.length, 'sentence')} not understood, marked below.</b>}
      </p>
    </div>
  );
}

function Body({ r, status }) {
  // Model answers by sentence. They run inside Atlassian, only when someone asks, and only in Jira.
  const [said, setSaid] = useState({});
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState('');
  const { ast } = r;
  const notes = new Map(status.notUnderstood.map((n) => [n.id, n]));
  const open = r.mode === 'forge' ? ast.clauses.filter((c) => wantsSecondReading(c) && (said[c.rawText]?.state ?? 'NO_ANSWER') === 'NO_ANSWER') : [];
  const ask = async () => {
    setAsking(true);
    setRefused('');
    const response = await r.bridge.readSentences({ sentences: open.slice(0, ONE_CALL).map((c) => c.rawText) });
    setAsking(false);
    if (response.ok) {
      setSaid((now) => ({ ...now, ...Object.fromEntries(response.data.readings.map((x) => [x.sentence, x])) }));
      // Where the readers disagree the app gives up its own reading too: the sentence goes back to a person.
      r.setAsideReadings(response.data.readings.filter((x) => x.state === 'UNSURE'));
    } else setRefused(response.error.message);
  };
  const loose = ast.diagnostics.filter((d) => !d.clauseIds.length && d.severity !== 'info');

  return (
    <>
      {r.policyId === 'custom' && <Text source={ast.source} ast={ast} onText={r.setCustomText} onLeave={r.keepCustomText} />}
      <div className="rh-write-tools">
        <Button size="sm" onClick={() => r.setCustomText(EXAMPLE)}>Use the example</Button>
        <p className="rh-live" data-testid="write-result">{status.canReplay ? `${headline(r.result.summary, r.requests)}.` : status.message}</p>
      </div>
      <h3>How each sentence is read</h3>
      <ol className="rh-read">
        {ast.clauses.map((clause) => {
          const note = notes.get(clause.id);
          return (
            <li key={clause.id} className={clause.kind === 'unparsed' ? 'is-lost' : clause.enabled ? '' : 'is-off'}>
              <Toggle hideLabel label={`Use sentence ${clause.index + 1}`} checked={clause.enabled} onChange={(on) => r.setAst(toggleClause(r.ast, clause.id, on))} />
              <div>
                <p>{clause.rawText}</p>
                {readAs(clause) && <p className="rh-small">{readAs(clause)}</p>}
                {note && <Unread r={r} note={note} />}
                {wantsSecondReading(clause) && <ModelReading r={r} clause={clause} found={said[clause.rawText]} />}
                {diagnosticsFor(ast, clause, note).map((d) => <p key={d.key} className="rh-diag">{d.text}</p>)}
              </div>
            </li>
          );
        })}
      </ol>
      {open.length > 0 && (
        <div>
          <Button data-testid="ask-model" disabled={asking} onClick={ask}>
            {asking ? 'Reading' : `Ask Atlassian’s language model about ${plural(Math.min(open.length, ONE_CALL), 'sentence')}`}
          </Button>
          <p className="rh-small">Two models read each sentence, and a third where they differ. You accept a reading yourself, and it never decides a request.</p>
          {refused && <p className="rh-diag" role="alert">{refused}</p>}
        </div>
      )}
      {!ast.clauses.length && <p className="rh-small">There are no rules yet.</p>}
      {loose.map((d) => <p key={d.code} className="rh-diag">{d.message}</p>)}
    </>
  );
}

export default function WriteDrawer({ r, status, open, onClose }) {
  return (
    <Drawer open={open} onClose={onClose} width={560} title="Write your own rule" subtitle="One rule in each sentence. The result updates as you type."
      footer={<Button variant="primary" onClick={onClose}>See the result</Button>}>
      <Body r={r} status={status} />
    </Drawer>
  );
}
