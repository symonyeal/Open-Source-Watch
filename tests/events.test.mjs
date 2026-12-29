import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daily, merge, storyKey, within } from '../src/lib/events.ts';

const d = '2026-12-28T10:00:00Z';
const strike = { date: d, category: 'STRIKE', severity: 'medium', title: "US strikes Havana shipyard - report", source: 'BBC', url: 'u1', country: 'Cuba' };
const conflict = { date: '2026-12-28T09:00:00Z', type: 'STRIKE', location: 'Havana, Cuba', description: 'US strikes Havana shipyard – report', source: 'NYT' };
const regional = [{ name: 'Cuba', events: [{ title: 'US strikes Havana shipyard: report', source: 'AP', time: d, url: 'u3', severity: 'critical' }] }];

// One story carried by three routes is one event with every source and the highest severity.
test('dedupe across routes', () => {
  const E = merge([strike], [conflict], regional);
  assert.equal(E.length, 1);
  assert.deepEqual(E[0].sources, ['BBC', 'NYT', 'AP']);
  assert.deepEqual(E[0].tags, ['STRIKE', 'REPORT']);
  assert.equal(E[0].severity, 'critical');
  assert.equal(E[0].t, Date.parse('2026-12-28T09:00:00Z'));
  assert.equal(E[0].url, 'u1');
});

// Punctuation and case do not split a story; different stories stay apart.
test('story key', () => {
  assert.equal(storyKey('A, b—c'), storyKey('a b c'));
  assert.notEqual(storyKey('Strike on Mariel'), storyKey('Strike on Matanzas'));
});

// Undated rows are dropped rather than placed at time zero.
test('undated dropped', () => {
  assert.equal(merge([{ ...strike, date: 'not a date' }]).length, 0);
});

// The window is anchored at t1, the snapshot time, not the viewing time.
test('window and daily counts', () => {
  const E = merge([strike, { ...strike, title: 'Older', date: '2026-12-20T00:00:00Z' }]);
  const t1 = Date.parse('2026-12-29T00:00:00Z');
  assert.equal(within(E, t1, 24).length, 1);
  assert.equal(within(E, t1, 24 * 10).length, 2);
  const D = daily(E, t1, 3);
  assert.deepEqual(D.map(x => x.day), ['2026-12-27', '2026-12-28', '2026-12-29']);
  assert.deepEqual(D.map(x => x.n), [0, 1, 0]);
});
