import { useMemo, useState } from 'react';
import { LayoutGroup, motion } from 'framer-motion';
import { AnimatedNumber, Button, Slider } from '../ds/index.js';
import { stageFigures } from '../stage/stageModel.js';
import { money } from '../workspace/model.js';
import { SPRING_UI } from '../motion/tokens.js';
import { approvalLimit, replayAt } from './preview.js';
import { loadSample, replayWithEdges, NO_EDGES } from './sample.js';
import { Appear, SectionHead } from './bits.jsx';

const sample = loadSample('procurement', 'q1-2027');
const base = replayWithEdges(sample, NO_EDGES);
const limit = approvalLimit(sample.ast);
const byKey = (a, b) => a.key.localeCompare(b.key, 'en', { numeric: true });
const ordered = [...base.requests].sort(byKey);
const approvedIn = (result) => new Set(result.traces.filter((t) => t.rehearsedOutcome === 'AUTO_APPROVED').map((t) => t.requestId));
const DRAFT_APPROVED = approvedIn(base.result);

export default function BeforeAfter() {
  const [value, setValue] = useState(limit.token.value);
  const { result } = useMemo(() => replayAt({
    ast: sample.ast, limit, value, requests: base.requests,
    announcementTeam: sample.policy.announcementTeam, spaceTeams: base.spaceTeams,
  }), [value]);
  const figures = useMemo(() => stageFigures(result, base.requests), [result]);
  const approved = approvedIn(result);
  const before = result.traces.filter((t) => t.previousOutcome === 'AUTO_APPROVED').length;
  const offset = limit.token.start - limit.clause.span.start;
  const head = limit.clause.rawText.slice(0, offset);
  const tail = limit.clause.rawText.slice(offset + limit.token.rawText.length);

  const side = (yes) => ordered.filter((q) => approved.has(q.id) === yes);
  const cell = (q) => (
    <motion.li
      key={q.id} layoutId={`site-cell-${q.id}`} layout="position" transition={SPRING_UI}
      data-approved={approved.has(q.id) || undefined}
      data-moved={approved.has(q.id) !== DRAFT_APPROVED.has(q.id) || undefined}
      title={`${q.key}, ${money(q.amount)}`}
    >
      {q.key.split('-').pop()}
    </motion.li>
  );

  return (
    <section className="site-ba" aria-labelledby="site-ba-title">
      <div className="site-wrap">
        <SectionHead id="site-ba-title" title="Move one number. See who it moves.">Sample data, {ordered.length} requests. Drag the amount in one sentence of the draft.</SectionHead>
        <Appear className="site-ba-control">
          <p className="site-ba-sentence">{head}<b>{money(value)}</b>{tail}</p>
          <Slider value={value} {...limit.spec} onChange={setValue} format={money} ariaLabel="Amount in the sentence" onDark />
          <Button variant="glass" onClick={() => setValue(limit.token.value)} disabled={value === limit.token.value}>Reset to {money(limit.token.value)}</Button>
        </Appear>
        <Appear className="site-ba-figures">
          <div>
            <p className="site-ba-num"><AnimatedNumber value={before} /></p>
            <p>approved without a person, as it happened</p>
          </div>
          <div>
            <p className="site-ba-num is-after"><AnimatedNumber value={approved.size} /></p>
            <p>approved without a person, under this rule</p>
          </div>
          <div aria-live="polite">
            <p className="site-ba-num is-money"><AnimatedNumber value={figures.dollars} format={money} /></p>
            <p>moved: {figures.changed} of {figures.total} requests get a different answer</p>
          </div>
        </Appear>
        <LayoutGroup>
          <div className="site-ba-sides">
            <div>
              <h3>A person decides or it is refused <b>{side(false).length}</b></h3>
              <ul aria-label="Requests not approved by the rule">{side(false).map(cell)}</ul>
            </div>
            <div>
              <h3>Approved by the rule <b>{approved.size}</b></h3>
              <ul aria-label="Requests approved by the rule">{side(true).map(cell)}</ul>
            </div>
          </div>
        </LayoutGroup>
      </div>
    </section>
  );
}
