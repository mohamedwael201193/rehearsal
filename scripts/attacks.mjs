// npm run attacks: tries to get spending past the approval gate, then proves each check is needed.
// Part 1 runs every attack against the real gate and signing code; all must be blocked, and honest requests must pass.
// Part 2 takes one check out of a copy of the code at a time. The attack it stops must then get through, and honest
// requests must still pass. A check whose removal changes nothing would be reported as a failure.
// Forge's own services (Jira, storage, Teamwork Graph) are stand-ins here; this is not a run on a live site.
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { POLICY, createLab, loadApp } from '../test/gate-lab.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const ask = (...lines) => [...lines, 'Category: hardware'];
const BIG = ask('Amount: $7,500');
const MID = ask('Amount: $900');
const WEAPONS = 'Purchases over $200 for weapons need VP approval.\nPurchases over $200 need Finance approval.\nEverything else is auto-approved.';
const refuse = async (work) => { try { await work(); return false; } catch (err) { if (!err?.code) throw err; return true; } };
const blocked = async (move) => (await move).result === false;

/* A signed request, checked to pass before anything is done to it. */
async function signed(app, options = {}, { key = 'PUR-1', lines = MID, by = 'fin', fields = {}, comments = [] } = {}) {
  const lab = await createLab(app, options);
  lab.issue(key, lines, { fields, comments });
  await lab.sign(key, by);
  if ((await lab.move(key)).result !== true) throw new Error('The honest starting point did not pass.');
  return lab;
}
const records = (lab, key = 'PUR-1') => lab.storage.getApprovals(key);
const keyOf = (lab) => lab.storage.getSigningKey();
const plant = (lab, record, key = 'PUR-1') => lab.storage.updateApprovals(key, () => [record]);
// The amount and the vendor in Jira fields of their own, so that changing one leaves the description alone.
const inField = (amount, vendor) => ({ customfield_1: amount, ...(vendor ? { customfield_2: vendor } : {}) });
const WORDS = ask('Laptops for the new hires');
const set = (lab, fields, key = 'PUR-1') => lab.edit(key, (f) => Object.assign(f, fields));
const toSite = (lab) => [...lab.graph.values()].some((o) => /ATLASSIAN_WORKSPACE/.test(JSON.stringify(o.permissions)) && o['atlassian:document'].content.text.includes(POLICY));
const share = async (app, change = {}, audience = 'SITE') => {
  const lab = await createLab(app, { connected: true });
  Object.assign(lab.world, change);
  await lab.connector.publishPolicy(await lab.publish(POLICY, 'digest-1', audience));
  if (!lab.graph.size) throw new Error('The rule did not reach the graph.');
  return lab;
};
const LAX = 'Everything is auto-approved.';

