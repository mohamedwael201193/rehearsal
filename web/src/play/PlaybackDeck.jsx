import { useMemo } from 'react';
import { inKeyOrder } from '../workspace/model.js';
import './play.css';

const WORDS = { loosened: 'Loosened', tightened: 'Tightened', refused: 'Refused', undecided: 'Undecided' };

export function tickKind(trace) {
  if (!trace) return 'same';
  if (trace.rehearsedOutcome === 'UNDECIDED') return 'undecided';
  return { LOOSENED: 'loosened', TIGHTENED: 'tightened', NEWLY_BLOCKED: 'refused' }[trace.flipDirection] ?? 'same';
}

function Icon({ name }) {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
      {name === 'play' && <path d="M5 3L17 10L5 17Z" />}
      {name === 'pause' && <path d="M5 3H8.5V17H5ZM11.5 3H15V17H11.5Z" />}
      {name === 'replay' && <><path className="deck-arc" d="M4.6 7.2A6.2 6.2 0 1 1 4 11.4" /><path d="M2 3.4L9 6L3.4 10.6Z" /></>}
    </svg>
  );
}

/*
  The transport: one tick per request in key order, coloured, sized and placed by its real direction,
  over a native range input. Ticks up to the playhead are lit.
*/
export default function PlaybackDeck({ playback, requests, result }) {
  const { total, answered, playing, state } = playback;
  const ticks = useMemo(() => {
    const traces = new Map(result.traces.map((t) => [t.requestId, t]));
    return inKeyOrder(requests).map((q) => ({ id: q.id, kind: tickKind(traces.get(q.id)) }));
  }, [requests, result]);
  const key = answered ? state?.request?.key : null;
  const action = playing ? 'pause' : total && answered >= total ? 'replay' : 'play';
  const label = { pause: 'Pause', play: 'Play', replay: 'Replay' }[action];
  const counts = ticks.reduce((all, t) => ({ ...all, [t.kind]: (all[t.kind] ?? 0) + 1 }), {});

  return (
    <div className="deck" role="group" aria-label="Replay the past requests">
      <button type="button" className="deck-button" aria-label={label} title={label} disabled={!total} onClick={playback.toggle}>
        <Icon name={action} />
      </button>
      <div className="deck-track">
        <div className="deck-ticks" aria-hidden="true">
          {ticks.map((tick, i) => <span key={tick.id} className={`deck-tick is-${tick.kind}${i < answered ? ' is-lit' : ''}`}><i /></span>)}
        </div>
        <input
          type="range" className="deck-range" aria-label="Requests answered" min="0" max={total} step="1" value={answered}
          aria-valuetext={`${answered} of ${total}${key ? `, ${key}` : ''}`}
          disabled={!total}
          onChange={(e) => playback.seek(Number(e.target.value))}
        />
      </div>
      <p className="deck-count">
        <strong>{answered} / {total}</strong>
        <span className="deck-key">{key ?? 'Not started'}</span>
      </p>
      <p className="deck-legend">
        {Object.entries(WORDS).map(([kind, word]) => (
          <span key={kind}><span className={`deck-tick is-${kind} is-lit`} aria-hidden="true"><i /></span>{word} {counts[kind] ?? 0}</span>
        ))}
        <span><span className="deck-tick is-same is-lit" aria-hidden="true"><i /></span>Unchanged {counts.same ?? 0}</span>
      </p>
    </div>
  );
}
