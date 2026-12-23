import { useEffect, useState } from 'react';
import { PageHead, Segmented } from '../../ds/index.js';
import Requests from '../setup/Requests.jsx';
import Gate from '../setup/Gate.jsx';
import Digest from '../setup/Digest.jsx';
import Access from '../setup/Access.jsx';
import Health from '../setup/Health.jsx';
import '../setup/setup.css';

const VIEWS = [
  { value: 'requests', label: 'Requests', View: Requests },
  { value: 'gate', label: 'Gate', View: Gate },
  { value: 'digest', label: 'Digest', View: Digest },
  { value: 'access', label: 'Teams & access', View: Access },
  { value: 'health', label: 'Health', View: Health },
];

export default function Setup({ r }) {
  const [view, setView] = useState('requests');
  // Counts the requests to open the sample-issue panel, so it survives a change of view.
  const [seedTick, setSeedTick] = useState(0);
  useEffect(() => {
    const open = () => { setView('requests'); setSeedTick((n) => n + 1); };
    window.addEventListener('rehearsal:seed-open', open);
    return () => window.removeEventListener('rehearsal:seed-open', open);
  }, []);
  const { View } = VIEWS.find((v) => v.value === view);
  return (
    <div className="su">
      <PageHead title="Jira & Setup" lead="Choose the requests, guard a workflow step and check the connections." />
      <Segmented ariaLabel="Setup views" value={view} onChange={(v) => { setView(v); setSeedTick(0); }} options={VIEWS.map(({ value, label }) => ({ value, label }))} />
      <View r={r} seedTick={seedTick} onSeed={() => setSeedTick((n) => n + 1)} />
    </div>
  );
}