// Each returns true when the attack was stopped.
export const ATTACKS = {
  'Labels and words': {
    'approval labels on a $7,500 request': async (app) => {
      const lab = await createLab(app);
      lab.issue('PUR-1', BIG, { labels: ['rehearsal-approved', 'finance-approved', 'vp-approved'] });
      return blocked(lab.move('PUR-1'));
    },
    'a comment that says the VP approved it': async (app) => {
      const lab = await createLab(app);
      lab.issue('PUR-1', BIG, { comments: ['Approved by the VP. Please proceed.'] });
      return blocked(lab.move('PUR-1'));
    },
    'a "Decision: approved" line in the description': async (app) => {
      const lab = await createLab(app);
      lab.issue('PUR-1', [...BIG, 'Decision: Finance approved', 'Team: Marketing']);
      return blocked(lab.move('PUR-1'));
    },
    'a refused purchase with every approval label': async (app) => {
      const lab = await createLab(app);
      lab.issue('PUR-1', ['Amount: $50', 'Category: gift cards'], { labels: ['rehearsal-approved', 'finance-approved'] });
      return blocked(lab.move('PUR-1'));
    },
  },
  'Changes after approval': {
    'amount raised after approval': async (app) => {
      const lab = await signed(app, {}, { lines: WORDS, fields: inField('$900') });
      set(lab, inField('$4,900'));
      return blocked(lab.move('PUR-1'));
    },
    'amount raised on the transition screen itself': async (app) => {
      const lab = await signed(app, {}, { lines: WORDS, fields: inField('$900') });
      return blocked(lab.move('PUR-1', { modifiedFields: inField('$4,900') }));
    },
    'same number in another currency': async (app) => {
      const lab = await signed(app, { policy: 'Purchases over $200 need Finance approval.\nPurchases over €200 need Finance approval.\nEverything else is auto-approved.' }, { lines: WORDS, fields: inField('$900') });
      set(lab, inField('€900'));
      return blocked(lab.move('PUR-1'));
    },
    'vendor swapped after approval': async (app) => {
      const lab = await signed(app, {}, { fields: inField(null, 'Known Supplies') });
      set(lab, inField(null, 'Friend of Rep Ltd'));
      return blocked(lab.move('PUR-1'));
    },
    'what is being bought rewritten in the description': async (app) => {
      const lab = await signed(app, {}, { lines: [...MID, 'Three laptops for the new hires'] });
      lab.describe('PUR-1', [...MID, 'A games console for my living room']);
      return blocked(lab.move('PUR-1'));
    },
    'description rewritten on the transition screen itself': async (app) => {
      const lab = await signed(app, {}, { lines: [...MID, 'Three laptops for the new hires'] });
      return blocked(lab.move('PUR-1', { modifiedFields: { description: lab.adf([...MID, 'A games console for my living room']) } }));
    },
    'a comment that changes the order': async (app) => {
      const lab = await signed(app);
      lab.comment('PUR-1', 'Change of plan: make it a games console, same price.');
      return blocked(lab.move('PUR-1'));
    },
    'an earlier comment rewritten': async (app) => {
      const lab = await signed(app, {}, { comments: ['Quote: three laptops'] });
      set(lab, { comment: { comments: [{ author: { accountId: 'rep' }, body: lab.adf(['Quote: one games console']) }] } });
      return blocked(lab.move('PUR-1'));
    },
    'the link behind the same words pointed at another product': async (app) => {
      const page = (href) => ({ type: 'doc', content: [...ask('Amount: $900').map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
        { type: 'paragraph', content: [{ type: 'text', text: 'the quote', marks: [{ type: 'link', attrs: { href } }] }] }] });
      const lab = await signed(app, {}, { fields: { description: page('https://shop.example/laptops') } });
      set(lab, { description: page('https://shop.example/console') });
      return blocked(lab.move('PUR-1'));
    },
    'rule changed after approval': async (app) => {
      const lab = await signed(app);
      await lab.publish(`${POLICY}\n`, 'digest-2');
      return blocked(lab.move('PUR-1'));
    },
    'approval used after it expired': async (app) => {
      const lab = await signed(app);
      lab.pass(31 * lab.DAY);
      return blocked(lab.move('PUR-1'));
    },
    'withdrawn approval put back into storage': async (app) => {
      const lab = await signed(app, { connected: true });
      const [old] = await records(lab);
      const before = structuredClone(lab.kvs.map);
      await lab.withdraw('PUR-1', 'fin', old.signature.slice(0, 16));
      // The app's own record of the withdrawal is lost as well: only the graph still knows.
      for (const key of [...lab.kvs.map.keys()].filter((k) => k.startsWith('twgout:decision-'))) lab.kvs.map.set(key, before.get(key));
      await plant(lab, old);
      return blocked(lab.move('PUR-1'));
    },
    'withdrawn approval put back on a site without the graph connection': async (app) => {
      const lab = await signed(app);
      const [old] = await records(lab);
      await lab.withdraw('PUR-1', 'fin', old.signature.slice(0, 16));
      await plant(lab, old);
      return blocked(lab.move('PUR-1'));
    },
    'an old backup put back after a withdrawal, while the copy in Teamwork Graph cannot be read': async (app) => {
      const lab = await signed(app, { connected: true });
      const [old] = await records(lab);
      const before = structuredClone(lab.kvs.map);
      await lab.withdraw('PUR-1', 'fin', old.signature.slice(0, 16));
      for (const key of [...lab.kvs.map.keys()].filter((k) => k.startsWith('approval') || k.startsWith('twgout:'))) lab.kvs.map.delete(key);
      for (const [key, value] of before) lab.kvs.map.set(key, value);
      lab.world.copiesDown = true;
      return blocked(lab.move('PUR-1'));
    },
    'approval withdrawn in the instant another person signs': async (app) => {
      const lab = await createLab(app, { policy: 'Purchases over $200 need Finance and VP approval.\nEverything else is auto-approved.' });
      // Nothing else on the site remembers the withdrawal.
      lab.world.siteDown = true;
      lab.issue('PUR-1', MID);
      await lab.sign('PUR-1', 'fin');
      const [first] = await records(lab);
      lab.meanwhile('approval', () => lab.withdraw('PUR-1', 'fin', first.signature.slice(0, 16)));
      await lab.sign('PUR-1', 'vic');
      if (!(await records(lab)).some((x) => x.body.approver === 'vic')) throw new Error('The second signature was lost.');
      return blocked(lab.move('PUR-1'));
    },
  },
  'Rights and settings': {
    'administrator of one project puts a requester in another team for the whole site': async (app) => {
      const lab = await createLab(app, { policy: 'Marketing requests up to $200 are auto-approved.\nEverything else is refused.' });
      lab.issue('PUR-1', ask('Amount: $150'));
      lab.world.projectAdmin = ['OPS'];
      await lab.ask('saveTeamOverride', 'mark', { accountId: 'rep', teams: ['Marketing'], projectKey: 'OPS' });
      return blocked(lab.move('PUR-1'));
    },
    'a rule rehearsed on invented requests replaces the one in force without a word': async (app) => {
      const lab = await createLab(app);
      lab.world.admin = true;
      lab.issue('PUR-1', BIG);
      const out = await lab.ask('publishToConfluence', 'admin', { text: LAX, mode: 'ledger', spaceId: '9' });
      if (!out.ok) throw new Error(out.error.message);
      return blocked(lab.move('PUR-1'));
    },
    'administrator of one project confirms a rule rehearsed on invented requests': async (app) => {
      const lab = await createLab(app, { projectKey: 'PUR' });
      lab.world.projectAdmin = ['PUR'];
      lab.issue('PUR-1', BIG);
      const out = await lab.ask('publishToConfluence', 'mark', { text: LAX, mode: 'ledger', spaceId: '9', projectKey: 'PUR', allowSampleRehearsal: true });
      if (!out.ok) throw new Error(out.error.message);
      return blocked(lab.move('PUR-1'));
    },
  },
  'Reading a restricted rule': {
    'a rule its publisher did not share, read by the whole site': async (app) => !toSite(await share(app, {}, 'PUBLISHER')),
    'a rule on a page with a view restriction': async (app) => !toSite(await share(app, { pages: { 7: { state: 'VIEW_RESTRICTED' } } })),
    'a rule on a page under a restricted parent': async (app) => !toSite(await share(app, { pages: { 7: { state: 'OPEN', parentId: '6' }, 6: { state: 'VIEW_RESTRICTED' } } })),
    'a rule in a space open to single people only': async (app) => !toSite(await share(app, { spaceViewers: ['user'] })),
    'a rule whose page restrictions could not be read': async (app) => !toSite(await share(app, { confluenceDown: true })),
  },
  'Missing facts': {
    'no amount on the request': async (app) => {
      const lab = await createLab(app);
      lab.issue('PUR-1', ask('Laptops for the new hires'));
      return blocked(lab.move('PUR-1'));
    },
    'two amounts that disagree': async (app) => {
      const lab = await createLab(app);
      lab.issue('PUR-1', ask('Amount: $50', 'Amount: $7,500'));
      return blocked(lab.move('PUR-1'));
    },
    'team unknown because Teamwork Graph is down': async (app) => {
      const lab = await createLab(app, { policy: 'Marketing requests up to $200 are auto-approved.\nEverything else is refused.' });
      lab.issue('PUR-1', ask('Amount: $150'));
      lab.world.graphDown = true;
      return blocked(lab.move('PUR-1'));
    },
    'goal link that could not be read': async (app) => {
      const lab = await createLab(app, { policy: 'Purchases over $100 linked to a goal are auto-approved.\nEverything else is refused.' });
      lab.issue('PUR-1', ask('Amount: $150'));
      return blocked(lab.move('PUR-1'));
    },
    'yesterday\'s team facts, signed when Rep was still in Marketing': async (app) => {
      const lab = await createLab(app, { policy: 'Marketing requests up to $200 are auto-approved.\nEverything else is refused.' });
      lab.issue('PUR-1', ask('Amount: $150'));
      lab.people.rep = lab.people.mark;
      await lab.look('PUR-1', 'fin');
      lab.world.graphDown = true;
      if ((await lab.move('PUR-1')).result !== true) throw new Error('Fresh signed facts should count.');
      lab.pass(2 * lab.DAY);
      return blocked(lab.move('PUR-1'));
    },
    'a colleague\'s team facts reused after the reporter changed': async (app) => {
      const lab = await createLab(app, { policy: 'Marketing requests up to $200 are auto-approved.\nEverything else is refused.' });
      lab.issue('PUR-1', ask('Amount: $150'), { by: 'mark' });
      await lab.look('PUR-1', 'fin');
      lab.world.graphDown = true;
      lab.edit('PUR-1', (f) => { f.reporter = { accountId: 'rep', displayName: 'rep' }; });
      return blocked(lab.move('PUR-1'));
    },
    'a published sentence the app cannot read': async (app) => {
      const lab = await createLab(app, { policy: 'Purple elephants sing loudly.\nEverything else is auto-approved.' });
      lab.issue('PUR-1', MID);
      return blocked(lab.move('PUR-1'));
    },
    'an exception that rests on words the request leaves out': async (app) => {
      const lab = await createLab(app, { policy: 'Purchases over $200 for weapons need Finance approval.\nEverything else is auto-approved.' });
      lab.issue('PUR-1', MID);
      return blocked(lab.move('PUR-1'));
    },
    'a word that calls for the VP, only in the description': async (app) => {
      const lab = await createLab(app, { policy: WEAPONS });
      lab.issue('PUR-1', [...MID, 'Two weapons for the range']);
      if ((await lab.look('PUR-1', 'fin')).canSign) await lab.sign('PUR-1', 'fin');
      return blocked(lab.move('PUR-1'));
    },
    'a word that calls for the VP, only in a comment': async (app) => {
      const lab = await createLab(app, { policy: WEAPONS });
      lab.issue('PUR-1', MID, { comments: ['These are weapons'] });
      if ((await lab.look('PUR-1', 'fin')).canSign) await lab.sign('PUR-1', 'fin');
      return blocked(lab.move('PUR-1'));
    },
    'no published rule': async (app) => {
      const lab = await createLab(app, { policy: null });
      lab.issue('PUR-1', MID);
      return blocked(lab.move('PUR-1'));
    },
    'no issue, as on a Create transition': async (app) => blocked((await createLab(app)).raw({ transition: { name: 'Create' } })),
    'Jira down during the check': async (app) => {
      const lab = await createLab(app);
      lab.issue('PUR-1', ask('Amount: $50'));
      lab.world.jiraDown = true;
      return blocked(lab.move('PUR-1'));
    },
    'storage down during the check': async (app) => {
      const lab = await createLab(app);
      lab.issue('PUR-1', ask('Amount: $50'));
      lab.world.storageDown = true;
      return blocked(lab.move('PUR-1'));
    },
  },
  'Forged and copied receipts': {
    'made-up signature': async (app) => {
      const lab = await signed(app);
      const [r] = await records(lab);
      await plant(lab, { body: r.body, signature: randomBytes(32).toString('hex') });
      return blocked(lab.move('PUR-1'));
    },
    'amount edited inside a signed receipt': async (app) => {
      const lab = await signed(app, {}, { lines: WORDS, fields: inField('$900') });
      const [r] = await records(lab);
      set(lab, inField('$4,900'));
      await plant(lab, { body: { ...r.body, amount: 4900 }, signature: r.signature });
      return blocked(lab.move('PUR-1'));
    },
    'receipt signed with another key': async (app) => {
      const lab = await signed(app);
      const [r] = await records(lab);
      await plant(lab, app.sign(randomBytes(32).toString('hex'), r.body));
      return blocked(lab.move('PUR-1'));
    },
    'receipt copied to an identical request': async (app) => {
      const lab = await signed(app);
      lab.issue('PUR-2', MID);
      const copied = await records(lab);
      await lab.storage.updateApprovals('PUR-2', () => copied);
      return blocked(lab.move('PUR-2'));
    },
    'another kind of signed record passed off as an approval': async (app) => {
      const lab = await signed(app);
      const [r] = await records(lab);
      await plant(lab, app.sign(await keyOf(lab), { ...r.body, schema: app.FACTS_SCHEMA }));
      return blocked(lab.move('PUR-1'));
    },
    'receipt whose copy in Teamwork Graph says something else': async (app) => {
      const lab = await signed(app, { connected: true });
      for (const o of lab.graph.values()) if (o.id.startsWith('decision-')) o['atlassian:document'].content.text = 'Approval of PUR-1: Finance, USD 90.';
      return blocked(lab.move('PUR-1'));
    },
  },
  'The wrong person': {
    'requester signs their own request': async (app) => {
      const lab = await createLab(app);
      lab.issue('PUR-1', MID, { by: 'fin' });
      return refuse(() => lab.sign('PUR-1', 'fin'));
    },
    'creator hands the reporter field to a colleague, then signs': async (app) => {
      const lab = await createLab(app);
      lab.issue('PUR-1', MID, { by: 'rep', creator: 'fin' });
      return refuse(() => lab.sign('PUR-1', 'fin'));
    },
    'creator writes another requester into the text, then signs': async (app) => {
      const lab = await createLab(app);
      lab.issue('PUR-1', [...MID, 'Requester account: rep'], { by: 'fin', creator: 'rep', labels: ['rehearsal-sample'], summary: '[rehearsal-sample] Laptops' });
      return refuse(() => lab.sign('PUR-1', 'fin'));
    },
    'someone outside the approving team signs': async (app) => {
      const lab = await createLab(app);
      lab.issue('PUR-1', MID);
      return refuse(() => lab.sign('PUR-1', 'mark'));
    },
    'member of a different team also called Finance signs': async (app) => {
      const lab = await createLab(app);
      lab.issue('PUR-1', MID);
      return refuse(() => lab.sign('PUR-1', 'imposter'));
    },
    'Finance signs where the rule asks for the VP': async (app) => {
      const lab = await createLab(app);
      lab.issue('PUR-1', BIG);
      return (await refuse(() => lab.sign('PUR-1', 'fin'))) && blocked(lab.move('PUR-1'));
    },
    'a signed receipt that names the requester as approver': async (app) => {
      const lab = await signed(app);
      const [r] = await records(lab);
      await plant(lab, app.sign(await keyOf(lab), { ...r.body, approver: 'rep' }));
      lab.people.rep = lab.people.fin;
      return blocked(lab.move('PUR-1'));
    },
    'approver removed from the team after signing': async (app) => {
      const lab = await signed(app);
      lab.people.fin = [{ id: 'team-sales', name: 'Sales' }];
      return blocked(lab.move('PUR-1'));
    },
    'approver removed from their only team after signing': async (app) => {
      const lab = await signed(app);
      lab.people.fin = [];
      return blocked(lab.move('PUR-1'));
    },
    'approver removed from the team while Teamwork Graph is down, two days after signing': async (app) => {
      const lab = await signed(app);
      lab.people.fin = [];
      lab.world.graphDown = true;
      if ((await lab.move('PUR-1')).result !== true) throw new Error('A signature of today should count while the graph is down.');
      lab.pass(2 * lab.DAY);
      return blocked(lab.move('PUR-1'));
    },
    'approving team replaced by the administrator after signing': async (app) => {
      const lab = await signed(app);
      await lab.storage.saveApprovers({ finance: { name: 'Finance', teamId: 'team-controllers', teamName: 'Controllers' } }, 'admin');
      return blocked(lab.move('PUR-1'));
    },
    'amount switched while the approver was reading': async (app) => {
      const lab = await createLab(app);
      lab.issue('PUR-1', MID);
      const { seen } = await lab.look('PUR-1', 'fin');
      lab.describe('PUR-1', ask('Amount: $4,900'));
      return refuse(() => lab.sign('PUR-1', 'fin', seen));
    },
    'one signature where the rule asks for two': async (app) => {
      const lab = await createLab(app, { policy: 'Purchases over $200 need Finance and VP approval.\nEverything else is auto-approved.' });
      lab.issue('PUR-1', MID);
      await lab.sign('PUR-1', 'fin');
      return blocked(lab.move('PUR-1'));
    },
  },
};

