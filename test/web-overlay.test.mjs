import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyGraphEdges, activeSpaceTeamsFor, publishInput, sampleOverlayActive, namedFirstApprover } from '../web/src/rehearsalModel.js';
import { howToAdd } from '../web/src/workspace/model.js';
import { compilePolicy } from '../src/engine/policy-compiler.js';

const live = [{ id: '1', goalLinked: null, goals: [], goalProvenance: 'UNKNOWN', requester: { accountId: 'a' } }];

test('sample links are off by default on live issues and visible as active when switched on', () => {
  const off = applyGraphEdges(live);
  assert.equal(off[0].goalProvenance, 'UNKNOWN');
  assert.equal(sampleOverlayActive(off, false), false);
  assert.deepEqual(activeSpaceTeamsFor({}), []);
  assert.equal(sampleOverlayActive(applyGraphEdges(live, { useSampleGraph: true }), false), true);
});

test('publish input never asks for sample links', () => {
  const out = publishInput({
    ast: { source: 'x', clauses: [] }, result: { traces: [] }, mode: 'jira', source: {}, ownerDecisions: {}, useSampleGraph: true,
  });
  assert.equal(out.useSampleGraph, false);
});

test('missing facts say how to add them, and a named first approver is used', () => {
  assert.equal(howToAdd(['amount']), 'Add an amount such as $1,250 to the summary.');
  assert.equal(namedFirstApprover(compilePolicy('Everything else goes to Finance.')), null);
  assert.equal(namedFirstApprover(compilePolicy('Purchases over $100 need Manager approval.')), 'Manager');
});
