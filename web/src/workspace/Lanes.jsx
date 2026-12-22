import { laneView } from './cw33.js';

export default function Lanes({ routing }) {
  const view = laneView(routing);
  if (!view) return null;
  return (
    <section className="ws-dial ws-lanes" aria-label="Approval lanes" data-testid="lanes">
      <h3>Lanes</h3>
      <table>
        <thead><tr><th scope="col">Lane</th><th scope="col">Before</th><th scope="col">After</th><th scope="col">Delta</th></tr></thead>
        <tbody>
          {view.lanes.map((l) => (
            <tr key={l.lane}><th scope="row">{l.lane}</th><td>{l.before}</td><td>{l.after}</td><td>{l.delta > 0 ? `+${l.delta}` : l.delta}</td></tr>
          ))}
        </tbody>
      </table>
      {view.rerouted > 0 && <p className="ws-small"><strong>{view.rerouted} rerouted</strong>: same level of approval, different people.</p>}
    </section>
  );
}
