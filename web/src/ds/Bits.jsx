import { Icon } from './Icon.jsx';
import { Counter } from '../motion/Counter.jsx';
import './ds.css';

export function Card({ as: Tag = 'section', dark = false, className = '', children, ...rest }) {
  return <Tag className={`ds-card ${dark ? 'is-dark' : ''} ${className}`.trim()} {...rest}>{children}</Tag>;
}
export function PageHead({ title, lead, actions }) {
  return <header className="ds-page-head"><div><h1>{title}</h1>{lead && <p>{lead}</p>}</div>{actions && <div className="ds-page-actions">{actions}</div>}</header>;
}
/* tone: neutral | cobalt | emerald | ink | outline */
export function Chip({ tone = 'neutral', dot = false, children, ...rest }) {
  return <span className={`ds-chip is-${tone}`} {...rest}>{dot && <i aria-hidden="true" />}{children}</span>;
}
/* One big figure. value is a number (animated) or a node. */
export function Stat({ label, value, format, line, tone = 'ink', onClick, testId }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className={`ds-stat is-${tone}`} {...(onClick ? { type: 'button', onClick } : {})} data-testid={testId}>
      <span className="ds-stat-label">{label}</span>
      <strong>{typeof value === 'number' ? <Counter value={value} format={format} /> : value}</strong>
      {line && <span className="ds-stat-line">{line}</span>}
    </Tag>
  );
}
export function Notice({ tone = 'neutral', title, children, action, onDark = false, className = '', ...rest }) {
  return <div className={`ds-notice is-${tone} ${className}`.trim()} role="status" data-dark={onDark || undefined} {...rest}><div>{title && <b>{title}</b>}<div>{children}</div></div>{action}</div>;
}
/* The answer to one request. `first` is the first reviewer's name (r.firstReview). */
export function Verdict({ verdict, first = 'Finance', size = 'md', label, onDark = false }) {
  const map = { AUTO_APPROVED: ['Approved', 'tick', 'ok'], NEEDS_FINANCE: [`To ${first}`, 'user', 'person'], NEEDS_VP: ['To VP', 'senior', 'senior'], REFUSED: ['Refused', 'cross', 'no'], UNDECIDED: ['Undecided', 'question', 'open'] };
  const [text, icon, kind] = map[verdict] ?? [String(verdict ?? 'None'), 'question', 'open'];
  return <span className={`ds-verdict is-${kind} is-${size}`} data-dark={onDark || undefined}><Icon name={icon} size={size === 'lg' ? 20 : size === 'sm' ? 14 : 16} />{label ?? text}</span>;
}
