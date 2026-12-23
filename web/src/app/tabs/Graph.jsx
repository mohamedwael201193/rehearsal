import { useState } from 'react';
import { PageHead, Segmented } from '../../ds/index.js';
import Links from '../graph/Links.jsx';
import Audience from '../graph/Audience.jsx';
import Sent from '../graph/Sent.jsx';
import '../graph/graph.css';

const VIEWS = { links: Links, audience: Audience, sent: Sent };

export default function Graph({ r }) {
  const [view, setView] = useState('links');
  const View = VIEWS[view];
  return (
    <div className="tg">
      <PageHead
        title="Teamwork Graph"
        lead="The facts a rule needs: who is in which team, which goal a request serves, who reads the space."
        actions={<Segmented ariaLabel="Teamwork Graph view" value={view} onChange={setView} options={[{ value: 'links', label: 'Links' }, { value: 'audience', label: 'Audience' }, { value: 'sent', label: 'Sent to Atlassian' }]} />}
      />
      <View r={r} />
    </div>
  );
}
