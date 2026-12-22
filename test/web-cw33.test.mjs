import test from 'node:test';
import assert from 'node:assert/strict';
import { approverOf, periodLine, laneView, digestRows } from '../web/src/workspace/cw33.js';

test('compound approvers, period line, lanes and digest tolerate absent keys', () => {
  assert.equal(approverOf({ approvers: ['Legal', 'CFO'] }), 'Legal and CFO');
  assert.equal(approverOf({}), null);
  assert.equal(periodLine({ scope: 'team', key: 'Marketing', total: 16200, limit: 15000, days: 30, lowerBound: true }),
    'Marketing: at least $16,200 of $15,000 in 30 days');
  assert.equal(laneView({ lanes: [{ lane: 'Finance' }, { lane: 'VP' }] }), null);
  assert.equal(laneView(undefined), null);
  assert.deepEqual(digestRows({ digest: { exceptions: [] } }).map((r) => r.id), ['exceptions']);
});