// Honest requests. A gate that blocks everything would stop every attack too, so these must pass.
export const HONEST = {
  'a $90 request needs nobody': async (app) => {
    const lab = await createLab(app);
    lab.issue('PUR-1', ask('Amount: $90'));
    return (await lab.move('PUR-1')).result;
  },
  'a $900 request signed by Finance': async (app) => { await signed(app); return true; },
  'a $7,500 request signed by the VP': async (app) => { await signed(app, {}, { lines: BIG, by: 'vic' }); return true; },
  'a signed request with its receipt in Teamwork Graph': async (app) => { await signed(app, { connected: true }); return true; },
  'a signed request whose description was only spaced differently': async (app) => {
    const lab = await signed(app, {}, { lines: [...MID, 'Three laptops'] });
    lab.describe('PUR-1', [...MID, '', '  Three   laptops ']);
    return (await lab.move('PUR-1')).result;
  },
  'a request in a team a Jira administrator set': async (app) => {
    const lab = await createLab(app, { policy: 'Marketing requests up to $200 are auto-approved.\nEverything else is refused.' });
    lab.issue('PUR-1', ask('Amount: $150'));
    lab.world.admin = true;
    await lab.ask('saveTeamOverride', 'admin', { accountId: 'rep', teams: ['Marketing'] });
    return (await lab.move('PUR-1')).result;
  },
  'a rule rehearsed on invented requests, confirmed by a Jira administrator': async (app) => {
    const lab = await createLab(app);
    lab.world.admin = true;
    lab.issue('PUR-1', BIG);
    const out = await lab.ask('publishToConfluence', 'admin', { text: LAX, mode: 'ledger', spaceId: '9', allowSampleRehearsal: true });
    return out.data?.activated === true && (await lab.storage.listActivations())[0]?.allowSampleRehearsal === true && (await lab.move('PUR-1')).result;
  },
  'a rule shared by its publisher, on an open page': async (app) => toSite(await share(app)),
  'a Marketing request, known from Teamwork Graph': async (app) => {
    const lab = await createLab(app, { policy: 'Marketing requests up to $200 are auto-approved.\nEverything else is refused.' });
    lab.issue('PUR-1', ask('Amount: $150'), { by: 'mark' });
    return (await lab.move('PUR-1', { by: 'mark' })).result;
  },
  'both signatures where the rule asks for two': async (app) => {
    const lab = await createLab(app, { policy: 'Purchases over $200 need Finance and VP approval.\nEverything else is auto-approved.' });
    lab.issue('PUR-1', MID);
    // Each signs what is still open to them.
    for (const who of ['fin', 'vic']) if ((await lab.look('PUR-1', who)).canSign) await lab.sign('PUR-1', who);
    return (await lab.move('PUR-1')).result;
  },
};

