#!/usr/bin/env node
// Builds data/public/dc-purchase-orders-2025-03.json from the District of Columbia's open data.
//   node scripts/import-public-records.mjs --from raw.json   rebuild from a saved response
//   node scripts/import-public-records.mjs --fetch           read the public source again
//   node scripts/import-public-records.mjs --jira-plan KEY   print Jira issue payloads; sends nothing
// No row is added, edited or left out: rows are only grouped by order number.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const OUT = fileURLToPath(new URL('../data/public/dc-purchase-orders-2025-03.json', import.meta.url));
const LAYER = 'https://maps2.dcgis.dc.gov/dcgis/rest/services/DCGIS_DATA/Government_Operations/MapServer/16';
// The first 600 rows of March 2025 in a fixed order. The window was chosen before any amount was seen.
// Requester, supplier and title are not requested: they can name private people and no rule needs them.
export const QUERY = `${LAYER}/query?${new URLSearchParams({
  where: "ORDEREDDATE >= TIMESTAMP '2025-03-01 00:00:00' AND ORDEREDDATE < TIMESTAMP '2025-04-01 00:00:00'",
  outFields: 'PONUMBER,AGENCY_NAME,STATUS,COMMODITYNAME,ORDEREDDATE,POTOTAL,OBJECT_ID',
  orderByFields: 'ORDEREDDATE,PONUMBER,OBJECT_ID',
  resultOffset: '0',
  resultRecordCount: '600',
  f: 'json',
})}`;

const one = (values) => {
  const set = [...new Set(values)];
  return set.length === 1 ? set[0] : null;
};

/* The source joins agencies onto orders, so one order can appear on several rows. */
export function toRecords(features) {
  const orders = new Map();
  for (const { attributes: a } of features) {
    if (!orders.has(a.PONUMBER)) orders.set(a.PONUMBER, []);
    orders.get(a.PONUMBER).push(a);
  }
  return [...orders].map(([order, rows]) => {
    const amount = one(rows.map((r) => r.POTOTAL));
    const commodity = one(rows.map((r) => r.COMMODITYNAME));
    return {
      order,
      amount: Number.isFinite(amount) ? amount : null,
      // Null when the source lists the order under more than one agency.
      agency: one(rows.map((r) => r.AGENCY_NAME)),
      commodity: commodity ? commodity.replace(/^\d+\s*:\s*/, '').trim() : null,
      ordered: new Date(one(rows.map((r) => r.ORDEREDDATE))).toISOString().slice(0, 10),
      status: one(rows.map((r) => r.STATUS)),
    };
  }).sort((a, b) => (a.order < b.order ? -1 : 1));
}

export const digest = (records) => createHash('sha256').update(JSON.stringify(records)).digest('hex');

/* One Jira issue per record, in the wording the app reads. */
export const jiraIssue = (projectKey) => (r) => ({
  fields: {
    project: { key: projectKey },
    issuetype: { name: 'Task' },
    summary: `${r.order}: ${r.commodity ?? 'commodity not stated'}`.slice(0, 250),
    labels: ['purchase-request', 'public-record'],
    description: {
      type: 'doc',
      version: 1,
      content: [
        `Amount: $${r.amount.toFixed(2)}`,
        `Agency: ${r.agency ?? 'listed under more than one agency'}`,
        `Ordered: ${r.ordered}`,
        'Public record, not a customer. District of Columbia PASS Purchase Orders, CC BY 4.0.',
      ].map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
    },
  },
});

async function main([mode, value]) {
  if (mode === '--jira-plan') {
    if (!/^[A-Z][A-Z0-9_]{1,9}$/.test(value ?? '')) throw new Error('Give a project key, such as PUB.');
    const { records } = JSON.parse(readFileSync(OUT, 'utf8'));
    process.stdout.write(`${JSON.stringify({ issueUpdates: records.map(jiraIssue(value)) }, null, 2)}\n`);
    return;
  }
  let raw;
  if (mode === '--from' && value) raw = readFileSync(value, 'utf8');
  else if (mode === '--fetch') {
    const res = await fetch(QUERY);
    if (!res.ok) throw new Error(`The source answered HTTP ${res.status}.`);
    raw = await res.text();
  } else throw new Error('Use --from <file>, --fetch or --jira-plan <KEY>.');
  const { features } = JSON.parse(raw);
  if (!features?.length) throw new Error('The source returned no rows.');
  const records = toRecords(features);
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify({
    title: 'PASS Purchase Orders, District of Columbia: first 600 rows of March 2025',
    label: 'Public records, not a customer',
    publisher: 'Office of Contracting and Procurement, District of Columbia',
    licence: 'CC BY 4.0',
    licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
    source: LAYER,
    query: QUERY,
    changes: 'Rows grouped by order number. Commodity codes removed from names. Requester, supplier and title left out.',
    rows: features.length,
    recordsSha256: digest(records),
    records,
  }, null, 1)}\n`);
  process.stdout.write(`${features.length} rows, ${records.length} orders, sha256 ${digest(records)}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((err) => {
    process.stderr.write(`${err.message}\n`);
    process.exitCode = 1;
  });
}
