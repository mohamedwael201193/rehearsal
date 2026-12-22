// Invented purchase requests for trying the app. Under the default sample policy, team membership decides the first four.
export const SAMPLE_LABEL = 'rehearsal-sample';
export const SAMPLE_PREFIX = '[rehearsal-sample]';
export const SAMPLE_NOTICE = 'This is invented sample data created by Rehearsal. No such purchase exists.';

export const SAMPLE_ISSUES = [
  ['Booth fee for a regional meetup', '$1,450', 'approved', 'events', 'Finance approved'],
  ['Design tool licences', '$900', 'approved', 'software', 'Finance approved'],
  ['Headset stands and desk mats', '$640', 'new', 'office', 'Finance approved'],
  ['Community day catering', '$1,800', 'approved', 'events', 'Finance approved'],
  ['Gift cards for event guests', '$300', 'approved', 'gift cards', 'Auto approved'],
  ['Security review contractor', '$12,500', 'approved', 'contractors', 'VP approved']
].map(([title, amount, vendor, category, decision]) => ({ title, amount, vendor, category, decision }));
