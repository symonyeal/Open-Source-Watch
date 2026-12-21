import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults, fields, scenarios, exported, imported } from '../src/lib/scenario.ts';

test('every assumption has a labelled field with a unit', () => {
  const keys = fields.flatMap(g => g.items.map(f => f.key)).sort();
  assert.deepEqual(keys, Object.keys(defaults).sort());
  for (const g of fields) for (const f of g.items) assert.ok(f.label && f.unit, f.key);
});

test('defaults give the four responses with each tonne counted once', () => {
  const all = scenarios(defaults, 'R1');
  const shipped = defaults.shipment * defaults.horizon;
  for (const [name, r] of Object.entries(all)) {
    assert.equal(r.release, 'R1');
    assert.ok(Math.abs(r.delivered + r.inTransit + r.queued - shipped) < 1e-6, name);
  }
  assert.equal(all.none.interrupted, false);
  assert.ok(all.wait.cumulativeUnmet > all.substitute.cumulativeUnmet);
  assert.equal(all.wait.settings.legs.find(l => l.id === 'cape').transitDays, 2 + defaults.capeExtraDays);
});

test('blank stock or demand suppresses shortage outputs', () => {
  for (const over of [{ openingStock: null }, { demand: null }]) {
    const r = scenarios({ ...defaults, ...over }).wait;
    assert.equal(r.firstUnmetDay, null);
    assert.ok(r.shortageSuppressed);
  }
});

test('exported assumptions replay to the same results', () => {
  const a = { ...defaults, shockDays: 21, openingStock: null };
  const file = JSON.stringify(exported(a, 'R2'));
  assert.equal(JSON.parse(file).model, 'stress-1');
  assert.deepEqual(imported(file), a);
  assert.equal(JSON.stringify(scenarios(imported(file), 'R2')), JSON.stringify(scenarios(a, 'R2')));
});

test('a damaged file is refused', () => {
  assert.throws(() => imported('{}'), /No assumptions/);
  assert.throws(() => imported(JSON.stringify({ assumptions: { demand: 'lots' } })), /not a number/);
  assert.throws(() => imported('not json'));
});
