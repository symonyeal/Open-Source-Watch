import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults, defaultsFor, corridors, corridor, fields, scenarios, exported, imported } from '../src/lib/scenario.ts';

// Every assumption has a labelled field with a unit.
test('assumption fields', () => {
  for (const c of corridors) {
    const keys = fields(c).flatMap(g => g.items.map(f => f.key)).sort();
    assert.deepEqual(keys, Object.keys(defaults).sort(), c.id);
    for (const g of fields(c)) for (const f of g.items) {
      assert.ok(f.label && f.unit, f.key);
      if (f.source) assert.ok(f.source.url.startsWith('https:'), f.key);
    }
  }
});

// Defaults give the four responses with each tonne counted once.
test('default responses', () => {
  const all = scenarios(defaults, 'R1');
  const shipped = defaults.shipment * defaults.horizon;
  for (const [name, r] of Object.entries(all)) {
    assert.equal(r.release, 'R1');
    assert.ok(Math.abs(r.delivered + r.inTransit + r.queued - shipped) < 1e-6, name);
  }
  assert.equal(all.none.interrupted, false);
  assert.ok(all.wait.cumulativeUnmet > all.substitute.cumulativeUnmet);
  assert.equal(all.wait.settings.legs.find(l => l.id === 'alt').transitDays, 2 + defaults.altExtraDays);
});

// Blank stock or demand suppresses shortage outputs.
test('blank inputs', () => {
  for (const over of [{ openingStock: null }, { demand: null }]) {
    const r = scenarios({ ...defaults, ...over }).wait;
    assert.equal(r.firstUnmetDay, null);
    assert.ok(r.shortageSuppressed);
  }
});

// Exported assumptions replay to the same results.
test('exported', () => {
  const a = { ...defaults, shockDays: 21, openingStock: null };
  const c = corridor('panama');
  const file = JSON.stringify(exported(a, 'R2', c));
  assert.equal(JSON.parse(file).model, 'stress-2');
  const back = imported(file);
  assert.equal(back.corridor, c);
  assert.deepEqual(back.assumptions, a);
  assert.equal(JSON.stringify(scenarios(back.assumptions, 'R2', c)), JSON.stringify(scenarios(a, 'R2', c)));
});

// A damaged file is refused.
test('damaged', () => {
  assert.throws(() => imported('{}'), /No assumptions/);
  assert.throws(() => imported(JSON.stringify({ assumptions: { demand: 'lots' } })), /not a number/);
  assert.throws(() => imported('not json'));
});

// Cargo booked via the Cape is never late and keeps every tonne once.
test('cape cargo', async () => {
  const { scenarios: run, defaults: d } = await import('../src/lib/scenario.ts');
  const none = run({ ...d, mainShare: 0 });
  assert.equal(none.wait.lateTonnes, 0);
  assert.equal(none.wait.cumulativeUnmet, none.none.cumulativeUnmet);
  const half = run({ ...d, mainShare: 50 });
  for (const r of Object.values(half)) assert.ok(Math.abs(r.delivered + r.inTransit + r.queued - d.shipment * d.horizon) < 1e-6);
});

// Ranking holds ties together and flags real changes only.
test('ranking', async () => {
  const { sensitivity, ranking, scenarios: run, defaults: d } = await import('../src/lib/scenario.ts');
  assert.deepEqual(ranking(run(d)), [['substitute'], ['wait'], ['divert']]);
  const s = sensitivity(d, 50);
  const row = (key, level) => s.rows.find(r => r.key === key && r.level === level);
  assert.deepEqual(row('shockDays', 'low').order, [['wait', 'substitute'], ['divert']]);
  assert.equal(row('shockDays', 'high').changed, true);
  assert.equal(row('altExtraDays', 'low').changed, true);
  assert.equal(row('mainShare', 'high').value, 100, 'share is clamped');
  for (const r of s.rows.filter(r => r.level === 'central')) assert.equal(r.changed, false);
  assert.equal(JSON.stringify(sensitivity(d, 50)), JSON.stringify(s), 'deterministic');
});

