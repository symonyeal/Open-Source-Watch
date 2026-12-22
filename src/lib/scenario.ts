// Editable corridor stress scenarios: labelled assumptions in, stress.ts runs out.
// Every quantity is a scenario label unless the corridor gives a source for it.
import { compare, MODEL_VERSION, type Leg, type Scenario } from './stress.ts';

export type Source = { text: string; url: string };
export type Assumptions = {
  horizon: number; openingStock: number | null; demand: number | null; shipment: number;
  mainShare: number; mainCapacity: number; altCapacity: number; altExtraDays: number;
  shockStart: number; shockDays: number; retainedPct: number; rampDays: number;
  substituteStart: number; substitutePerDay: number; substituteMax: number; substituteExposed: number;
  serviceWindow: number;
};
export type Field = {
  key: keyof Assumptions; label: string; unit: string;
  optional?: boolean; // blank means unknown
  source?: Source;
};

/**
 * One disrupted crossing and its alternative. `legs` are the crossing's legs in order and
 * the shock falls on the first. The alternative takes the crossing's days plus the extra days.
 */
export type Corridor = {
  id: string; name: string; crossing: string; via: string; alternative: string;
  legs: { id: string; days: number }[];
  overrides: Partial<Assumptions>; sources: Partial<Record<keyof Assumptions, Source>>;
  note: string;
};

export const defaults: Assumptions = {
  horizon: 60, openingStock: 300, demand: 20, shipment: 20,
  mainShare: 100, mainCapacity: 40, altCapacity: 25, altExtraDays: 10,
  shockStart: 10, shockDays: 14, retainedPct: 20, rampDays: 7,
  substituteStart: 14, substitutePerDay: 10, substituteMax: 200, substituteExposed: 0,
  serviceWindow: 7,
};

export const corridors: Corridor[] = [
  {
    id: 'red-sea', name: 'Red Sea', crossing: 'Bab el-Mandeb', via: 'the Red Sea', alternative: 'the Cape',
    legs: [{ id: 'bab', days: 1 }, { id: 'suez', days: 1 }],
    overrides: {},
    sources: { altExtraDays: { text: 'IMF, 7 Mar 2024: Cape diversions added 10 days or more', url: 'https://www.imf.org/en/Blogs/Articles/2024/03/07/red-sea-attacks-disrupt-global-trade' } },
    note: 'Suez and Bab el-Mandeb are consecutive legs of one route, so a tonne uses both and is counted once.',
  },
  {
    id: 'panama', name: 'Panama Canal drought', crossing: 'the Panama Canal', via: 'Panama', alternative: 'Suez',
    legs: [{ id: 'panama', days: 1 }],
    overrides: { horizon: 150, mainCapacity: 21, shockDays: 90, retainedPct: 61 },
    sources: { retainedPct: { text: '22 daily slots from 1 Dec 2023 (FreightWaves) against 36 when lake levels allow: 61%', url: 'https://www.freightwaves.com/news/panama-canal-new-capacity-cuts-put-us-ports-on-notice' } },
    note: 'Daily slots limit vessels, not tonnes, and the draft limit also cuts what each vessel carries. Retained capacity applies the slot ratio to tonnes as a named simplification.',
  },
  {
    id: 'black-sea', name: 'Black Sea grain', crossing: 'the Black Sea ports', via: 'Black Sea ports', alternative: 'the Danube and rail lanes',
    legs: [{ id: 'blacksea', days: 1 }],
    overrides: { horizon: 240, shockDays: 158, retainedPct: 0, altCapacity: 27 },
    sources: { altCapacity: { text: 'European Commission plan of 4 Mt a month via the Danube against up to 6 Mt a month through Black Sea ports before the war (Dutch government report): 2/3 of crossing capacity', url: 'https://ec.europa.eu/commission/presscorner/api/files/attachment/876787/EU-Ukraine_Solidarity_Lanes_Joint_Coordination_Platform_EN.pdf (2).pdf.pdf' } },
    note: 'The 4 Mt figure is a planning target, not an observed flow. Bosporus vessel counts include all cargo in both directions and do not measure grain exports.',
  },
];

