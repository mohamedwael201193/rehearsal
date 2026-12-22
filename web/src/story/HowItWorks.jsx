import { LEDGER_LABEL } from '../../../src/data/q4-finance-ledger.js';
import './story.css';

const TITLE = 'How a spending rule is rehearsed';
const DESC = 'The lines of a written policy become five answer lines. Past requests land on them as notes. '
  + 'A team of people decides which line one note belongs on, and a request with no known team stays on the dashed line. '
  + 'The lines run into a printer and leave as a receipt.';

const LINES = ['Refused', 'VP', 'Finance', 'Approved', 'No team'];

const Dot = ({ x, y }) => <circle className="how-note" cx={x} cy={y} r="6" />;

const Loosened = ({ x, from, to }) => (
  <g>
    <path className="how-stem-emerald" d={`M${x} ${from + 7}V${to - 9}`} />
    <circle className="how-hollow" cx={x} cy={from} r="7" />
    <circle className="how-emerald" cx={x} cy={to} r="9" />
  </g>
);

const Tightened = ({ x, from, to }) => (
  <g>
    <path className="how-stem-cobalt" d={`M${x} ${from - 7}V${to + 9}`} />
    <circle className="how-hollow" cx={x} cy={from} r="7" />
    <path className="how-cobalt" d={`M${x} ${to - 10}l10 10l-10 10l-10-10z`} />
  </g>
);

const Unknown = ({ x, y }) => (
  <g>
    <circle className="how-unknown" cx={x} cy={y} r="11" />
    <text className="how-mark" x={x} y={y + 5} textAnchor="middle">?</text>
  </g>
);

/* People joined to a team ring, centred on the ring. */
const Team = ({ x, y }) => (
  <g>
    <path className="how-thin" d={`M${x} ${y}L${x - 62} ${y - 22}M${x} ${y}L${x - 44} ${y + 26}M${x} ${y}L${x + 56} ${y - 26}M${x} ${y}L${x + 64} ${y + 18}M${x - 62} ${y - 22}L${x - 44} ${y + 26}`} />
    <circle className="how-person" cx={x - 62} cy={y - 22} r="6" />
    <circle className="how-person" cx={x - 44} cy={y + 26} r="6" />
    <circle className="how-person" cx={x + 56} cy={y - 26} r="6" />
    <circle className="how-person" cx={x + 64} cy={y + 18} r="6" />
    <circle className="how-ring" cx={x} cy={y} r="14" />
  </g>
);

function WideDrawing() {
  const ys = [150, 190, 230, 270, 330];
  const dashes = ['38 8 62 8 26 8 44', '54 8 30 8 70 8 22', '24 8 48 8 58 8 46', '66 8 36 8 40 8 38', '32 8 56 8 28 8 70'];
  return (
    <svg className="how-drawing how-wide" viewBox="0 0 1200 400" role="img" aria-labelledby="how-wide-title how-wide-desc">
      <title id="how-wide-title">{TITLE}</title>
      <desc id="how-wide-desc">{DESC}</desc>

      <path className="how-thin" d="M1 40H232L260 68V372H1zM232 40V68H260" />
      <text x="24" y="28">Policy</text>
      <path className="how-text-ink" d="M24 82H176" />
      <path className="how-text" d="M24 106H212" />
      {ys.map((y, i) => (
        <g key={LINES[i]}>
          <path className="how-text" strokeDasharray={dashes[i]} d={`M24 ${y}H236`} />
          <path className={i === 4 ? 'how-staff how-dashed' : 'how-staff'} d={`M236 ${y}H1052`} />
          <text x="276" y={y - 9}>{LINES[i]}</text>
        </g>
      ))}

      <text x="400" y="28">Past requests</text>
      <path className="how-drop" d="M412 44V263M468 44V223M524 44V183M580 44V263" />
      <Dot x={412} y={270} />
      <Dot x={468} y={230} />
      <Dot x={524} y={190} />
      <Tightened x={580} from={270} to={190} />

      <text x="778" y="28" textAnchor="middle">Team from Teamwork Graph</text>
      <Team x={778} y={84} />
      <path className="how-thin" d="M778 98V223" />
      <Loosened x={778} from={230} to={270} />

      <Dot x={870} y={150} />
      <Unknown x={940} y={330} />

      <rect className="how-slot" x="1048" y="112" width="16" height="256" />
      <path className="how-thin" d="M1064 128H1184V346l-10-8l-10 8l-10-8l-10 8l-10-8l-10 8l-10-8l-10 8l-10-8l-10 8l-10-8l-10 8" />
      <text x="1124" y="28" textAnchor="middle">Receipt</text>
      <path className="how-text-ink" d="M1084 158H1164" />
      <path className="how-text" d="M1084 188H1132M1148 188H1164M1084 212H1120M1148 212H1164M1084 236H1138M1148 236H1164M1084 260H1112M1148 260H1164" />
      <path className="how-staff how-dashed" d="M1084 284H1164" />
      <path className="how-text" d="M1084 308H1164" />
    </svg>
  );
}