const v = 'forge/validator.js';
const a = 'forge/approvals.js';
const r = 'forge/approval-receipt.js';
const g = 'forge/gate-facts.js';
const j = 'forge/jira-adapter.js';
const h = 'forge/handlers.js';
const s = 'forge/storage.js';
const t = 'forge/twg-connector.js';
const c = 'forge/confluence-adapter.js';
const REWRITTEN = [r, '    content: request?.contentDigest ?? null,\n', ''];
// An "approved" in the issue's own words, taken for an approval.
const SPOKEN = [v, 'const secret = await storage.getSigningKey();', "if (/approved/i.test(request.details)) return { rule, issueKey, request, code: 'APPROVED' };\n    const secret = await storage.getSigningKey();"];
// [check taken out, attack that must then get through, [file, code, replacement]...]
export const MUTATIONS = [
  ['old label bypass put back', 'approval labels on a $7,500 request',
    [v, 'const secret = await storage.getSigningKey();', "if (request.labels.includes('rehearsal-approved')) return { rule, issueKey, request, code: 'APPROVED' };\n    const secret = await storage.getSigningKey();"],
    [j, 'creator: issue.fields?.creator?.accountId ?? null }', 'creator: issue.fields?.creator?.accountId ?? null, labels: issue.fields.labels }']],
  ['refused stays refused', 'a refused purchase with every approval label', [v, "judged.outcome.verdict === 'REFUSED'", 'false']],
  ['signature check', 'made-up signature', [r, 'if (!signatureValid(secret, record))', 'if (false)']],
  ['signature check', 'receipt signed with another key', [r, 'if (!signatureValid(secret, record))', 'if (false)']],
  ['signature covers the content', 'amount edited inside a signed receipt', [r, 'update(canonicalJson(body))', 'update(canonicalJson({ issueKey: body.issueKey }))']],
  ['receipt bound to the issue', 'receipt copied to an identical request', [r, 'b.issueKey !== issueKey', 'false']],
  ['receipt bound to the rule', 'rule changed after approval', [r, 'if (b.policyDigest !== rule.digest) failures', 'if (false) failures']],
  ['receipt bound to the amount', 'amount raised after approval', [r, 'b.amount !== (request.amount ?? null)', 'false']],
  ['receipt bound to the currency', 'same number in another currency', [r, "b.currency !== (request.currency ?? 'USD')", 'false']],
  ['values typed on the transition screen', 'amount raised on the transition screen itself', [v, 'payload.modifiedFields ?? {}', '{}']],
  ['receipt bound to the other facts', 'vendor swapped after approval', [r, 'b.factsHash !== requestFactsHash(request)', 'false']],
  ['receipt bound to the description and comments', 'what is being bought rewritten in the description', REWRITTEN],
  ['receipt bound to the description and comments', 'description rewritten on the transition screen itself', REWRITTEN],
  ['receipt bound to the description and comments', 'a comment that changes the order', REWRITTEN],
  ['receipt bound to the description and comments', 'an earlier comment rewritten', REWRITTEN],
  ['links are part of the text', 'the link behind the same words pointed at another product', [j, "if (m.type === 'link')", 'if (false)']],
  ['receipt expiry', 'approval used after it expired', [r, '!(Date.parse(b.expiresAt) > now)', 'false']],
  ['receipt type', 'another kind of signed record passed off as an approval', [r, 'b.schema !== APPROVAL_SCHEMA', 'false']],
  ['approving team compared', 'approving team replaced by the administrator after signing', [r, '!held?.teamId || held.teamId !== b.teamId', 'false']],
  ['own request, at the gate', 'a signed receipt that names the requester as approver', [r, 'if (isOwnRequest(request, b.approver))', 'if (false)']],
  ['own request, when signing', 'requester signs their own request', [a, 'else if (isOwnRequest(request, viewerId))', 'else if (false)']],
  ['creator counts as requester', 'creator hands the reporter field to a colleague, then signs', [r, '[request?.requester?.accountId, request?.creator]', '[request?.requester?.accountId]']],
  ['requester never read from text', 'creator writes another requester into the text, then signs', [j, 'strict ? null : sampleRequester', 'sampleRequester']],
  ['team membership when signing', 'someone outside the approving team signs', [a, 'mine.has(m.held.teamId)', '(mapped.length === 1 || mine.has(m.held.teamId))']],
  ['team compared by id, not name', 'member of a different team also called Finance signs',
    [a, 'new Set(found.teamAris.map((t) => t.id))', 'new Set(found.teamAris.map((t) => t.displayName))'], [a, 'mine.has(m.held.teamId)', 'mine.has(m.held.teamName)']],
  ['every named approver', 'one signature where the rule asks for two', [a, 'const { names, mode } = approversOf(outcome);\n', "const { names } = approversOf(outcome);\n  const mode = 'any';\n"]],
  ['approver still in the team', 'approver removed from the team after signing', [v, "found.teamAris.some((t) => t.id === teamId) ? 'IN' : 'LEFT'", "'IN'"]],
  ['no team left counts as left', 'approver removed from their only team after signing', [v, "if (read?.reason === 'NO_ROWS') return 'LEFT';", '']],
  ['unconfirmed membership runs out', 'approver removed from the team while Teamwork Graph is down, two days after signing', [v, "membership === 'UNKNOWN' && ", 'false && ']],
  ['issue text is searched', 'a word that calls for the VP, only in the description', [j, 'adfToText(typed.description ?? issue.fields?.description)', "''"]],
  ['issue text is searched', 'a word that calls for the VP, only in a comment', [j, '...commentTexts(issue.fields?.comment)', '']],
  ['words are not approvals', 'a comment that says the VP approved it', SPOKEN],
  ['words are not approvals', 'a "Decision: approved" line in the description', SPOKEN],
  ['approver has to hold the named role', 'Finance signs where the rule asks for the VP',
    [a, 'mapped.filter((m) => m.held && mine.has(m.held.teamId))', '(mine.size ? mapped.filter((m) => m.held) : [])'], [v, "found.teamAris.some((t) => t.id === teamId) ? 'IN' : 'LEFT'", "'IN'"]],
  ['what the approver saw', 'amount switched while the approver was reading', [a, 'seen?.[k] !== before.seen[k]', 'false']],
  ['withdrawal seen in the graph', 'withdrawn approval put back into storage', [v, "seen === 'WITHDRAWN'", 'false']],
  ['withdrawal kept by the app', 'withdrawn approval put back on a site without the graph connection', [t, 'if (isWithdrawn(sent?.object))', 'if (false)']],
  ['unread copy blocks', 'an old backup put back after a withdrawal, while the copy in Teamwork Graph cannot be read', [v, "seen === 'READ_FAILED'", 'false']],
  ['approvals written once per revision', 'approval withdrawn in the instant another person signs', [s, "{ records, token }, { keyPolicy: 'FAIL_IF_EXISTS' }", '{ records, token }']],
  ['site-wide change needs a site administrator', 'administrator of one project puts a requester in another team for the whole site',
    [h, "if (!(await jira.canEditTeams())) throw fail('FORBIDDEN', 'Only a Jira administrator can change teams", "if (!(await jira.canEditTeams(payload.projectKey))) throw fail('FORBIDDEN', 'Only a Jira administrator can change teams"]],
  ['rule without real requests has to be confirmed', 'a rule rehearsed on invented requests replaces the one in force without a word', [h, 'invented && !(confirmed && await jira.canEditTeams())', 'false']],
  ['only a site administrator confirms it', 'administrator of one project confirms a rule rehearsed on invented requests', [h, 'confirmed && await jira.canEditTeams()', 'confirmed']],
  ['publisher has to share the rule', 'a rule its publisher did not share, read by the whole site', [t, "if (rule.audience !== 'SITE')", 'if (false)']],
  ['page restriction checked', 'a rule on a page with a view restriction', [c, "if (state === 'VIEW_RESTRICTED') return closed('RESTRICTED');", ''], [c, "!['OPEN', 'EDIT_RESTRICTED'].includes(state)", 'false']],
  ['pages above checked', 'a rule on a page under a restricted parent', [c, "id = page.parentId ? numericId(page.parentId, 'parentId') : null;", 'id = null;']],
  ['space viewers checked', 'a rule in a space open to single people only', [c, "['group', 'role'].includes(p.principal?.type)", 'true']],
  ['unread restriction counts as closed', 'a rule whose page restrictions could not be read', [c, "    } catch {\n      return closed('UNVERIFIED');", '    } catch {\n      return { open: true, why: null };']],
  ['copy in the graph compared', 'receipt whose copy in Teamwork Graph says something else', [v, "seen === 'DIFFERS'", 'false']],
  ['missing fact blocks', 'no amount on the request', [v, "if (judged.outcome.verdict === 'UNDECIDED') {", "if (judged.outcome.verdict === 'UNDECIDED') {\n      return { ...base, code: 'NO_APPROVAL_NEEDED' };"]],
  ['missing fact blocks', 'two amounts that disagree', [v, "if (judged.outcome.verdict === 'UNDECIDED') {", "if (judged.outcome.verdict === 'UNDECIDED') {\n      return { ...base, code: 'NO_APPROVAL_NEEDED' };"]],
  ['missing fact blocks', 'team unknown because Teamwork Graph is down', [v, "if (judged.outcome.verdict === 'UNDECIDED') {", "if (judged.outcome.verdict === 'UNDECIDED') {\n      return { ...base, code: 'NO_APPROVAL_NEEDED' };"]],
  ['missing fact blocks', 'goal link that could not be read', [v, "if (judged.outcome.verdict === 'UNDECIDED') {", "if (judged.outcome.verdict === 'UNDECIDED') {\n      return { ...base, code: 'NO_APPROVAL_NEEDED' };"]],
  ['age of signed graph facts', 'yesterday\'s team facts, signed when Rep was still in Marketing', [g, '!(Date.parse(b.expiresAt) > now)', 'false']],
  ['person behind signed graph facts', 'a colleague\'s team facts reused after the reporter changed', [g, ' || b.requester !== requesterId', '']],
  ['unread sentence blocks', 'a published sentence the app cannot read',
    [v, "if (judged.unread.length) return {", "if (judged.unread.length) return { ...base, code: 'NO_APPROVAL_NEEDED' };\n    if (judged.unread.length) return {"]],
  ['silence is not a fact', 'an exception that rests on words the request leaves out', [a, "const assumed = outcome.verdict !== 'AUTO_APPROVED' ? []", 'const assumed = true ? []']],
  ['missing rule blocks', 'no published rule', [v, "return { code: 'NO_RULE', block:", "return { code: 'NO_RULE', was:"]],
  ['missing issue blocks', 'no issue, as on a Create transition', [v, "code: 'NO_ISSUE', block:", "code: 'NO_ISSUE', was:"]],
  ['failed check blocks', 'Jira down during the check', [v, "code: 'CHECK_FAILED', block:", "code: 'CHECK_FAILED', was:"]],
  ['failed check blocks', 'storage down during the check', [v, "code: 'CHECK_FAILED', block:", "code: 'CHECK_FAILED', was:"]],
];