export const corridor = (id: string) => corridors.find(c => c.id === id) ?? corridors[0];
export const defaultsFor = (c: Corridor): Assumptions => ({ ...defaults, ...c.overrides });

export function fields(c: Corridor): { group: string; items: Field[] }[] {
  const f = (key: keyof Assumptions, label: string, unit: string, optional = false): Field =>
    ({ key, label, unit, ...(optional && { optional }), ...(c.sources[key] && { source: c.sources[key] }) });
  return [
    { group: 'Destination', items: [
      f('openingStock', 'Usable reserve at start', 't', true),
      f('demand', 'Demand', 't/day', true),
      f('shipment', 'Cargo ready to ship each day', 't/day'),
    ] },
    { group: 'Routes', items: [
      f('mainShare', `Cargo booked via ${c.via}`, '%'),
      f('mainCapacity', `Capacity at ${c.crossing}`, 't/day'),
      f('altCapacity', `Capacity via ${c.alternative}`, 't/day'),
      f('altExtraDays', `Extra days via ${c.alternative}`, 'days'),
    ] },
    { group: `Disruption at ${c.crossing}`, items: [
      f('shockStart', 'Starts on day', 'day'),
      f('shockDays', 'Lasts', 'days'),
      f('retainedPct', 'Capacity retained', '%'),
      f('rampDays', 'Recovery ramp', 'days'),
    ] },
    { group: 'Substitute supplier', items: [
      f('substituteStart', 'Due from day', 'day'),
      f('substitutePerDay', 'Supply', 't/day'),
      f('substituteMax', 'Total available', 't'),
      f('substituteExposed', `Share that also uses ${c.crossing}`, '%'),
    ] },
    { group: 'Reporting', items: [
      f('horizon', 'Horizon', 'days'),
      f('serviceWindow', 'Normal service means demand met for', 'days'),
    ] },
  ];
}

/** The four runs for one set of assumptions. Throws with a readable message on bad input. */
export function scenarios(a: Assumptions, release: string | null = null, c: Corridor = corridors[0]) {
  const crossing = c.legs.map(l => l.id);
  const days = c.legs.reduce((n, l) => n + l.days, 0);
  const legs: Leg[] = [
    { id: 'origin', transitDays: 5, capacity: null },
    ...c.legs.map(l => ({ id: l.id, transitDays: l.days, capacity: a.mainCapacity })),
    { id: 'alt', transitDays: days + a.altExtraDays, capacity: a.altCapacity },
    { id: 'final', transitDays: 3, capacity: null },
  ];
  const main = ['origin', ...crossing, 'final'];
  const alt = ['origin', 'alt', 'final'];
  const base: Omit<Scenario, 'strategy'> = {
    horizon: a.horizon, openingStock: a.openingStock, demand: a.demand, localSupply: 0,
    serviceWindow: a.serviceWindow, release, legs,
    // Each day's cargo is split by booking: the crossing's share, and the rest via the alternative.
    shipments: Array.from({ length: a.horizon }, (_, day) => [
      { id: 'r' + day, tonnes: a.shipment * a.mainShare / 100, ready: day, route: main },
      { id: 'c' + day, tonnes: a.shipment * (1 - a.mainShare / 100), ready: day, route: alt },
    ]).flat().filter(s => s.tonnes > 0),
    shock: { leg: crossing[0], start: a.shockStart, duration: a.shockDays, retained: a.retainedPct / 100, rampDays: a.rampDays },
  };
  // The substitute's exposed share joins at the crossing, from a different origin.
  return compare(base, alt, {
    start: a.substituteStart, tonnesPerDay: a.substitutePerDay, maxTonnes: a.substituteMax,
    ...(a.substituteExposed > 0 && { exposed: { share: a.substituteExposed / 100, route: [...crossing, 'final'] } }),
  });
}

/** Assumptions plus corridor, model version and input release, for replay. */
export function exported(a: Assumptions, release: string | null, c: Corridor = corridors[0]) {
  return { model: MODEL_VERSION, corridor: c.id, release, assumptions: a, note: 'Scenario labels are invented unless a source is listed in the app.' };
}

