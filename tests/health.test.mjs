import { test } from 'node:test';
import assert from 'node:assert/strict';
import { status, tally } from '../src/lib/health.ts';
import { inEffect, noticesFor } from '../src/lib/notices.ts';

// "unknown" (no run in the horizon) reads as not collected; a known pause explains a gap but never hides ok.
test('status words', () => {
  assert.equal(status('unknown'), 'not collected');
  assert.equal(status('failed'), 'failed');
  assert.equal(status('stale', true), 'provider paused');
  assert.equal(status('ok', true), 'ok');
});

test('tally order omits zeros', () => {
  assert.deepEqual(tally(['not collected', 'ok', 'failed', 'ok']), [['ok', 2], ['failed', 1], ['not collected', 1]]);
});

// The PortWatch notice applies to its per-port series and starts in 2027.
test('PortWatch notice', () => {
  const [n] = noticesFor('context:PortWatch#chokepoint1');
  assert.ok(n);
  assert.equal(noticesFor('context:FRED#DCOILBRENTEU').length, 0);
  assert.equal(inEffect(n, Date.parse('2026-12-29')), false);
  assert.equal(inEffect(n, Date.parse('2027-02-01')), true);
});
