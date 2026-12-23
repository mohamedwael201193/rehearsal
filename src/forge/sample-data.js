// Invented purchase requests for trying the app. Under the default sample policy, team membership decides the first four.
export const SAMPLE_LABEL = 'rehearsal-sample';
export const SAMPLE_PREFIX = '[rehearsal-sample]';
export const SAMPLE_NOTICE = 'This is invented sample data created by Rehearsal. No such purchase exists.';

export const isInvented = (request) => request?.sampleIssue === true || String(request?.summary ?? '').startsWith(SAMPLE_PREFIX);
/* True when not one real request stands behind a rehearsal. */
export const onlyInvented = (mode, requests) => mode === 'ledger' || requests.every(isInvented);

export const SAMPLE_ISSUES = [
  ['Booth fee for a regional meetup', '$1,450', 'approved', 'events', 'Finance approved'],
  ['Design tool licences', '$900', 'approved', 'software', 'Finance approved'],
  ['Headset stands and desk mats', '$640', 'new', 'office', 'Finance approved'],
  ['Community day catering', '$1,800', 'approved', 'events', 'Finance approved'],
  ['Gift cards for event guests', '$300', 'approved', 'gift cards', 'Auto approved'],
  ['Security review contractor', '$12,500', 'approved', 'contractors', 'VP approved'],
  ['Standing desks for the support floor', '$3,600', 'approved', 'office', 'Finance approved'],
  ['Conference passes for the sales team', '$2,400', 'approved', 'events', 'Finance approved'],
  ['Backup drive enclosures', '$520', 'new', 'hardware', 'Finance approved'],
  ['Training course seats for the help centre', '$1,950', 'approved', 'training', 'Finance approved'],
  ['Monitors for new engineers', '$6,800', 'approved', 'hardware', 'Finance approved'],
  ['Team offsite venue deposit', '$4,100', 'new', 'events', 'Finance approved']
].map(([title, amount, vendor, category, decision]) => ({ title, amount, vendor, category, decision }));
