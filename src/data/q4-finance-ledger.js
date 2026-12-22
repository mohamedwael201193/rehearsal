/* Invented sample data. The people, purchases and decisions here do not exist. */

export const LEDGER_LABEL = 'Sample data: 48 invented requests';

const person = (accountId, displayName, team) => ({ accountId, displayName, team });
const PEOPLE = {
  amara: person('demo-mk-amara', 'Amara Okafor', 'Marketing'),
  leo: person('demo-mk-leo', 'Leo Brandt', 'Marketing'),
  priya: person('demo-mk-priya', 'Priya Nair', 'Marketing'),
  tomas: person('demo-en-tomas', 'Tomas Vidal', 'Engineering'),
  hana: person('demo-en-hana', 'Hana Sato', 'Engineering'),
  ravi: person('demo-en-ravi', 'Ravi Menon', 'Engineering'),
  nia: person('demo-su-nia', 'Nia Clarke', 'Support'),
  jonas: person('demo-su-jonas', 'Jonas Weber', 'Support'),
  mei: person('demo-su-mei', 'Mei Lin', 'Support'),
  sofia: person('demo-hr-sofia', 'Sofia Marino', 'HR'),
  omar: person('demo-hr-omar', 'Omar Haddad', 'HR'),
  lena: person('demo-hr-lena', 'Lena Fischer', 'HR'),
  diego: person('demo-sa-diego', 'Diego Ruiz', 'Sales'),
  kate: person('demo-sa-kate', 'Kate Osei', 'Sales'),
  arjun: person('demo-sa-arjun', 'Arjun Patel', 'Sales'),
  ben: person('demo-op-ben', 'Ben Kowalski', 'Operations'),
  ines: person('demo-op-ines', 'Ines Duarte', 'Operations'),
  yara: person('demo-op-yara', 'Yara Nassar', 'Operations'),
  noor: person('demo-new-noor', 'Noor Rahimi', null),
  felix: person('demo-new-felix', 'Felix Amundsen', null),
};

const APPROVERS = {
  AUTO_APPROVED: { accountId: 'demo-appr-morgan', displayName: 'Morgan Reyes' },
  NEEDS_FINANCE: { accountId: 'demo-appr-dana', displayName: 'Dana Whitfield' },
  NEEDS_VP: { accountId: 'demo-appr-sam', displayName: 'Sam Achterberg' },
  REFUSED: { accountId: 'demo-appr-dana', displayName: 'Dana Whitfield' },
};

const A = 'AUTO_APPROVED';
const F = 'NEEDS_FINANCE';
const V = 'NEEDS_VP';
const R = 'REFUSED';

