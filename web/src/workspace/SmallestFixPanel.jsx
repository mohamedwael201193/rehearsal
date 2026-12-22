import { useMemo, useState } from 'react';
import { FIX_GOALS, suggestFixes } from '../../../src/engine/smallest-fix.js';

export default function SmallestFixPanel({ r, onPreviewAst, open: controlledOpen, onOpenChange }) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen ?? localOpen;
  const setOpen = (v) => {
    const next = typeof v === 'function' ? v(open) : v;
    setLocalOpen(next);
    onOpenChange?.(next);
  };
  const [goal, setGoal] = useState('fewer_finance');

  const analysis = useMemo(() => {
    if (!open || !r.requests.length) return null;
    return suggestFixes({
      ast: r.ast,
      requests: r.requests,
      goal,
      announcementTeam: r.announcementTeam,
      spaceTeams: r.spaceTeams,
      knownTeams: r.knownTeams,
      limit: 3,
    });
  }, [open, r.ast, r.requests, goal, r.announcementTeam, r.spaceTeams, r.knownTeams]);

  // The engine's wording says Finance; a sample pack may call that review something else.
  const inPack = (words) => words?.replace(/Finance (?=review|queue)/g, `${r.firstReview} `);

  const applyFix = (suggestion) => {
    onPreviewAst(null);
    r.setAst(suggestion.nextAst);
  };

  return (
    <div className="ws-fix" data-testid="smallest-fix">
      <button
        type="button"
        className="ws-fix-trigger"
        title="Deterministic: the same rule and requests always give the same fixes"
        aria-expanded={open}
        onClick={() => {
          if (open) onPreviewAst(null);
          setOpen((v) => !v);
        }}
      >
        <span>{open ? 'Hide suggested fixes' : 'Suggest a fix'}</span>
      </button>

      {open && (
        <div className="ws-fix-body">
          <div className="ws-fix-goals" role="group" aria-label="Fix goal">
            {Object.values(FIX_GOALS).map((g) => (
              <button
                key={g.id}
                type="button"
                className={`ws-fix-goal${goal === g.id ? ' is-active' : ''}`}
                aria-pressed={goal === g.id}
                onClick={() => { onPreviewAst(null); setGoal(g.id); }}
              >
                {inPack(g.label)}
              </button>
            ))}
          </div>

          {analysis && (
            <>
              <p className="ws-fix-note">{inPack(analysis.honestNote)}</p>
              {analysis.suggestions.length === 0 ? (
                <p className="ws-fix-empty">{inPack(analysis.message)}</p>
              ) : (
                <ul className="ws-fix-list">
                  {analysis.suggestions.map((s) => (
                    <li
                      key={s.id}
                      className="ws-fix-item"
                      onMouseEnter={() => onPreviewAst(s.nextAst)}
                      onMouseLeave={() => onPreviewAst(null)}
                      onFocus={() => onPreviewAst(s.nextAst)}
                      onBlur={() => onPreviewAst(null)}
                    >
                      <div className="ws-fix-desc">
                        <strong>{s.label}</strong>
                        <span>
                          {s.goalBefore} → {s.goalAfter} ({s.goalDelta} fewer) · {s.otherAnswersMoved} other {s.otherAnswersMoved === 1 ? 'answer moves' : 'answers move'}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="ws-fix-apply"
                        onClick={() => applyFix(s)}
                      >
                        Apply
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
