import { Icon } from '../ds/index.js';
import proof from '../proof.json';
import { REPO_URL } from '../links.js';
import { Appear, SectionHead } from './bits.jsx';

const n = (v) => v.toLocaleString('en-US');

/* Recorded results, worded as in the README. */
const BUILD = [
  [`${n(proof.tests.passed)} of ${n(proof.tests.total)}`, `automated tests pass, including ${n(proof.fuzz.cases)} generated cases.`],
  [`${proof.attacks.blocked} of ${proof.attacks.total}`, `scripted attacks on the approval gate blocked, and ${proof.attacks.honest} of ${proof.attacks.honest} honest requests pass. Jira, storage and the graph are stand-ins.`],
  [`${proof.attacks.removals} of ${proof.attacks.total}`, 'attacks get through when their check is taken out, so each check is doing the work.'],
  [String(proof.externalHosts), 'external hosts declared by the app.'],
];
const SEEN = [
  'A workflow transition was blocked, an approval was signed, and the transition was allowed.',
  'A published rule and an approval were accepted by Teamwork Graph and read back the same.',
];
const NOT_YET = [
  'Search had not indexed them after more than two hours.',
  'No person has pressed Sign in Jira yet. The recorded approval was signed through a temporary test hook that called the signing code of the app.',
];

function Marks({ items, icon }) {
  return (
    <ul>
      {items.map((t) => <li key={t}><Icon name={icon} size={20} /><span>{t}</span></li>)}
    </ul>
  );
}

export default function ProofWall() {
  return (
    <section className="site-proof" id="proof" aria-labelledby="site-proof-title">
      <div className="site-wrap">
        <SectionHead id="site-proof-title" title="What held, and what missed.">Each figure has its own data set and its own count. They measure different things.</SectionHead>

        <dl className="site-build">
          {BUILD.map(([figure, text], i) => (
            <Appear key={text} delay={i * 60}>
              <dt>{figure}</dt>
              <dd>{text}</dd>
            </Appear>
          ))}
        </dl>

        <div className="site-pair">
          <Appear>
            <h3><Icon name="tick" />Agreed on public records</h3>
            <p className="site-giant">581<small> of 581</small></p>
            <p>A separate calculation agrees on every one of 581 public purchase-order records from the District of Columbia. They are public records, not a customer.</p>
            <p className="site-giant">54<small> of 581</small></p>
            <p>would change, $959,243, if a $10,000 limit were raised to $25,000. The what-if limit is ours, not the District’s.</p>
          </Appear>
          <Appear delay={80}>
            <h3><Icon name="cross" />Missed in a blind reading test</h3>
            <p className="site-giant">26<small> of 32</small></p>
            <p>rules read (81%; target 88%, missed). 40 sentences from 26 public organisations, locked before the reader ran, scored once.</p>
            <p className="site-giant">3<small> wrong</small></p>
            <p>readings (target at most 1, missed). None of them decides a request.</p>
          </Appear>
        </div>

        <div className="site-pair site-live">
          <Appear>
            <h3>Seen in our own Jira test site, 23 December 2026</h3>
            <Marks items={SEEN} icon="tick" />
          </Appear>
          <Appear delay={80}>
            <h3>Not yet</h3>
            <Marks items={NOT_YET} icon="cross" />
          </Appear>
        </div>
        <Appear as="p" className="site-proof-more">
          <a href={`${REPO_URL}#proof`} target="_blank" rel="noreferrer">Read how each figure was measured, and every limit</a>
        </Appear>
      </div>
    </section>
  );
}
