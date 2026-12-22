import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBridge, wrap, HANDLERS } from '../web/src/bridge.js';
import { SAMPLE_POLICIES } from '../src/data/q4-finance-ledger.js';

const input = { text: SAMPLE_POLICIES[0].text, announcementTeam: 'Operations' };

test('without a Forge build the bridge is the local demo with every handler', () => {
  const bridge = createBridge();
  assert.equal(bridge.mode, 'demo');
  for (const name of HANDLERS) assert.equal(typeof bridge[name], 'function', name);
});

test('demo publishing is marked simulated and returns no page or URL', async () => {
  const bridge = createBridge();
  const run = await bridge.runRehearsal(input);
  assert.equal(run.data.source, 'DEMO_LEDGER');
  const refused = await bridge.publishToConfluence(input);
  assert.equal(refused.error.code, 'PUBLISH_REFUSED');
  const undecidedDecisions = Object.fromEntries(run.data.traces
    .filter((t) => t.rehearsedOutcome === 'UNDECIDED').map((t) => [t.requestId, 'NEEDS_FINANCE']));
  const out = await bridge.publishToConfluence({ ...input, undecidedDecisions });
  assert.equal(out.data.simulated, true);
  assert.equal(out.data.page, null);
  assert.equal(out.data.receipt.receiptHash.length, 64);
  assert.doesNotMatch(JSON.stringify(out.data), /https?:|pageId|"url"/);
});

test('a failed call comes back as ok: false', async () => {
  const bridge = wrap('forge', async () => { throw new Error('offline'); });
  const out = await bridge.listSpaces();
  assert.equal(out.ok, false);
  assert.match(out.error.message, /offline/);
});
