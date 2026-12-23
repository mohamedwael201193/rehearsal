import { useMemo, useState } from 'react';
import { PageHead, Chip } from '../../ds/index.js';
import { evaluateRequest } from '../../../../src/engine/replay-engine.js';
import RequestForm from '../check/RequestForm.jsx';
import Answer from '../check/Answer.jsx';
import Trace from '../check/Trace.jsx';
import Signer from '../check/Signer.jsx';
import { factsOf, traceRows, blank } from '../check/model.js';
import '../check/check.css';

export default function RuleCheck({ r }) {
  const [draft, setDraft] = useState(null);
  const [sampleId, setSampleId] = useState('');
  // Until something is chosen, the first loaded request is on screen, so the answer is never empty.
  const request = draft ?? (r.requests[0] ? factsOf(r.requests[0]) : blank(r.requests));
  const shownId = draft ? sampleId : r.requests[0]?.id ?? '';
  const outcome = useMemo(() => evaluateRequest(r.ast, request, { history: r.requests }), [r.ast, request, r.requests]);
  const rows = useMemo(() => traceRows(r.ast, request, r.requests, outcome), [r.ast, request, r.requests, outcome]);

  return (
    <div className="rc">
      <PageHead title="Rule Check" lead={`One request against “${r.title}”. Change a fact and the answer moves.`}
        actions={<Chip tone="outline">What-if, nothing is saved</Chip>} />
      <div className="rc-grid">
        <RequestForm r={r} request={request} sampleId={shownId}
          onSample={(q) => { setSampleId(q.id); setDraft(factsOf(q)); }}
          onChange={(patch) => { setSampleId(shownId); setDraft({ ...request, ...patch }); }} />
        <div className="rc-result">
          <Answer r={r} request={request} outcome={outcome} />
          <Trace rows={rows} />
          <Signer r={r} request={request} outcome={outcome} />
        </div>
      </div>
    </div>
  );
}
