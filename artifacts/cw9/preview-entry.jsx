import { createRoot } from 'react-dom/client';
import { JiraEmpty, AmountNotice } from '../../web/src/workspace/JiraNotice.jsx';
import '../../web/src/workspace/jira-notice.css';
const log = (x) => () => Promise.resolve({ ok: true, data: { projects: [{ id: '1', key: 'OPS', name: 'Operations' }] } });
const base = { status: 'ready', listProjects: log('list'), seed: log('seed'), useSample: log('sample'), loadFromJql: log('jql') };
const empty = { ...base, requests: [], run: { mode: 'jira', jql: 'labels in ("purchase-request", "purchase") OR project in (10001) ORDER BY created DESC', skipped: 0 } };
const plain = { ...base, requests: [{ amount: null, previousOutcome: null }, { amount: null, previousOutcome: 'AUTO_APPROVED' }, { amount: 400, previousOutcome: null }, { amount: 900, previousOutcome: 'REFUSED' }], run: { mode: 'jira' } };
createRoot(document.getElementById('root')).render(<div style={{ padding: 20, background: '#f4f6f9', minHeight: '100vh', boxSizing: 'border-box' }}><JiraEmpty r={empty} /><AmountNotice r={plain} onSeed={log('seed')} /></div>);
