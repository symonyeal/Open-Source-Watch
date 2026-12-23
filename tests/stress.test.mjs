import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run, compare, weekly, problem } from '../src/lib/stress.ts';

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} != ${b}`);
const open = { id: 'direct', transitDays: 0, capacity: null };
const daily = (n, tonnes, route = ['direct']) =>
  Array.from({ length: n }, (_, day) => ({ id: 's' + day, tonnes, ready: day, route }));
const base = over => ({
  horizon: 6, openingStock: 20, demand: 10, localSupply: 0, serviceWindow: 3,
  legs: [open], shipments: daily(6, 6), shock: null, strategy: { kind: 'wait' }, ...over,
});

// Red Sea shape with invented quantities: Suez and Bab el-Mandeb are consecutive legs of one
// route; the Cape is the alternative. Capacities are in tonnes per day, never vessel counts.
const redSea = over => ({
  horizon: 60, openingStock: 300, demand: 20, localSupply: 0, serviceWindow: 7,
  legs: [
    { id: 'origin', transitDays: 5, capacity: null },
    { id: 'bab', transitDays: 1, capacity: 40 },
    { id: 'suez', transitDays: 1, capacity: 40 },
    { id: 'cape', transitDays: 12, capacity: 25 },
    { id: 'final', transitDays: 3, capacity: null },
  ],
  shipments: daily(50, 20, ['origin', 'bab', 'suez', 'final']),
  shock: { leg: 'bab', start: 10, duration: 14, retained: 0.2, rampDays: 7 },
  strategy: { kind: 'wait' }, ...over,
});

// Hand check: 20 t stock, 10 t/day demand, 6 t/day deliveries for six days.
test('stock depletion', () => {
  const r = run(base());
  near(r.days[4].stock, 0, 'closing stock after five days');
  near(r.days[5].unmet, 4, 'day six unmet');
  near(r.days.reduce((n, d) => n + d.consumed, 0), 56, 'consumed over six days');
  assert.equal(r.firstUnmetDay, 5);
  near(r.cumulativeUnmet, 4, 'cumulative unmet');
});

// Service recovery is distinct from stock rebuilding.
test('service recovery', () => {
  const shipments = [...daily(6, 6), ...daily(6, 10).map(s => ({ ...s, id: 'r' + s.ready, ready: s.ready + 6 }))];
  const r = run(base({ horizon: 12, shipments }));
  for (const d of r.days.slice(6)) { near(d.unmet, 0, 'demand met after recovery'); near(d.stock, 0, 'reserve stays empty'); }
});

// A delayed shipment that arrives intact is late, not lost.
test('delayed', () => {
  const legs = [{ id: 'sea', transitDays: 3, capacity: 100 }];
  const shipments = [{ id: 'cargo', tonnes: 10, ready: 0, route: ['sea'] }];
  const sc = { ...base({ horizon: 10, legs, shipments, demand: 0 }), shock: { leg: 'sea', start: 0, duration: 2, retained: 0, rampDays: 0 } };
  const r = run(sc);
  near(r.delivered, 10, 'delivered intact');
  near(r.lateTonnes, 10, 'late tonnes');
  assert.equal(r.medianDelay, 2);
  near(r.queued + r.inTransit, 0, 'nothing lost or outstanding');
});

// No shock: steady supply equal to demand never drifts.
test('steady supply', () => {
  const r = run(redSea({ strategy: { kind: 'none' } }));
  const first = r.days.find(d => d.arrivals > 0).day;
  for (const d of r.days.slice(first)) near(d.stock, r.days[first].stock, 'stock constant once deliveries start');
  assert.equal(r.lateTonnes, 0);
});

// Accounting holds for every strategy.
test('accounting', () => {
  const all = compare(redSea(), ['origin', 'cape', 'final'], { start: 20, tonnesPerDay: 8, maxTonnes: 200 });
  for (const [name, r] of Object.entries(all)) {
    const shipped = r.settings.shipments.reduce((n, s) => n + s.tonnes, 0);
    near(r.delivered + r.inTransit + r.queued, shipped, `${name}: each tonne counted once`);
    for (const d of r.days) assert.ok(d.stock >= -1e-9, `${name}: negative stock on day ${d.day}`);
    for (const p of r.parcels) assert.ok(p.arrives >= p.dispatched, `${name}: arrival before dispatch`);
    const shock = name === 'none' ? null : r.settings.shock;
    for (const leg of r.settings.legs) {
      r.legUse[leg.id].forEach((used, day) => {
        let cap = leg.capacity ?? Infinity;
        if (shock && shock.leg === leg.id && day >= shock.start && day < shock.start + shock.duration) cap *= shock.retained;
        assert.ok(used <= cap + 1e-6, `${name}: ${leg.id} over capacity on day ${day}`);
      });
    }
    // Suez and Bab el-Mandeb carry the same parcels; nothing is counted on both as separate cargo.
    if (name !== 'divert') r.legUse.bab.forEach((t, day) => near(t, r.legUse.suez[day], `${name}: consecutive legs`));
  }
});

// Waiting, diversion and a substitute rank differently from no shock.
test('strategy ranks', () => {
  const all = compare(redSea(), ['origin', 'cape', 'final'], { start: 20, tonnesPerDay: 8, maxTonnes: 200 });
  assert.equal(all.none.cumulativeUnmet, 0);
  assert.equal(all.none.interrupted, false);
  assert.equal(all.none.serviceResumes, null);
  assert.ok(all.wait.cumulativeUnmet > 0);
  assert.ok(all.wait.serviceResumes > all.wait.firstUnmetDay);
  for (let d = all.wait.serviceResumes; d < all.wait.serviceResumes + 7; d++) near(all.wait.days[d].unmet, 0, 'window met');
  assert.ok(all.wait.lateTonnes > 0 && all.divert.lateTonnes > 0);
  assert.ok(all.substitute.cumulativeUnmet < all.wait.cumulativeUnmet);
  // A diverted shipment uses the Cape instead of Bab el-Mandeb, never both.
  assert.ok(all.divert.parcels.every(p => !(p.route.includes('cape') && p.route.includes('bab'))));
});

// The same inputs reproduce the same outputs.
test('reproduce', () => {
  const a = JSON.stringify(run(redSea()));
  assert.equal(JSON.stringify(run(redSea())), a);
  assert.equal(JSON.parse(a).model, 'stress-2');
});

// Unknown stock or demand suppresses real-world shortage dates.
test('unknown stock', () => {
  for (const over of [{ openingStock: null }, { demand: null }]) {
    const r = run(redSea(over));
    assert.equal(r.firstUnmetDay, null);
    assert.equal(r.cumulativeUnmet, null);
    assert.equal(r.serviceResumes, null);
    assert.ok(r.shortageSuppressed);
    assert.ok(r.delivered > 0, 'arrivals are still reported');
  }
});

// Invalid inputs are rejected before running.
test('invalid inputs', () => {
  assert.match(problem(redSea({ shipments: [{ id: 'x', tonnes: 1, ready: 0, route: ['nowhere'] }] })), /Unknown leg/);
  assert.match(problem({ ...redSea(), shock: { leg: 'bab', start: 0, duration: 1, retained: 2, rampDays: 0 } }), /between 0 and 1/);
  assert.throws(() => run(redSea({ horizon: 0 })));
});

// Weekly display sums days and keeps closing stock.
test('weekly', () => {
  const w = weekly(run(base({ horizon: 8, shipments: daily(8, 6) })).days);
  assert.equal(w.length, 2);
  near(w[0].arrivals, 42, 'week one arrivals');
});
