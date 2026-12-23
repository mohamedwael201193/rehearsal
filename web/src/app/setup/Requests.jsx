import { Button, Card, Chip, Segmented } from '../../ds/index.js';
import { INSTALL_URL } from '../../links.js';
import JiraTools from '../../workspace/JiraTools.jsx';
import { AmountNotice, JiraEmpty, jiraEmpty } from '../../workspace/JiraNotice.jsx';
import { missingAmountCount } from '../../workspace/jiraNoticeModel.js';
import { plural } from '../../workspace/model.js';

/* The hosted page has no Jira connection, so it offers the sample sets and the way to install. */
function WebRequests({ r }) {
  return (
    <Card aria-labelledby="su-source-title">
      <header className="su-head">
        <h2 id="su-source-title">Where requests come from</h2>
        <Chip tone="outline">Sample · {plural(r.requests.length, 'request')}</Chip>
      </header>
      <p>This web page has no Jira connection, so it replays invented sample requests. In Jira, Rehearsal reads your own purchase requests.</p>
      <div className="su-field">
        <span>Sample set</span>
        <Segmented ariaLabel="Sample set" value={r.packId} onChange={r.selectPack} options={r.packs.map((p) => ({ value: p.id, label: p.shortName ?? p.name }))} />
      </div>
      <p className="su-muted">{r.sourceLabel}</p>
      <div className="su-actions"><Button variant="primary" href={INSTALL_URL} target="_blank" rel="noreferrer">Install in Jira</Button></div>
    </Card>
  );
}

export default function Requests({ r, seedTick, onSeed }) {
  if (r.mode !== 'forge') return <WebRequests r={r} />;
  const empty = jiraEmpty(r) && !r.error && r.status !== 'loading';
  const missing = missingAmountCount(r);
  return (
    <>
      {empty && <JiraEmpty r={r} onSeed={onSeed} />}
      <AmountNotice r={r} onSeed={onSeed} />
      <Card aria-labelledby="su-source-title">
        <header className="su-head">
          <h2 id="su-source-title">Where requests come from</h2>
          {missing > 0 && <Chip tone="outline" data-testid="missing-amount">{missing} missing an amount or decision</Chip>}
        </header>
        <JiraTools r={r} seedTick={seedTick} empty={empty} />
      </Card>
    </>
  );
}
