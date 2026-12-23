/* The locked-40-v4 run, as recorded in test/fixtures/policy-sentences. Scored once, never rerun to improve it. */
const CELLS = [
  ...Array(26).fill(['read', 'Rule read correctly']), ...Array(4).fill(['unread', 'Rule not understood']), ...Array(2).fill(['wrong', 'Rule read wrongly']),
  ...Array(7).fill(['alone', 'No rule, left alone']), ...Array(1).fill(['wrong', 'No rule, read as one']),
];

export default function Blind() {
  return (
    <div className="pf-split">
      <div className="pf-story">
        <p className="pf-big">26 <span>of 32 rules read</span></p>
        <p className="pf-claim">81%. The target was 88%, and it was missed.</p>
        <p>40 sentences from 26 public organisations, locked by hash before the reader was run on them, then scored once. 32 of them state a rule.</p>
        <p className="pf-muted">Wrong readings do not decide a request: each one is left as words or as a duty for a person.</p>
      </div>
      <div className="pf-tables">
        <div className="pf-scroll">
          <table className="pf-table">
            <thead><tr><th scope="col">Measured</th><th scope="col">Result</th><th scope="col">Target</th><th scope="col">Outcome</th></tr></thead>
            <tbody>
              <tr><th scope="row">Rules read, with the second reading</th><td>26 of 32 (81%)</td><td>at least 88%</td><td className="pf-missed">Missed</td></tr>
              <tr><th scope="row">Wrong readings, with the second reading</th><td>3</td><td>at most 1</td><td className="pf-missed">Missed</td></tr>
              <tr><th scope="row">Rules read, our own reader alone</th><td>13 of 32 (41%)</td><td>none set apart</td><td>3 wrong</td></tr>
            </tbody>
          </table>
        </div>
        <figure className="pf-forty">
          <div aria-hidden="true">{CELLS.map(([kind, title], i) => <i key={i} data-kind={kind} title={title} />)}</div>
          <figcaption>
            <span><i data-kind="read" />26 rules read</span><span><i data-kind="unread" />4 not understood</span>
            <span><i data-kind="wrong" />3 wrong</span><span><i data-kind="alone" />7 non-rules left alone</span>
          </figcaption>
        </figure>
      </div>
    </div>
  );
}
