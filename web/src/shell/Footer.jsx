import { LEDGER_LABEL } from '../../../src/data/q4-finance-ledger.js';
import { Wordmark } from './Header.jsx';
import './shell.css';

export default function Footer() {
  return (
    <footer className="stage-dark site-footer">
      <div className="wrap site-footer-body">
        <Wordmark />
        <div className="muted">
          <p>{LEDGER_LABEL}</p>
          <p>This hosted page does not connect to Jira, Teamwork Graph or Confluence.</p>
        </div>
      </div>
    </footer>
  );
}