function TallDrawing() {
  const xs = [36, 108, 180, 252, 324];
  const bends = [118, 100, 82, 64, 46];
  return (
    <svg className="how-drawing how-tall" viewBox="0 0 360 640" role="img" aria-labelledby="how-tall-title how-tall-desc">
      <title id="how-tall-title">{TITLE}</title>
      <desc id="how-tall-desc">{DESC}</desc>

      <path className="how-thin" d="M1 1H331L359 29V140H1zM331 1V29H359" />
      <text x="16" y="26">Policy</text>
      {xs.map((x, i) => (
        <g key={LINES[i]}>
          <path
            className={i === 4 ? 'how-staff how-dashed' : 'how-staff'}
            d={`M16 ${bends[i]}H${x - 14}Q${x} ${bends[i]} ${x} ${bends[i] + 14}V540`}
          />
          <text x={x} y={i % 2 ? 188 : 166} textAnchor="middle" className="how-label">{LINES[i]}</text>
        </g>
      ))}

      <Dot x={36} y={228} />
      <Dot x={180} y={250} />
      <Dot x={252} y={272} />
      <path className="how-stem-cobalt" d="M173 306H118" />
      <circle className="how-hollow" cx="180" cy="306" r="7" />
      <path className="how-cobalt" d="M108 296l10 10l-10 10l-10-10z" />

      <text x="16" y="350" className="how-label">Team from Teamwork Graph</text>
      <Team x={144} y={400} />
      <path className="how-thin" d="M158 400H216V448" />
      <path className="how-stem-emerald" d="M187 448H243" />
      <circle className="how-hollow" cx="180" cy="448" r="7" />
      <circle className="how-emerald" cx="252" cy="448" r="9" />

      <Unknown x={324} y={496} />

      <rect className="how-slot" x="12" y="540" width="336" height="14" />
      <path className="how-thin" d="M60 554V618l12-8l12 8l12-8l12 8l12-8l12 8l12-8l12 8l12-8l12 8l12-8l12 8l12-8l12 8l12-8l12 8l12-8l12 8l12-8l12 8V554" />
      <path className="how-text-ink" d="M84 574H276" />
      <path className="how-text" d="M84 592H190M240 592H276" />
      <text x="180" y="638" textAnchor="middle">Receipt</text>
    </svg>
  );
}

export function HowItWorks() {
  return (
    <section className="wrap section how" aria-labelledby="how-title">
      <h2 id="how-title" className="type-section">How it works</h2>
      <WideDrawing />
      <TallDrawing />
      <div className="how-sentences">
        <p>The rule becomes conditions you can check.</p>
        <p>Every past request is answered again, using the requester&apos;s team from Teamwork Graph.</p>
        <p>The receipt records exactly what was tested.</p>
      </div>
      <p className="how-note-text">This hosted page uses sample teams and does not call Teamwork Graph.</p>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="wrap story-footer">
      <p>{LEDGER_LABEL}</p>
      <p>This hosted page does not connect to Jira, Teamwork Graph or Confluence.</p>
    </footer>
  );
}

export default HowItWorks;