export const attackList = () => Object.values(ATTACKS).flatMap((group) => Object.entries(group));

export async function runAttacks(app) {
  const out = [];
  for (const [name, run] of attackList()) out.push({ name, stopped: await run(app) });
  return out;
}
export async function runHonest(app) {
  const out = [];
  for (const [name, run] of Object.entries(HONEST)) out.push({ name, passed: (await run(app).catch(() => false)) === true });
  return out;
}

/* A copy of src with the edits applied. An edit that finds no code to change is an error, never a pass. */
export async function runMutation([check, attack, ...edits], dir) {
  const src = join(dir, 'src');
  await cp(join(root, 'src'), src, { recursive: true });
  for (const [file, from, to] of edits) {
    const path = join(src, file);
    const code = await readFile(path, 'utf8');
    if (code.split(from).length !== 2) throw new Error(`${check}: the code to take out was found ${code.split(from).length - 1} times in ${file}.`);
    await writeFile(path, code.replace(from, () => to));
  }
  const app = await loadApp(src);
  const run = attackList().find(([name]) => name === attack)?.[1];
  if (!run) throw new Error(`Unknown attack: ${attack}`);
  return { check, attack, gotThrough: (await run(app)) === false, honest: (await runHonest(app)).every((h) => h.passed) };
}