/* number, requester, amount, vendor status, category, past decision, hours, created (month-day), summary, flags */
const ROWS = [
  [101, 'amara', 1450, 'approved', 'events', F, 20, '10-01', 'Booth fee for a regional meetup'],
  [102, 'tomas', 480, 'approved', 'software', A, 0.2, '10-02', 'Code review tool seats', 'recurring'],
  [103, 'nia', 640, 'new', 'office', F, 9, '10-05', 'Headsets stand and desk mats'],
  [104, 'sofia', 2200, 'approved', 'training', F, 30, '10-06', 'Manager coaching course'],
  [105, 'diego', 4100, 'approved', 'travel', F, 26, '10-07', 'Flights to a client summit'],
  [106, 'ben', 750, 'approved', 'hardware', A, 0.3, '10-08', 'Label printer'],
  [107, 'leo', 2000, 'approved', 'events', F, 18, '10-09', 'Webinar platform package'],
  [108, 'hana', 12500, 'approved', 'contractors', V, 52, '10-12', 'Security review contractor'],
  [109, 'jonas', 1000, 'approved', 'software', F, 7, '10-13', 'Screen sharing licences', 'recurring'],
  [110, 'omar', 120, 'approved', 'office', A, 0.1, '10-14', 'Whiteboard supplies'],
  [111, 'kate', 300, 'approved', 'gift_cards', A, 1, '10-15', 'Gift cards for event guests'],
  [112, 'ines', 900, 'unverified', 'hardware', F, 40, '10-16', 'Spare badge readers'],
  [113, 'priya', 760, 'new', 'software', F, 12, '10-19', 'Social scheduling tool', 'recurring'],
  [114, 'ravi', 751, 'approved', 'software', A, 2, '10-20', 'Load testing credits'],
  [115, 'mei', 1000.5, 'approved', 'training', F, 15, '10-21', 'Support certification exam'],
  [116, 'lena', 3400, 'approved', 'travel', V, 44, '10-22', 'Recruiting trip to two campuses'],
  [117, 'arjun', 3000, 'approved', 'travel', F, 22, '10-23', 'Customer site visit'],
  [118, 'yara', 500, 'unverified', 'office', F, 16, '10-26', 'Second-hand shelving'],
  [119, 'amara', 18500, 'approved', 'events', V, 70, '10-27', 'Spring conference sponsorship'],
  [120, 'tomas', 10000, 'approved', 'hardware', F, 48, '10-28', 'Build server replacement'],
  [121, 'nia', 250, 'approved', 'gift_cards', F, 6, '10-29', 'Thank-you cards for beta users'],
  [122, 'sofia', 680, 'approved', 'events', F, 5, '11-02', 'New starter lunch'],
  [123, 'diego', 1950, 'approved', 'events', A, 3, '11-03', 'Client dinner'],
  [124, 'ben', 5400, 'new', 'contractors', F, 34, '11-04', 'Office move crew'],
  [125, 'leo', 1999.99, 'approved', 'software', F, 11, '11-05', 'Analytics add-on', 'recurring'],
  [126, 'hana', 520, 'unverified', 'software', A, 1, '11-06', 'Small vendor debugging plugin'],
  [127, 'jonas', 3600, 'approved', 'travel', F, 28, '11-09', 'Onsite support rotation travel', 'emergency'],
  [128, 'omar', 8200, 'new', 'training', V, 60, '11-10', 'Company-wide safety training'],
  [129, 'kate', 720, 'approved', 'travel', F, 4, '11-11', 'Train tickets for a pitch'],
  [130, 'ines', 15750, 'approved', 'hardware', V, 66, '11-12', 'Warehouse scanners'],
  [131, 'priya', 430, 'new', 'office', A, 0.5, '11-13', 'Photo backdrop'],
  [132, 'ravi', 2600, 'approved', 'software', F, 24, '11-16', 'Monitoring tool upgrade', 'recurring'],
  [133, 'mei', 890, 'unverified', 'software', F, 36, '11-17', 'Ticket export utility'],
  [134, 'lena', 350, 'approved', 'office', A, 0.2, '11-18', 'Interview room chairs'],
  [135, 'arjun', 11200, 'new', 'events', V, 55, '11-19', 'Sales kickoff venue'],
  [136, 'yara', 690, 'approved', 'office', F, 8, '11-20', 'First aid restock'],
  [137, 'amara', 1200, 'new', 'events', F, 19, '11-23', 'Pop-up stand rental'],
  [138, 'tomas', 145, 'approved', 'training', A, 0.1, '11-24', 'Technical book order'],
  [139, 'mei', 400, 'new', 'hardware', A, 1.5, '11-25', 'Replacement webcam'],
  [140, 'sofia', 4750, 'approved', 'contractors', F, 31, '11-30', 'Payroll migration help'],
  [141, 'diego', 600, 'new', 'travel', R, 14, '12-01', 'Taxi account with a new firm'],
  [142, 'ben', 2950, 'approved', 'office', F, 21, '12-02', 'Standing desks'],
  [143, 'noor', 1800, 'approved', 'events', F, 17, '12-03', 'Community day catering'],
  [144, 'felix', 900, 'approved', 'software', F, 10, '12-04', 'Diagram tool licences', 'recurring'],
  [145, 'hana', 600, null, 'software', F, 13, '12-07', 'Test data generator'],
  [146, 'jonas', 950, 'new', 'software', F, 9, '12-08', 'Knowledge base theme'],
  [147, 'lena', 10000.01, 'approved', 'contractors', F, 46, '12-09', 'Benefits consultant'],
  [148, 'yara', 3200, 'approved', 'travel', V, 38, '12-10', 'Vendor audit travel'],
];

