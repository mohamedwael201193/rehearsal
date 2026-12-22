import { useEffect, useState } from 'react';
import Select from '../ui/Select.jsx';

const when = (at) => new Date(at).toLocaleString();

/* Optional weekly digest page in Confluence, managed by an administrator. */
export default function DigestDelivery({ r }) {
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
    <section className="fs-card ws" aria-labelledby="fs-digest-title" data-testid="digest-delivery">
      <header className="fs-card-head">
        <h2 id="fs-digest-title">Weekly digest in Confluence</h2>
        {state && !state.demo && <span className="fs-chip">{state.enabled ? 'On' : 'Off'}</span>}
      </header>
      {state?.demo ? <p className="fs-note">This works in Jira only.</p> : (
        <>
          <p className="fs-note">The app can keep one page of its own up to date with the weekly spending digest.</p>
          {last && <p className="fs-note">{last.ok ? `Last delivered ${when(last.at)}.` : `Last try ${when(last.at)} failed. ${last.message}`}</p>}
          {state?.url && <p className="fs-note"><a href={state.url} target="_blank" rel="noreferrer">Open the digest page</a></p>}
          {state && !state.canManage && <p className="fs-note">Only a Jira administrator can change this.</p>}
          {choosing && spaces && (
            <label className="ws-field">
              Space
              <Select ariaLabel="Space" value={spaceId} disabled={busy} placeholder="Choose a space"
                options={[{ value: '', label: 'Choose a space' }, ...spaces.map((s) => ({ value: s.id, label: `${s.name} (${s.key})` }))]}
                onChange={(v) => { setSpaceId(v); setConfirming(false); }} />
            </label>
          )}
          {choosing && !confirming && <button type="button" className="ws-button" disabled={busy || !spaceId} onClick={() => setConfirming(true)}>Turn on</button>}
          {choosing && confirming && (
            <div className="ws-confirm">
              <p>Everyone who can open the page will see issue keys, amounts and vendor names, even without access to those issues.</p>
              <button type="button" className="ws-button" disabled={busy} onClick={() => send('enableDigestDelivery', { spaceId, confirm: true })}>Create the page</button>
              <button type="button" className="ws-link" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
            </div>
          )}
          {state?.enabled && state.canManage && (
            <div className="ws-jira-actions">
              <button type="button" className="ws-button" disabled={busy} onClick={() => send('sendDigestNow')}>Update now</button>
              <button type="button" className="ws-link" disabled={busy} onClick={() => send('disableDigestDelivery')}>Turn off (the page stays)</button>
            </div>
          )}
        </>
      )}
      {problem && <p className="ws-diag" role="alert">{problem}</p>}
    </section>
  );
}
