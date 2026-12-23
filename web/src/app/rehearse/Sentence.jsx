/* What the engine could not read, and the two ways a person can answer it. Used beside the rule and in the editor. */
import { toggleClause } from '../../../../src/engine/policy-compiler.js';
import { applyWording } from '../../workspace/previewModel.js';
import { Button } from '../../ds/index.js';

export function Unread({ r, note }) {
  const { suggestion } = note;
  const accept = () => {
    const next = applyWording(r.ast, note.id, suggestion.wording);
    if (next) r.acceptWording(next);
  };
  return (
    <div className="rh-unread" data-testid="unread">
      <p><b>{!/not understood/i.test(note.reason) && 'Not understood. '}{note.reason}</b></p>
      {suggestion && (
        <>
          <p>Nearest supported wording: <q>{suggestion.wording}</q></p>
          {suggestion.leavesOut?.length > 0 && <p>It leaves out: {suggestion.leavesOut.join('; ')}.</p>}
          <Button size="sm" data-testid="use-wording" onClick={accept}>Use this wording</Button>
        </>
      )}
    </div>
  );
}

/* A model reading is used only after a person accepts it. */
export function ModelReading({ r, clause, found }) {
  if (!found) return null;
  if (found.state === 'PROPOSED') {
    return (
      <div className="rh-unread" data-testid="model-reading">
        <p role="status"><b>Two readings agree. Check it before you use it.</b> {found.reading}</p>
        <Button size="sm" data-testid="accept-reading" onClick={() => r.acceptReading(found)}>Accept this reading</Button>
      </div>
    );
  }
  if (found.state === 'NOT_A_RULE') {
    return (
      <div className="rh-unread" data-testid="model-reading">
        <p role="status">The language models read this as a remark, not a rule.</p>
        <Button size="sm" onClick={() => r.setAst(toggleClause(r.ast, clause.id, false))}>Leave it out</Button>
      </div>
    );
  }
  return (
    <div className="rh-unread" data-testid="model-reading">
      <p role="status">{found.state === 'UNSURE' ? 'The readings of this sentence do not agree, so none is used. Reword it or leave it out.' : found.reason}</p>
    </div>
  );
}

export const diagnosticsFor = (ast, clause, unread) => ast.diagnostics
  .filter((d) => d.clauseIds.at(0) === clause.id && d.severity !== 'info' && !(unread && ['UNPARSED_CLAUSE', 'AMBIGUOUS_WORDING'].includes(d.code)))
  .map((d) => ({ key: d.code + d.message, text: d.message.replace(/\bc(\d+)\b/g, 'sentence $1') }));
