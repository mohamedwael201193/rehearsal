import { useState } from 'react';
import AppShell from '../app/AppShell.jsx';

export default function ForgeShell({ r, onPrint, onPublished }) {
  const [tab, setTab] = useState('home');
  return <AppShell r={r} host="forge" tab={tab} onTab={setTab} onPrint={onPrint} onPublished={onPublished} />;
}