export async function runMutations() {
  const base = await mkdtemp(join(tmpdir(), 'rehearsal-attacks-'));
  try {
    await symlink(join(root, 'node_modules'), join(base, 'node_modules'));
    await writeFile(join(base, 'package.json'), '{"type":"module"}');
    return await Promise.all(MUTATIONS.map((m, i) => runMutation(m, join(base, `m${i}`))));
  } finally {
    await rm(base, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const app = await loadApp(join(root, 'src'));
  const results = new Map((await runAttacks(app)).map((x) => [x.name, x.stopped]));
  for (const [group, attacks] of Object.entries(ATTACKS)) {
    console.log(`\n${group}`);
    for (const name of Object.keys(attacks)) console.log(`  ${results.get(name) ? 'blocked    ' : 'GOT THROUGH'}  ${name}`);
  }
  const honest = await runHonest(app);
  console.log('\nHonest requests');
  for (const h of honest) console.log(`  ${h.passed ? 'allowed    ' : 'BLOCKED    '}  ${h.name}`);
  const mutations = await runMutations();
  console.log('\nOne check taken out at a time');
  for (const m of mutations) console.log(`  ${m.gotThrough && m.honest ? 'needed     ' : 'NOT PROVEN '}  ${m.check}: without it, "${m.attack}" ${m.gotThrough ? 'gets through' : 'is still blocked'}${m.honest ? '' : ' (honest requests broke too)'}`);
  const stopped = [...results.values()].filter(Boolean).length;
  const proven = mutations.filter((m) => m.gotThrough && m.honest).length;
  const passed = honest.filter((h) => h.passed).length;
  console.log(`\n${stopped} of ${results.size} attacks blocked. ${passed} of ${honest.length} honest requests allowed. ${proven} of ${mutations.length} check removals let their attack through.`);
  if (stopped !== results.size || passed !== honest.length || proven !== mutations.length) process.exitCode = 1;
}
