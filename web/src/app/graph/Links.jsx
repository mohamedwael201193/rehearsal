import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { AnimatedNumber as Counter, Button, Select, Verdict } from '../../ds/index.js';
import { SPRING_UI } from '../../motion/tokens.js';
import { localReplay } from '../../rehearsalModel.js';
import { plural, valueWords } from '../../workspace/model.js';
import { SAMPLE_OVERLAY_WARNING } from '../../../../src/forge/notices.js';
import { useApp } from '../context.js';
import LinkMap from './LinkMap.jsx';
import { linkModel } from './model.js';

export default function Links({ r }) {
  const app = useApp();
  const model = linkModel(r);
  const [selected, setSelected] = useState('teams');
  const [wanted, setWanted] = useState(null);
  const link = model.links[selected];
  const undecided = r.result.summary.undecided;

  // The sales pack has to be on screen before its draft can be chosen.
  useEffect(() => {
    if (wanted && r.packId === 'sales-discounts') { r.selectPolicy(wanted); setWanted(null); }
  }, [wanted, r.packId]);

  const base = useMemo(
    () => localReplay({ ast: r.ast, requests: r.baseRequests, announcementTeam: r.announcementTeam }),
    [r.ast, r.baseRequests, r.announcementTeam],
  );
  const lost = useMemo(() => {
    const before = new Map(base.traces.map((t) => [t.requestId, t.rehearsedOutcome]));
    const byId = new Map(r.requests.map((q) => [q.id, q]));
    return r.result.traces
      .filter((t) => t.rehearsedOutcome === 'UNDECIDED' && before.get(t.requestId) && before.get(t.requestId) !== 'UNDECIDED')
      .map((t) => ({ request: byId.get(t.requestId), was: before.get(t.requestId) }))
      .filter((x) => x.request);
  }, [base, r.result, r.requests]);

  const press = (l) => {
    setSelected(l.id);
    if (l.used && !l.locked) r.toggleEdge(l.id);
  };

  const goalDraft = r.policies.find((p) => /goal/.test(p.id));
  let tryDraft = null;
  if (selected === 'goals' && !link.used && goalDraft) tryDraft = { label: 'Try Goal-backed draft', run: () => r.selectPolicy(goalDraft.id), testId: 'try-goal-draft' };
  if (selected === 'health' && !link.used && model.sample) {
    tryDraft = { label: 'Try a draft that reads goal health', run: () => { r.selectPack('sales-discounts'); setWanted('revops-goal'); } };
  }
  const choosing = r.forge && !model.sample;
  const ladder = model.ladder;

  return (
    <div className="tg-links" data-testid="graph-strip">
      {r.overlayActive && <p className="tg-warning" role="alert" data-testid="sample-overlay-warning">{SAMPLE_OVERLAY_WARNING}</p>}
      <div className="tg-stage">
        <section className="tg-canvas" data-dark aria-label="Links the rule reads">
          <header>
            <p>{model.sample ? 'Sample data. ' : ''}Press a link to take it away and watch the answers.</p>
          </header>
          <LinkMap model={model} undecided={undecided} selected={selected} onPress={press} />
        </section>

        <aside className="tg-side">
          <div className="tg-count" aria-live="polite">
            <strong data-some={undecided > 0 || undefined}><Counter value={undecided} /></strong>
            <span>undecided of {plural(r.result.summary.total, 'request')}</span>
          </div>
          <div className="tg-about" aria-live="polite">
            <h2>{link.name}</h2>
            <p className="tg-line-words" data-testid={selected === 'goals' ? 'goals-metric' : selected === 'space' ? 'space-metric' : undefined}>{link.line}</p>
            <p>{link.note}</p>
            {tryDraft && <Button variant="primary" onClick={tryDraft.run} data-testid={tryDraft.testId}>{tryDraft.label}</Button>}
          </div>
        </aside>
      </div>

      <div className="tg-under">
        <section aria-labelledby="tg-lost-title">
          <h2 id="tg-lost-title">{lost.length ? `${plural(lost.length, 'request')} lost ${lost.length === 1 ? 'its' : 'their'} answer` : 'No request has lost its answer'}</h2>
          {lost.length ? (
            <ul className="tg-lost">
              <AnimatePresence initial={false}>
                {lost.map(({ request, was }) => (
                  <motion.li key={request.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={SPRING_UI}>
                    <button type="button" onClick={() => app.explain(request.id)}>
                      <b>{request.key}</b><span>{valueWords(request)}</span>
                      <span className="tg-was">was <Verdict verdict={was} first={r.firstReview} size="sm" /></span>
                    </button>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          ) : <p className="tg-muted">Break a link on the map to see which requests can no longer be decided.</p>}
        </section>

        <div className="tg-options">
          {model.goalsEmptyOnSite && <Button onClick={() => r.setUseSampleGraph(true)} data-testid="use-sample-graph">Use sample graph</Button>}
          {!model.sample && r.useSampleGraph && <Button onClick={() => r.setUseSampleGraph(false)}>Clear the sample graph</Button>}
          {choosing && r.spaces?.length > 0 && (
            <label className="tg-field">Announcement space
              <Select ariaLabel="Announcement space" value={r.spaceId} placeholder="Not chosen" testId="space-select" onChange={(v) => r.chooseSpace(v)}
                options={[{ value: '', label: 'Not chosen' },
                  ...(r.spaceId && !r.spaces.some((s) => s.id === r.spaceId) ? [{ value: r.spaceId, label: 'Current space' }] : []),
                  ...r.spaces.map((s) => ({ value: s.id, label: `${s.name} (${s.key})` }))]} />
            </label>
          )}
          {choosing && r.spacesError && <p className="tg-muted">Spaces could not be listed. {r.spacesError}</p>}
          {choosing && r.spaces && !r.spaces.length && <p className="tg-muted">No Confluence space is visible to you.</p>}
          {ladder && (
            <details className="tg-more" data-testid="graph-impact">
              <summary>Measured graph impact</summary>
              <dl>
                <div><dt>With the graph</dt><dd>{ladder.full} undecided</dd></div>
                <div><dt>Without team links</dt><dd>{ladder.withoutTeams}</dd></div>
                <div><dt>Without goal links</dt><dd>{ladder.withoutGoals}</dd></div>
                <div><dt>Without either</dt><dd>{ladder.withoutGraph}</dd></div>
                {ladder.withoutHealth !== undefined && <div><dt>Without goal health only</dt><dd>{ladder.withoutHealth}</dd></div>}
              </dl>
              <p className="tg-api">{Object.values(model.links).map((l) => l.api).join(' · ')}</p>
            </details>
          )}
        </div>
      </div>
    </div>
  );
}
