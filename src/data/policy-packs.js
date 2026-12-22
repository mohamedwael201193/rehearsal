/* Multi-department Business Policy Packs.
   Every pack contains 48 invented Q4 requests, curated Teamwork Graph goals/space teams,
   and 3-4 plain-English drafts compiled by the exact same deterministic engine. */
import { Q4_FINANCE_LEDGER, SAMPLE_POLICIES, LEDGER_LABEL } from './q4-finance-ledger.js';
import { SAMPLE_GOALS, SAMPLE_GOAL_LINKS, SAMPLE_SPACE_TEAMS } from './sample-graph.js';

const lines = (...sentences) => sentences.join('\n');
const person = (accountId, displayName, team) => ({ accountId, displayName, team });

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

function buildRequests(prefix, people, rows) {
  return rows.map(([number, who, amount, vendorStatus, category, previousOutcome, hours, day, summary, flag]) => {
    const { accountId, displayName, team } = people[who];
    const createdAt = `2026-${day}T09:00:00.000Z`;
    return {
      id: `${prefix}-${number}`,
      key: `${prefix}-${number}`,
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
  });
}

function buildGoalLinks(requests, goals) {
  return Object.fromEntries(
    requests.map((req, index) => {
      const linked = index % 5 !== 1 && index % 5 !== 3;
      return [
        req.id,
        linked
          ? { goalLinked: true, goals: [goals[index % goals.length]] }
          : { goalLinked: false, goals: [] },
      ];
    }),
  );
}

// ---------- Pack 2: Sales Discounts (RevOps) ----------
const REVOPS_PEOPLE = {
  diego: person('rev-sa-diego', 'Diego Ruiz', 'Sales'),
  kate: person('rev-sa-kate', 'Kate Osei', 'Sales'),
  arjun: person('rev-sa-arjun', 'Arjun Patel', 'Sales'),
  claire: person('rev-cs-claire', 'Claire Moreau', 'Customer Success'),
  devon: person('rev-cs-devon', 'Devon Brooks', 'Customer Success'),
  mina: person('rev-mk-mina', 'Mina Park', 'Marketing'),
  theo: person('rev-op-theo', 'Theo Lindholm', 'Operations'),
  samir: person('rev-pr-samir', 'Samir Khoury', 'Product'),
  elena: person('rev-new-elena', 'Elena Novak', null),
  tariq: person('rev-new-tariq', 'Tariq Mansour', null),
};

const REVOPS_ROWS = [
  [201, 'diego', 1800, 'approved', 'discounts', F, 14, '10-01', '12% annual renewal concession — Northstar'],
  [202, 'claire', 650, 'approved', 'discounts', A, 0.5, '10-02', '8% multi-year seat credit — Harbor Health', 'recurring'],
  [203, 'kate', 4200, 'new', 'discounts', F, 22, '10-04', '18% Q4 enterprise pilot discount — Vektor'],
  [204, 'arjun', 900, 'unverified', 'discounts', F, 31, '10-05', '15% reseller rebate — unverified partner'],
  [205, 'devon', 1400, 'approved', 'discounts', A, 1.5, '10-06', '10% expansion bundle credit — Crestline'],
  [206, 'diego', 6800, 'approved', 'discounts', F, 28, '10-08', '20% multi-region tier discount — Solis'],
  [207, 'mina', 2100, 'approved', 'events', F, 19, '10-09', 'Co-marketing summit credit — Kestrel'],
  [208, 'kate', 11500, 'approved', 'discounts', V, 48, '10-10', '25% global enterprise buyout concession'],
  [209, 'claire', 480, 'approved', 'software', A, 0.4, '10-12', 'Sandbox add-on waiver — 6 months', 'recurring'],
  [210, 'theo', 1250, 'new', 'discounts', F, 16, '10-13', '14% new-logo onboarding credit — Redrock'],
  [211, 'arjun', 350, 'approved', 'gift_cards', A, 1.0, '10-14', 'Executive prospect gift cards'],
  [212, 'diego', 2900, 'unverified', 'discounts', F, 35, '10-15', '22% channel partner rebate — unverified'],
  [213, 'devon', 1750, 'approved', 'discounts', F, 12, '10-16', '11% renewal price lock — Bluefin'],
  [214, 'samir', 850, 'approved', 'discounts', A, 1.2, '10-18', 'Beta design-partner credit — Latticework'],
  [215, 'kate', 5400, 'new', 'discounts', F, 27, '10-19', '19% competitive rip-and-replace discount'],
  [216, 'claire', 2400, 'approved', 'discounts', F, 18, '10-20', '15% churn-save renewal concession'],
  [217, 'arjun', 3100, 'approved', 'discounts', F, 21, '10-22', '16% Q4 pull-forward incentive — Orion'],
  [218, 'theo', 720, 'unverified', 'discounts', F, 29, '10-23', '12% referral rebate — unverified broker'],
  [219, 'diego', 14200, 'approved', 'discounts', V, 54, '10-24', '28% Fortune 500 ramp concession'],
  [220, 'devon', 980, 'approved', 'discounts', A, 0.8, '10-26', '9% early-renewal credit — Meridian'],
  [221, 'mina', 280, 'approved', 'gift_cards', F, 5.0, '10-27', 'Webinar attendee gift cards'],
  [222, 'elena', 1600, 'approved', 'discounts', F, 15, '10-28', '13% mid-market upgrade credit — Pine'],
  [223, 'kate', 3600, 'approved', 'discounts', F, 23, '10-29', '17% annual prepay discount — Beacon'],
  [224, 'claire', 1950, 'new', 'discounts', F, 17, '10-30', '14% expansion onboarding waiver'],
  [225, 'arjun', 600, 'approved', 'discounts', A, 0.6, '11-02', '7% seat true-up adjustment — Cobalt'],
  [226, 'diego', 4900, 'approved', 'discounts', F, 25, '11-03', '19% three-year enterprise lock'],
  [227, 'samir', 1100, 'approved', 'software', F, 11, '11-04', 'API volume overage waiver', 'recurring'],
  [228, 'devon', 2350, 'approved', 'discounts', F, 14, '11-05', '15% renewal bundle credit — Veridian'],
  [229, 'theo', 1450, 'approved', 'contractors', F, 19, '11-06', 'Deal-desk legal redline fee credit'],
  [230, 'tariq', 2200, 'approved', 'discounts', F, 20, '11-09', '16% EMEA pilot concession — Nordik'],
  [231, 'kate', 890, 'new', 'discounts', A, 2.0, '11-10', '10% startup tier credit — Foundry'],
  [232, 'claire', 5200, 'approved', 'discounts', V, 41, '11-11', '21% strategic renewal protection'],
  [233, 'arjun', 1550, 'approved', 'discounts', F, 13, '11-12', '12% quarterly commit discount'],
  [234, 'diego', 780, 'approved', 'discounts', A, 0.9, '11-13', '8% add-on module credit — Spire'],
  [235, 'mina', 3300, 'new', 'events', F, 26, '11-16', 'Joint roadshow sponsorship credit'],
  [236, 'devon', 1200, 'unverified', 'discounts', R, 33, '11-17', '18% unverified reseller margin split'],
  [237, 'kate', 8900, 'approved', 'discounts', V, 47, '11-18', '24% multi-entity global discount'],
  [238, 'claire', 610, 'approved', 'discounts', A, 0.5, '11-19', '6% loyalty renewal adjustment'],
  [239, 'arjun', 2650, 'new', 'discounts', F, 21, '11-20', '16% first-year ramp discount'],
  [240, 'diego', 4400, 'approved', 'discounts', F, 24, '11-23', '18% Q4 close-early concession'],
  [241, 'theo', 550, 'new', 'discounts', R, 14, '11-24', 'Unapproved promotional coupon credit'],
  [242, 'samir', 1900, 'approved', 'discounts', F, 16, '11-25', '13% platform migration credit'],
  [243, 'elena', 2750, 'approved', 'discounts', F, 19, '11-30', '17% strategic account renewal credit'],
  [244, 'tariq', 920, 'approved', 'discounts', F, 11, '12-01', '11% seat expansion discount'],
  [245, 'kate', 1350, null, 'discounts', F, 15, '12-02', '12% custom SLA credit — missing vendor status'],
  [246, 'claire', 1050, 'new', 'discounts', F, 12, '12-03', '11% new division pilot credit'],
  [247, 'diego', 10400, 'approved', 'discounts', F, 49, '12-04', '26% enterprise suite consolidation discount'],
  [248, 'devon', 3700, 'approved', 'discounts', V, 36, '12-07', '20% executive renewal save — Apex'],
];

const REVOPS_REQUESTS = buildRequests('REV', REVOPS_PEOPLE, REVOPS_ROWS);
const REVOPS_GOALS = [
  { id: 'ari:cloud:townsquare:demo:goal/g-rev-arr', key: 'GOAL-41', name: 'Hit Q4 Enterprise ARR Target', state: 'ON_TRACK' },
  { id: 'ari:cloud:townsquare:demo:goal/g-rev-renew', key: 'GOAL-44', name: 'Expand Mid-Market Renewal Rate', state: 'ON_TRACK' },
  { id: 'ari:cloud:townsquare:demo:goal/g-rev-leak', key: 'GOAL-47', name: 'Reduce Discount Leakage 20%', state: 'AT_RISK' },
  { id: 'ari:cloud:townsquare:demo:goal/g-rev-partner', key: 'GOAL-52', name: 'Launch Partner Channel', state: 'OFF_TRACK' },
];
const REVOPS_POLICIES = [
  {
    id: 'revops-q1',
    title: 'Q1 Deal Desk discount policy (draft)',
    announcementTeam: 'Sales',
    text: lines(
      'Gift cards are always refused.',
      'Discounts over $500 from unverified vendors are refused.',
      'Customer Success discounts under $2,000 from approved vendors are auto-approved.',
      'Sales discounts up to $1,500 from approved vendors are auto-approved.',
      'Discounts over $4,000 need VP approval.',
      'Requests up to $800 from approved vendors are auto-approved.',
      'Everything else goes to Finance.',
    ),
  },
  {
    id: 'revops-goal',
    title: 'Goal-backed deal discounts (draft)',
    announcementTeam: 'Sales',
    text: lines(
      'Gift cards are always refused.',
      'Discounts over $500 from unverified vendors are refused.',
      'Discounts over $1,500 not linked to a goal need VP approval.',
      'Sales discounts under $3,000 linked to a goal from approved vendors are auto-approved.',
      'Customer Success discounts up to $2,000 linked to a goal are auto-approved.',
      'Requests over $8,000 need VP approval.',
      'Everything else goes to Finance.',
    ),
  },
  {
    id: 'revops-tight',
    title: 'Tighter partner & renewal caps (draft)',
    announcementTeam: 'Operations',
    text: lines(
      'Gift cards are always refused.',
      'Discounts over $250 from unverified vendors are refused.',
      'Discounts over $2,500 need VP approval.',
      'Customer Success requests up to $1,000 from approved vendors are auto-approved.',
      'Requests up to $500 from approved vendors are auto-approved.',
      'Everything else goes to Finance.',
    ),
  },
];

// ---------- Pack 3: Travel & Offsites (Operations) ----------
const OPS_PEOPLE = {
  ben: person('ops-op-ben', 'Ben Kowalski', 'Operations'),
  ines: person('ops-op-ines', 'Ines Duarte', 'Operations'),
  yara: person('ops-op-yara', 'Yara Nassar', 'Operations'),
  tomas: person('ops-en-tomas', 'Tomas Vidal', 'Engineering'),
  hana: person('ops-en-hana', 'Hana Sato', 'Engineering'),
  amara: person('ops-mk-amara', 'Amara Okafor', 'Marketing'),
  diego: person('ops-sa-diego', 'Diego Ruiz', 'Sales'),
  nia: person('ops-su-nia', 'Nia Clarke', 'Support'),
  noor: person('ops-new-noor', 'Noor Rahimi', null),
  felix: person('ops-new-felix', 'Felix Amundsen', null),
};

const OPS_ROWS = [
  [301, 'diego', 1850, 'approved', 'travel', F, 18, '10-01', 'Flights + hotel for Chicago enterprise summit'],
  [302, 'ben', 620, 'approved', 'travel', A, 0.4, '10-02', 'Regional warehouse inspection rail + hotel'],
  [303, 'amara', 3400, 'approved', 'events', F, 24, '10-04', 'Design conference passes and travel'],
  [304, 'tomas', 4800, 'approved', 'offsites', F, 32, '10-05', 'Platform architecture 2-day offsite venue'],
  [305, 'ines', 950, 'unverified', 'travel', F, 29, '10-06', 'Boutique hotel booking — unverified vendor'],
  [306, 'nia', 780, 'approved', 'training', A, 1.0, '10-08', 'Support leadership workshop travel'],
  [307, 'hana', 2300, 'approved', 'travel', F, 19, '10-09', 'KubeCon flights and 4-night stay'],
  [308, 'yara', 11200, 'approved', 'offsites', V, 51, '10-10', 'Q4 Operations all-hands offsite catering + rooms'],
  [309, 'diego', 1450, 'approved', 'travel', F, 14, '10-12', 'Customer executive briefing flights'],
  [310, 'ben', 420, 'approved', 'travel', A, 0.3, '10-13', 'Airport shuttle and day-trip mileage'],
  [311, 'amara', 290, 'approved', 'gift_cards', A, 1.2, '10-14', 'Travel meal gift cards for guest speakers'],
  [312, 'tomas', 1650, 'new', 'travel', F, 21, '10-15', 'Data center audit flights — new carrier'],
  [313, 'ines', 1350, 'approved', 'travel', F, 15, '10-16', 'Dublin office onboarding visit'],
  [314, 'nia', 640, 'approved', 'travel', A, 0.8, '10-18', 'Customer escalation on-site train + hotel'],
  [315, 'hana', 3900, 'approved', 'offsites', F, 28, '10-19', 'Security incident tabletop offsite'],
  [316, 'yara', 2750, 'approved', 'travel', F, 22, '10-20', 'Vendor facility compliance audit trip'],
  [317, 'diego', 5100, 'approved', 'travel', V, 39, '10-22', 'EMEA enterprise roadshow flights (3 cities)'],
  [318, 'ben', 810, 'unverified', 'offsites', F, 26, '10-23', 'Offsite AV rental — unverified vendor'],
  [319, 'amara', 9400, 'approved', 'events', V, 48, '10-24', 'Annual customer summit keynote travel block'],
  [320, 'tomas', 1150, 'approved', 'travel', A, 1.5, '10-26', 'Austin engineering hub sync'],
  [321, 'nia', 240, 'approved', 'gift_cards', F, 5.5, '10-27', 'Offsite raffle gift cards'],
  [322, 'noor', 1900, 'approved', 'travel', F, 17, '10-28', 'New-hire HQ orientation flights + stay'],
  [323, 'ines', 2950, 'approved', 'offsites', F, 23, '10-29', 'Operations quarterly planning retreat'],
  [324, 'hana', 1750, 'new', 'travel', F, 16, '10-30', 'Partner engineering workshop flights'],
  [325, 'yara', 580, 'approved', 'travel', A, 0.5, '11-02', 'Local courier + facility tour transit'],
  [326, 'diego', 3250, 'approved', 'travel', F, 25, '11-03', 'West coast enterprise QBR tour'],
  [327, 'ben', 1400, 'approved', 'travel', F, 13, '11-04', 'Supplier contract renewal visit'],
  [328, 'amara', 2200, 'approved', 'events', F, 19, '11-05', 'Press tour flights and hotel'],
  [329, 'tomas', 6400, 'approved', 'offsites', V, 44, '11-06', 'Core infra 2027 roadmap offsite'],
  [330, 'felix', 2100, 'approved', 'travel', F, 18, '11-09', 'London partner summit flights'],
  [331, 'nia', 920, 'new', 'travel', A, 1.8, '11-10', 'Regional support meetup travel'],
  [332, 'ines', 4300, 'approved', 'offsites', V, 37, '11-11', 'Cross-functional Q1 kickoff offsite'],
  [333, 'hana', 1250, 'approved', 'travel', F, 12, '11-12', 'Cloud provider executive briefing'],
  [334, 'yara', 710, 'approved', 'travel', A, 0.7, '11-13', 'Regional office lease walkthrough'],
  [335, 'diego', 2800, 'new', 'travel', F, 22, '11-16', 'Trade show floor team flights'],
  [336, 'ben', 1050, 'unverified', 'travel', R, 31, '11-17', 'Unverified charter van booking'],
  [337, 'amara', 7600, 'approved', 'offsites', V, 46, '11-18', 'Marketing brand summit retreat'],
  [338, 'tomas', 540, 'approved', 'travel', A, 0.4, '11-19', 'Local university recruiting shuttle'],
  [339, 'nia', 1600, 'new', 'training', F, 17, '11-20', 'Incident command certification travel'],
  [340, 'ines', 3600, 'approved', 'travel', F, 27, '11-23', 'APAC logistics partner review'],
  [341, 'hana', 610, 'new', 'travel', R, 15, '11-24', 'Unapproved last-minute business upgrade'],
  [342, 'yara', 1950, 'approved', 'travel', F, 16, '11-25', 'Safety certification site visit'],
  [343, 'noor', 2450, 'approved', 'offsites', F, 21, '11-30', 'Customer advisory board retreat'],
  [344, 'felix', 880, 'approved', 'travel', F, 10, '12-01', 'Regional tech meetup flights'],
  [345, 'diego', 1300, null, 'travel', F, 14, '12-02', 'Client dinner + hotel — missing vendor status'],
  [346, 'ben', 1100, 'new', 'travel', F, 12, '12-03', 'Warehouse automation expo trip'],
  [347, 'amara', 10800, 'approved', 'offsites', F, 52, '12-04', 'Company-wide Q1 launch offsite deposit'],
  [348, 'tomas', 3350, 'approved', 'travel', V, 35, '12-07', 'International security conference travel'],
];

const OPS_REQUESTS = buildRequests('OPS', OPS_PEOPLE, OPS_ROWS);
const OPS_GOALS = [
  { id: 'ari:cloud:townsquare:demo:goal/g-ops-summit', key: 'GOAL-61', name: 'Q1 Customer Summit Execution', state: 'ON_TRACK' },
  { id: 'ari:cloud:townsquare:demo:goal/g-ops-rel', key: 'GOAL-65', name: 'Engineering Reliability Offsite', state: 'ON_TRACK' },
  { id: 'ari:cloud:townsquare:demo:goal/g-ops-cap', key: 'GOAL-68', name: 'Keep Travel Spend Under Budget', state: 'AT_RISK' },
  { id: 'ari:cloud:townsquare:demo:goal/g-ops-apac', key: 'GOAL-72', name: 'APAC Field Expansion', state: 'OFF_TRACK' },
];
const OPS_POLICIES = [
  {
    id: 'ops-travel-q1',
    title: 'Q1 travel & offsite policy (draft)',
    announcementTeam: 'Operations',
    text: lines(
      'Gift cards are always refused.',
      'Travel over $500 from unverified vendors is refused.',
      'Operations travel under $2,000 from approved vendors is auto-approved.',
      'Offsites over $3,500 need VP approval.',
      'Travel over $2,500 needs VP approval.',
      'Requests up to $800 from approved vendors are auto-approved.',
      'Everything else goes to Finance.',
    ),
  },
  {
    id: 'ops-goal-travel',
    title: 'Goal-backed travel & offsites (draft)',
    announcementTeam: 'Operations',
    text: lines(
      'Gift cards are always refused.',
      'Requests over $500 from unverified vendors are refused.',
      'Travel over $1,200 not linked to a goal needs VP approval.',
      'Operations requests under $2,500 linked to a goal from approved vendors are auto-approved.',
      'Offsites over $4,000 need VP approval.',
      'Requests up to $750 from approved vendors are auto-approved.',
      'Everything else goes to Finance.',
    ),
  },
  {
    id: 'ops-strict-caps',
    title: 'Tighter trip & conference caps (draft)',
    announcementTeam: 'Finance',
    text: lines(
      'Gift cards are always refused.',
      'Requests over $300 from unverified vendors are refused.',
      'Travel over $1,500 needs VP approval.',
      'Offsites over $2,500 need VP approval.',
      'Requests up to $500 from approved vendors are auto-approved.',
      'Everything else goes to Finance.',
    ),
  },
];

// ---------- Pack 4: HR Leave & Access (People Ops) ----------
const HR_PEOPLE = {
  sofia: person('ppl-hr-sofia', 'Sofia Marino', 'HR'),
  omar: person('ppl-hr-omar', 'Omar Haddad', 'HR'),
  lena: person('ppl-hr-lena', 'Lena Fischer', 'HR'),
  maya: person('ppl-pe-maya', 'Maya Lin', 'People'),
  tomas: person('ppl-en-tomas', 'Tomas Vidal', 'Engineering'),
  ben: person('ppl-op-ben', 'Ben Kowalski', 'Operations'),
  nia: person('ppl-su-nia', 'Nia Clarke', 'Support'),
  ravi: person('ppl-it-ravi', 'Ravi Menon', 'IT'),
  noor: person('ppl-new-noor', 'Noor Rahimi', null),
  felix: person('ppl-new-felix', 'Felix Amundsen', null),
};

const HR_ROWS = [
  [401, 'sofia', 2400, 'approved', 'leave', F, 18, '10-01', '4-week parental leave backfill stipend'],
  [402, 'ravi', 650, 'approved', 'access', A, 0.4, '10-02', 'SSO contractor seat provisioning', 'recurring'],
  [403, 'tomas', 4200, 'new', 'access', F, 24, '10-04', 'Production read-only contractor access audit'],
  [404, 'omar', 920, 'unverified', 'access', F, 30, '10-05', 'Third-party temp agency access — unverified'],
  [405, 'maya', 1500, 'approved', 'leave', A, 1.2, '10-06', 'Sabbatical wellness stipend — 5-year tenure'],
  [406, 'lena', 5800, 'approved', 'leave', F, 28, '10-08', 'Extended medical leave interim coverage'],
  [407, 'ben', 1950, 'approved', 'contractors', F, 19, '10-09', 'Shift coverage contractor during leave'],
  [408, 'tomas', 11800, 'approved', 'contractors', V, 49, '10-10', '6-week staff engineer leave backfill'],
  [409, 'ravi', 480, 'approved', 'access', A, 0.3, '10-12', 'Okta temporary vendor group license', 'recurring'],
  [410, 'nia', 1300, 'new', 'leave', F, 16, '10-13', 'Cross-timezone support leave coverage'],
  [411, 'omar', 300, 'approved', 'gift_cards', A, 1.0, '10-14', 'Return-from-leave welcome gift cards'],
  [412, 'sofia', 2100, 'unverified', 'contractors', F, 34, '10-15', 'Temp recruiter access — unverified agency'],
  [413, 'maya', 1750, 'approved', 'training', F, 14, '10-16', 'Manager leave-transition coaching'],
  [414, 'ravi', 720, 'approved', 'access', A, 0.9, '10-18', 'SOC 2 privileged access review tooling'],
  [415, 'lena', 4600, 'approved', 'leave', F, 26, '10-19', 'Sabbatical handoff consulting budget'],
  [416, 'ben', 2600, 'approved', 'access', F, 21, '10-20', 'Facility badge & VPN contractor onboarding'],
  [417, 'tomas', 3400, 'approved', 'access', F, 23, '10-22', 'Security auditor temporary repo access'],
  [418, 'nia', 760, 'unverified', 'access', F, 28, '10-23', 'Unverified BPO agent queue access'],
  [419, 'sofia', 13500, 'approved', 'leave', V, 53, '10-24', 'Executive parental leave interim VP cover'],
  [420, 'omar', 890, 'approved', 'leave', A, 0.8, '10-26', 'Bereavement travel & coverage support'],
  [421, 'maya', 250, 'approved', 'gift_cards', F, 5.0, '10-27', 'Tenure milestone gift cards'],
  [422, 'noor', 1800, 'approved', 'leave', F, 17, '10-28', 'Extended care leave transition stipend'],
  [423, 'lena', 3100, 'approved', 'leave', F, 22, '10-29', 'Q4 sabbatical coverage pool allocation'],
  [424, 'ravi', 1650, 'new', 'access', F, 16, '10-30', 'Zero-trust contractor vault seats'],
  [425, 'ben', 590, 'approved', 'access', A, 0.5, '11-02', 'Warehouse temp badge renewal'],
  [426, 'tomas', 4900, 'approved', 'access', F, 25, '11-03', 'External pen-test team environment access'],
  [427, 'nia', 1150, 'approved', 'leave', F, 13, '11-04', 'Weekend on-call leave swap stipend'],
  [428, 'sofia', 2300, 'approved', 'leave', F, 18, '11-05', 'Parental return phased-hours support'],
  [429, 'omar', 1450, 'approved', 'training', F, 15, '11-06', 'People partner compliance certification'],
  [430, 'felix', 2250, 'approved', 'access', F, 20, '11-09', 'Analytics contractor warehouse access'],
  [431, 'maya', 840, 'new', 'leave', A, 1.7, '11-10', 'New-parent home office leave stipend'],
  [432, 'lena', 5400, 'approved', 'leave', V, 41, '11-11', '8-week sabbatical backfill contractor'],
  [433, 'ravi', 1400, 'approved', 'access', F, 12, '11-12', 'Audit log retention license expansion'],
  [434, 'ben', 680, 'approved', 'leave', A, 0.7, '11-13', 'Short-term shift coverage bonus'],
  [435, 'tomas', 3200, 'new', 'contractors', F, 24, '11-16', 'New agency contractor onboarding access'],
  [436, 'nia', 1100, 'unverified', 'access', R, 32, '11-17', 'Unverified contractor admin role request'],
  [437, 'sofia', 8600, 'approved', 'leave', V, 46, '11-18', 'Department lead 12-week leave backfill'],
  [438, 'omar', 520, 'approved', 'access', A, 0.4, '11-19', 'HRIS read-only auditor seat'],
  [439, 'maya', 2500, 'new', 'leave', F, 20, '11-20', 'External coach for leave re-entry'],
  [440, 'lena', 3900, 'approved', 'leave', F, 25, '11-23', 'Multi-team holiday leave coverage pool'],
  [441, 'ravi', 600, 'new', 'access', R, 14, '11-24', 'Shared service-account password request'],
  [442, 'ben', 1850, 'approved', 'access', F, 16, '11-25', 'Contractor VPN hardware token batch'],
  [443, 'noor', 2700, 'approved', 'leave', F, 19, '11-30', 'Medical leave handoff contractor hours'],
  [444, 'felix', 940, 'approved', 'access', F, 11, '12-01', 'BI dashboard contractor viewer seats'],
  [445, 'tomas', 1250, null, 'access', F, 14, '12-02', 'Staging access grant — missing vendor status'],
  [446, 'sofia', 1050, 'new', 'leave', F, 12, '12-03', 'Pilot sabbatical stipend policy check'],
  [447, 'lena', 10600, 'approved', 'leave', F, 49, '12-04', 'Q1 engineering manager leave backfill'],
  [448, 'maya', 3600, 'approved', 'leave', V, 35, '12-07', 'Executive sabbatical transition retainer'],
];

const HR_REQUESTS = buildRequests('PPL', HR_PEOPLE, HR_ROWS);
const HR_GOALS = [
  { id: 'ari:cloud:townsquare:demo:goal/g-hr-soc2', key: 'GOAL-81', name: 'SOC 2 Access Hygiene', state: 'ON_TRACK' },
  { id: 'ari:cloud:townsquare:demo:goal/g-hr-leave', key: 'GOAL-84', name: 'Zero-Downtime Leave Coverage', state: 'ON_TRACK' },
  { id: 'ari:cloud:townsquare:demo:goal/g-hr-ret', key: 'GOAL-88', name: 'Manager Retention Program', state: 'AT_RISK' },
  { id: 'ari:cloud:townsquare:demo:goal/g-hr-con', key: 'GOAL-91', name: 'Contractor Consolidation', state: 'OFF_TRACK' },
];
const HR_POLICIES = [
  {
    id: 'hr-q1',
    title: 'Q1 leave & access policy (draft)',
    announcementTeam: 'HR',
    text: lines(
      'Gift cards are always refused.',
      'Access over $500 from unverified vendors is refused.',
      'HR leave under $2,500 from approved vendors is auto-approved.',
      'IT access up to $1,500 from approved vendors is auto-approved.',
      'Leave over $4,000 needs VP approval.',
      'Requests up to $800 from approved vendors are auto-approved.',
      'Everything else goes to Finance.',
    ),
  },
  {
    id: 'hr-goal-backed',
    title: 'Goal-backed coverage & access (draft)',
    announcementTeam: 'HR',
    text: lines(
      'Gift cards are always refused.',
      'Requests over $500 from unverified vendors are refused.',
      'Access over $1,000 not linked to a goal needs VP approval.',
      'HR requests under $3,000 linked to a goal from approved vendors are auto-approved.',
      'Leave over $4,500 needs VP approval.',
      'Requests up to $750 from approved vendors are auto-approved.',
      'Everything else goes to Finance.',
    ),
  },
  {
    id: 'hr-contractor-tight',
    title: 'Strict contractor access & leave caps (draft)',
    announcementTeam: 'Operations',
    text: lines(
      'Gift cards are always refused.',
      'Requests over $300 from unverified vendors are refused.',
      'Access over $1,500 needs VP approval.',
      'Leave over $3,000 needs VP approval.',
      'Requests up to $600 from approved vendors are auto-approved.',
      'Everything else goes to Finance.',
    ),
  },
];

export const DEFAULT_PACK_ID = 'procurement';

export const POLICY_PACKS = [
  {
    id: 'procurement',
    name: 'Procurement & Spending',
    shortName: 'Procurement',
    department: 'Finance',
    label: LEDGER_LABEL,
    requests: Q4_FINANCE_LEDGER,
    policies: SAMPLE_POLICIES,
    goals: SAMPLE_GOALS,
    goalLinks: SAMPLE_GOAL_LINKS,
    spaceTeams: SAMPLE_SPACE_TEAMS,
  },
  {
    id: 'sales-discounts',
    name: 'Sales Discounts',
    shortName: 'Sales Discounts',
    department: 'RevOps',
    label: 'Sample data: 48 Q4 deal discount requests',
    requests: REVOPS_REQUESTS,
    policies: REVOPS_POLICIES,
    goals: REVOPS_GOALS,
    goalLinks: buildGoalLinks(REVOPS_REQUESTS, REVOPS_GOALS),
    spaceTeams: { spaceName: 'RevOps & Deal Desk Policies', teams: ['Sales', 'Finance'] },
  },
  {
    id: 'travel-offsites',
    name: 'Travel & Offsites',
    shortName: 'Travel & Offsites',
    department: 'Operations',
    label: 'Sample data: 48 Q4 travel & offsite requests',
    requests: OPS_REQUESTS,
    policies: OPS_POLICIES,
    goals: OPS_GOALS,
    goalLinks: buildGoalLinks(OPS_REQUESTS, OPS_GOALS),
    spaceTeams: { spaceName: 'Operations & Travel Policies', teams: ['Operations', 'Finance'] },
  },
  {
    id: 'hr-leave-access',
    name: 'HR Leave & Access',
    shortName: 'HR Leave & Access',
    department: 'People Ops',
    label: 'Sample data: 48 Q4 leave & access requests',
    requests: HR_REQUESTS,
    policies: HR_POLICIES,
    goals: HR_GOALS,
    goalLinks: buildGoalLinks(HR_REQUESTS, HR_GOALS),
    spaceTeams: { spaceName: 'People Ops & Access Policies', teams: ['HR', 'Operations'] },
  },
];

export function getPolicyPack(packId) {
  return POLICY_PACKS.find((p) => p.id === packId) ?? POLICY_PACKS[0];
}

export function applyPackGoalLinks(requests, packId, { enabled = true } = {}) {
  const pack = getPolicyPack(packId);
  return requests.map((r, idx) => {
    if (!enabled) return { ...r, goalLinked: null, goals: [], goalProvenance: 'UNKNOWN' };
    const entry = pack.goalLinks[r.id];
    if (entry) {
      return { ...r, goalLinked: entry.goalLinked, goals: entry.goals, goalProvenance: 'DEMO_GRAPH' };
    }
    const linked = idx % 5 !== 1 && idx % 5 !== 3;
    return {
      ...r,
      goalLinked: linked,
      goals: linked ? [pack.goals[idx % pack.goals.length]] : [],
      goalProvenance: 'DEMO_GRAPH',
    };
  });
}