function toRequest([number, who, amount, vendorStatus, category, previousOutcome, hours, day, summary, flag]) {
  const { accountId, displayName, team } = PEOPLE[who];
  const createdAt = `2026-${day}T09:00:00.000Z`;
  return {
    id: `FIN-${number}`,
    key: `FIN-${number}`,
    summary,
    amount,
    currency: 'USD',
    requester: { accountId, displayName },
    approver: { ...APPROVERS[previousOutcome] },
    teams: team ? [team] : null,
    teamProvenance: team ? 'DEMO_LEDGER' : 'UNKNOWN',
    vendorStatus,
    category,
    recurring: flag === 'recurring',
    emergency: flag === 'emergency',
    createdAt,
    decidedAt: new Date(Date.parse(createdAt) + hours * 3600000).toISOString(),
    decisionHours: hours,
    previousOutcome,
    source: 'DEMO_LEDGER',
  };
}

export const Q4_FINANCE_LEDGER = ROWS.map(toRequest);

const lines = (...sentences) => sentences.join('\n');

export const SAMPLE_POLICIES = [
  {
    id: 'q1-2027',
    title: 'Q1 2027 spending policy (draft)',
    announcementTeam: 'Operations',
    text: lines(
      'Gift cards are always refused.',
      'Purchases over $500 from unverified vendors are refused.',
      'Marketing requests under $2,000 from approved vendors are auto-approved.',
      'Support requests up to $1,000 are auto-approved.',
      'Travel over $3,000 needs VP approval.',
      'Requests up to $750 from approved vendors are auto-approved.',
      'Requests over $10,000 need VP approval.',
      'Everything else goes to Finance.',
    ),
  },
  {
    id: 'travel-saas',
    title: 'Tighter travel and SaaS caps (draft)',
    announcementTeam: 'Engineering',
    text: lines(
      'Gift cards are always refused.',
      'Purchases over $250 from unverified vendors are refused.',
      'Travel over $1,500 needs VP approval.',
      'Software over $5,000 needs VP approval.',
      'Engineering software under $1,000 from approved vendors is auto-approved.',
      'Requests up to $300 from approved vendors are auto-approved.',
      'Requests over $10,000 need VP approval.',
      'Everything else goes to Finance.',
    ),
  },
  {
    id: 'fast-track',
    title: 'Fast track for Support Operations (draft)',
    announcementTeam: 'Support',
    text: lines(
      'Gift cards are always refused.',
      'Purchases over $1,000 from unverified vendors are refused.',
      'Support requests up to $2,500 are auto-approved.',
      'Operations requests up to $1,500 from approved vendors are auto-approved.',
      'Requests over $1,000 from new vendors need VP approval, except Support requests up to $2,500.',
      'Requests up to $200 are auto-approved.',
      'Requests over $10,000 need VP approval.',
      'Everything else goes to Finance.',
    ),
  },
  {
    id: 'goal-backed',
    title: 'Goal-backed spending (draft)',
    announcementTeam: 'Operations',
    text: lines(
      'Gift cards are always refused.',
      'Purchases over $500 from unverified vendors are refused.',
      'Purchases over $1,000 not linked to a goal need VP approval.',
      'Marketing requests under $2,000 linked to a goal from approved vendors are auto-approved.',
      'Requests up to $750 from approved vendors are auto-approved.',
      'Requests over $10,000 need VP approval.',
      'Everything else goes to Finance.',
    ),
  },
];
