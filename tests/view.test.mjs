import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, write } from '../src/lib/view.ts';

// Bookmarks from before the shell open the matching drawer tab of the monitor.
test('legacy views', () => {
  assert.deepEqual([parse('?view=context').view, parse('?view=context').tab], ['monitor', 'energy']);
  assert.equal(parse('?view=signals').tab, 'signals');
  assert.equal(parse('?view=reports').tab, 'reports');
  assert.equal(parse('?view=corridors&place=chokepoint1').place, 'chokepoint1');
});

// Unknown or malformed values fall back to defaults.
test('defaults', () => {
  const s = parse('?view=x&tab=y&window=5&day=yesterday');
  assert.deepEqual(s, { view: 'monitor', tab: 'events', window: 72, day: '', place: '', asOf: '' });
});

// Writing omits defaults and keeps the region parameter; parse(write(s)) = s.
test('round trip', () => {
  const s = { view: 'stress', tab: 'sources', window: 24, day: '2026-12-28', place: '', asOf: '' };
  const u = write(new URL('http://x/?region=cuba&view=context'), s);
  assert.equal(u.searchParams.get('region'), 'cuba');
  assert.deepEqual(parse(u.search), s);
  assert.equal(write(new URL('http://x/'), parse('')).search, '');
});
