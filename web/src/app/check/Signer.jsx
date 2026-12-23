import { useState } from 'react';
import { Icon, Select } from '../../ds/index.js';

export default function Signer({ r, request, outcome }) {
  const [signer, setSigner] = useState('');
  const people = [...new Map([...r.requests.flatMap((q) => [q.requester, q.approver]), request.requester].filter((p) => p?.accountId).map((p) => [p.accountId, p])).values()];
  // The same one-line comparison as isOwnRequest in src/forge/approval-receipt.js.
  const own = Boolean(signer) && [request.requester?.accountId, request.creator].includes(signer);
  const v = outcome.verdict;
  const note = !signer ? 'Pick a person to try the signing check.'
    : own ? 'Blocked: people cannot sign their own request'
      : v === 'AUTO_APPROVED' ? 'No signature is needed for this answer.'
        : v === 'REFUSED' ? 'A signature does not lift a refusal.'
          : 'Not their own request. Jira also checks that they belong to the approving team.';
  return (
    <section className="rc-signer" aria-labelledby="rc-signer-title">
      <h2 id="rc-signer-title">Who signs?</h2>
      <Select ariaLabel="Who signs" value={signer} placeholder="Choose a person" testId="rc-signer"
        options={[{ value: '', label: 'Choose a person' }, ...people.map((p) => ({ value: p.accountId, label: p.accountId === request.requester?.accountId ? `${p.displayName} (asked)` : p.displayName }))]}
        onChange={setSigner} />
      <p aria-live="polite" data-blocked={own || undefined}>{own && <Icon name="cross" size={18} />}<span><b>{note}</b>{own && <small>Checked when someone signs in Jira.</small>}</span></p>
    </section>
  );
}
