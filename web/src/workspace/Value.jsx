import { valueWords } from './model.js';

/* A request's figures. Each one, such as "10 days", stays on one line; the breaks fall between them. */
export default function Value({ request }) {
  return valueWords(request).split(' · ').map((part, i) => (
    <span key={part}>{i > 0 && ' · '}<span className="ws-value">{part}</span></span>
  ));
}
