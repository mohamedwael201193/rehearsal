import { useEffect, useState } from 'react';
import { Button, Card, Chip, Select } from '../../ds/index.js';

const when = (at) => new Date(at).toLocaleString();

/* Optional weekly digest page in Confluence, managed by an administrator. */
export default function Digest({ r }) {
  const [state, setState] = useState(null);
  const [spaces, setSpaces] = useState(null);
  const [spaceId, setSpaceId] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const send = async (name, input = {}) => {
    setBusy(true);
    setProblem('');
    const response = await r.bridge[name](input);
    setBusy(false);
    if (response.ok) {
      setState(response.data);
      setConfirming(false);
    } else setProblem(response.error.message);
  };
  useEffect(() => { send('getDigestDelivery'); }, []);
  const choosing = Boolean(state && !state.demo && state.canManage && !state.enabled);
  useEffect(() => {
    if (!choosing || spaces) return;
    r.bridge.listSpaces({}).then((res) => {
      if (res.ok) setSpaces(res.data.spaces ?? []);
      else setProblem(res.error.message);
    });
  }, [choosing]);

  const last = state?.lastDelivery;
  return (
    <Card aria-labelledby="su-digest-title" data-testid="digest-delivery">
      <header className="su-head">
        <h2 id="su-digest-title">Weekly digest in Confluence</h2>
        {state && !state.demo && <Chip tone={state.enabled ? 'emerald' : 'outline'} dot={state.enabled}>{state.enabled ? 'On' : 'Off'}</Chip>}
      </header>
      <p>The app can keep one page of its own up to date with the weekly spending digest.</p>
      {!state && !problem && <p className="su-muted" role="status">Reading the setting.</p>}
      {state?.demo ? <p className="su-muted">This works in Jira only.</p> : (
        <>
          {last && <p>{last.ok ? `Last delivered ${when(last.at)}.` : `Last try ${when(last.at)} failed. ${last.message}`}</p>}
          {state?.url && <p><a href={state.url} target="_blank" rel="noreferrer">Open the digest page</a></p>}
          {state && !state.canManage && <p className="su-muted">Only a Jira administrator can change this.</p>}
          {choosing && spaces && (
            <div className="su-field">
              <span>Space</span>
              <Select ariaLabel="Space" value={spaceId} disabled={busy} placeholder="Choose a space"
                options={[{ value: '', label: 'Choose a space' }, ...spaces.map((s) => ({ value: s.id, label: `${s.name} (${s.key})` }))]}
                onChange={(v) => { setSpaceId(v); setConfirming(false); }} />
            </div>
          )}
          {choosing && !confirming && <div className="su-actions"><Button variant="primary" disabled={busy || !spaceId} onClick={() => setConfirming(true)}>Turn on digest</Button></div>}
          {choosing && confirming && (
            <div className="su-part">
              <p><strong>Everyone who can open the page will see issue keys, amounts and vendor names, even without access to those issues.</strong></p>
              <div className="su-actions">
                <Button variant="primary" disabled={busy} onClick={() => send('enableDigestDelivery', { spaceId, confirm: true })}>Create the page</Button>
                <Button variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>Cancel</Button>
              </div>
            </div>
          )}
          {state?.enabled && state.canManage && (
            <div className="su-actions">
              <Button variant="primary" disabled={busy} onClick={() => send('sendDigestNow')}>Update page now</Button>
              <Button disabled={busy} onClick={() => send('disableDigestDelivery')}>Turn off (the page stays)</Button>
            </div>
          )}
        </>
      )}
      {problem && <p className="su-problem" role="alert">{problem}</p>}
    </Card>
  );
}