// stress-1 files used Red Sea names for the route fields.
const renamed: Record<string, keyof Assumptions> = {
  redSeaShare: 'mainShare', redSeaCapacity: 'mainCapacity', capeCapacity: 'altCapacity', capeExtraDays: 'altExtraDays',
};

/** Read an exported file back; unknown keys are ignored and missing ones keep the corridor's defaults. */
export function imported(text: string): { corridor: Corridor; assumptions: Assumptions } {
  const file = JSON.parse(text);
  const given = file?.assumptions;
  if (!given || typeof given !== 'object') throw new Error('No assumptions in this file');
  const raw: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(given)) raw[renamed[k] ?? k] = v;
  const c = corridor(file.corridor ?? 'red-sea');
  const out = defaultsFor(c);
  for (const { items } of fields(c)) for (const f of items) {
    const v = raw[f.key];
    if (v === null && f.optional) (out as Record<string, number | null>)[f.key] = null;
    else if (typeof v === 'number' && Number.isFinite(v)) (out as Record<string, number | null>)[f.key] = v;
    else if (v !== undefined) throw new Error(`${f.label} is not a number`);
  }
  return { corridor: c, assumptions: out };
}

export const responses = ['wait', 'divert', 'substitute'] as const;
export type Response = typeof responses[number];
type Runs = ReturnType<typeof scenarios>;

/**
 * Responses best first, in tied groups: least unmet demand, then fewest late tonnes
 * (late tonnes only when shortages are hidden). Equal outcomes share a place; the model
 * has no cost, so a tie is not broken.
 */
export function ranking(all: Runs): Response[][] {
  const key = (r: Response) => [Math.round(all[r].cumulativeUnmet ?? 0), Math.round(all[r].lateTonnes)];
  const sorted = [...responses].sort((x, y) => key(x)[0] - key(y)[0] || key(x)[1] - key(y)[1]);
  const groups: Response[][] = [];
  for (const r of sorted) {
    const last = groups.at(-1);
    if (last && key(last[0]).join() === key(r).join()) last.push(r);
    else groups.push([r]);
  }
  return groups;
}
const same = (a: Response[][], b: Response[][]) =>
  JSON.stringify(a.map(g => [...g].sort())) === JSON.stringify(b.map(g => [...g].sort()));

export const varied = [
  { key: 'mainShare', max: 100 },
  { key: 'shockDays', whole: true },
  { key: 'altExtraDays', whole: true },
  { key: 'openingStock' },
] as const;

/**
 * Low and high values are the central value times (1 - spread) and (1 + spread), clamped to
 * the field's range and rounded to whole days where the field counts days. Each row varies one
 * assumption and keeps the rest central. No probability is attached to the range.
 */
export function sensitivity(a: Assumptions, spreadPct: number, release: string | null = null, c: Corridor = corridors[0]) {
  const labels: Record<string, string> = Object.fromEntries(fields(c).flatMap(g => g.items).map(f => [f.key, f.label]));
  labels.shockDays = 'Disruption length';
  const central = ranking(scenarios(a, release, c));
  const rows = [];
  for (const v of varied) {
    const mid = a[v.key];
    for (const level of ['low', 'central', 'high'] as const) {
      let value = mid;
      if (mid !== null && level !== 'central') {
        value = mid * (1 + (level === 'low' ? -1 : 1) * spreadPct / 100);
        value = Math.max(0, 'max' in v ? Math.min(v.max, value) : value);
        if ('whole' in v) value = Math.round(value);
      }
      const all = scenarios({ ...a, [v.key]: value }, release, c);
      const order = ranking(all);
      rows.push({
        key: v.key, label: labels[v.key], level, value,
        order, changed: !same(order, central),
        unmet: Object.fromEntries(responses.map(r => [r, all[r].cumulativeUnmet])) as Record<Response, number | null>,
        late: Object.fromEntries(responses.map(r => [r, all[r].lateTonnes])) as Record<Response, number>,
      });
    }
  }
  return { central, rows, basis: a.openingStock === null || a.demand === null ? 'late tonnes (shortages hidden)' : 'unmet demand, then late tonnes' };
}
