import { useMemo, useState } from 'react';
import { FIX_GOALS, suggestFixes } from '../../../../src/engine/smallest-fix.js';
import { replay } from '../../../../src/engine/replay-engine.js';
import { Button, Drawer, Segmented } from '../../ds/index.js';
import { headline } from '../../workspace/previewModel.js';

function Body({ r, onApplied }) {
  const [goal, setGoal] = useState('fewer_finance');
  const analysis = useMemo(() => {
    if (!r.requests.length) return null;
    return suggestFixes({
      ast: r.ast, requests: r.requests, goal, announcementTeam: r.announcementTeam,
      spaceTeams: r.spaceTeams, knownTeams: r.knownTeams, limit: 3,
    });
  }, [r.ast, r.requests, goal, r.announcementTeam, r.spaceTeams, r.knownTeams]);
  // The engine's wording says Finance; a sample pack may call that review something else.
  const inPack = (words) => words?.replace(/Finance (?=review|queue)/g, `${r.firstReview} `);
  const after = (ast) => headline(replay({ draft: ast, requests: r.requests, announcementTeam: r.announcementTeam, spaceTeams: r.spaceTeams }).summary, r.requests);

  return (
    <div data-testid="smallest-fix">
      <Segmented ariaLabel="Fix goal" value={goal} onChange={setGoal} options={Object.values(FIX_GOALS).map((g) => ({ value: g.id, label: inPack(g.label) }))} />
      {!analysis && <p>Load requests first.</p>}
      {analysis && (
        <>
          <p className="rh-small">{inPack(analysis.honestNote)}</p>
          {!analysis.suggestions.length ? <p>{inPack(analysis.message)}</p> : (
            <ul className="rh-fixes">
              {analysis.suggestions.map((s) => (
                <li key={s.id}>
                  <b>{s.label}</b>
                  <p>{s.goalBefore} → {s.goalAfter} ({s.goalDelta} fewer). {s.otherAnswersMoved} other {s.otherAnswersMoved === 1 ? 'answer moves' : 'answers move'}.</p>
                  <p className="rh-small">With this change: {after(s.nextAst)}.</p>
                  <Button size="sm" onClick={() => { r.setAst(s.nextAst); onApplied(); }}>Apply this fix</Button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

export default function FixDrawer({ r, open, onClose }) {
  return (
    <Drawer open={open} onClose={onClose} title="Suggest a smaller fix" subtitle="The same rule and requests always give the same fixes.">
      <Body r={r} onApplied={onClose} />
    </Drawer>
  );
}