// Ranking uses late tonnes when shortages are hidden.
test('late tonnes', async () => {
  const { sensitivity, defaults: d } = await import('../src/lib/scenario.ts');
  const s = sensitivity({ ...d, demand: null }, 50);
  assert.match(s.basis, /late tonnes/);
  assert.ok(s.rows.every(r => Object.values(r.unmet).every(v => v === null)));
});

// A stress-1 Red Sea file loads under the new names and gives the stress-1 results.
test('stress-1 import', () => {
  const old = { model: 'stress-1', release: null, assumptions: { ...defaults, redSeaShare: 100, redSeaCapacity: 40, capeCapacity: 25, capeExtraDays: 10 } };
  for (const k of ['mainShare', 'mainCapacity', 'altCapacity', 'altExtraDays']) delete old.assumptions[k];
  const { corridor: c, assumptions: a } = imported(JSON.stringify(old));
  assert.equal(c.id, 'red-sea');
  assert.deepEqual(a, defaults);
  const r = scenarios(a, null, c);
  // Values recorded under stress-1 at a875a75.
  assert.deepEqual([r.wait.firstUnmetDay, r.wait.cumulativeUnmet, r.wait.serviceResumes], [28, 80, 36]);
  assert.equal(Math.round(r.wait.lateTonnes * 10), 4398);
  assert.deepEqual([r.divert.firstUnmetDay, r.divert.cumulativeUnmet, r.divert.serviceResumes], [15, 100, 20]);
  assert.equal(r.substitute.cumulativeUnmet, 0);
});

// Every corridor counts each tonne once, substitute cargo included.
test('corridor tonnes', () => {
  for (const c of corridors) for (const exposed of [0, 40, 100]) {
    const a = { ...defaultsFor(c), substituteExposed: exposed };
    const all = scenarios(a, null, c);
    for (const [name, r] of Object.entries(all)) {
      const shared = name === 'substitute' ? r.substituted * exposed / 100 : 0;
      const total = a.shipment * a.horizon + shared;
      assert.ok(Math.abs(r.delivered + r.inTransit + r.queued - total) < 1e-6, `${c.id} ${exposed} ${name}`);
    }
  }
});

// A substitute sharing the crossing arrives on time without a shock and never helps with one.
test('substitute', () => {
  for (const c of corridors) {
    const a = defaultsFor(c);
    const calm = { ...a, retainedPct: 100 };
    assert.equal(scenarios({ ...calm, substituteExposed: 100 }, null, c).substitute.cumulativeUnmet,
      scenarios(calm, null, c).substitute.cumulativeUnmet, c.id);
    const free = scenarios(a, null, c).substitute.cumulativeUnmet;
    for (const exposed of [25, 50, 100]) assert.ok(scenarios({ ...a, substituteExposed: exposed }, null, c).substitute.cumulativeUnmet >= free - 1e-9, `${c.id} ${exposed}`);
  }
  const r = scenarios({ ...defaults, substituteExposed: 100 }).substitute;
  assert.ok(r.cumulativeUnmet > 0, 'Red Sea: a fully exposed substitute leaves a shortfall');
});

// Extra reserve equal to the unmet demand of waiting removes the shortfall, and no less does.
test('waiting reserve', () => {
  for (const c of corridors) {
    const a = defaultsFor(c);
    const U = scenarios(a, null, c).wait.cumulativeUnmet;
    if (U < 1) continue;
    assert.ok(scenarios({ ...a, openingStock: a.openingStock + U }, null, c).wait.cumulativeUnmet < 1e-6, c.id);
    assert.ok(Math.abs(scenarios({ ...a, openingStock: a.openingStock + U - 1 }, null, c).wait.cumulativeUnmet - 1) < 1e-6, c.id);
  }
});
