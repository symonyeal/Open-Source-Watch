// Editable Red Sea stress scenario: labelled assumptions in, a stress.ts Scenario out.
// Every quantity is a scenario label unless `source` names where it came from.
import { compare, MODEL_VERSION, type Scenario } from './stress.ts';

export type Field = {
  key: keyof Assumptions; label: string; unit: string;
  optional?: boolean; // blank means unknown
  source?: { text: string; url: string };
};
export type Assumptions = {
  horizon: number; openingStock: number | null; demand: number | null; shipment: number;
  redSeaShare: number; redSeaCapacity: number; capeCapacity: number; capeExtraDays: number;
  shockStart: number; shockDays: number; retainedPct: number; rampDays: number;
  substituteStart: number; substitutePerDay: number; substituteMax: number; serviceWindow: number;
};

export const defaults: Assumptions = {
  horizon: 60, openingStock: 300, demand: 20, shipment: 20,
  redSeaShare: 100, redSeaCapacity: 40, capeCapacity: 25, capeExtraDays: 10,
  shockStart: 10, shockDays: 14, retainedPct: 20, rampDays: 7,
  substituteStart: 14, substitutePerDay: 10, substituteMax: 200, serviceWindow: 7,
};

const imf = { text: 'IMF, 7 Mar 2024: Cape diversions added 10 days or more', url: 'https://www.imf.org/en/Blogs/Articles/2024/03/07/red-sea-attacks-disrupt-global-trade' };

export const fields: { group: string; items: Field[] }[] = [
  { group: 'Destination', items: [
    { key: 'openingStock', label: 'Usable reserve at start', unit: 't', optional: true },
    { key: 'demand', label: 'Demand', unit: 't/day', optional: true },
    { key: 'shipment', label: 'Cargo ready to ship each day', unit: 't/day' },
  ] },
  { group: 'Routes', items: [
    { key: 'redSeaShare', label: 'Cargo booked via the Red Sea', unit: '%' },
    { key: 'redSeaCapacity', label: 'Bab el-Mandeb and Suez capacity', unit: 't/day' },
    { key: 'capeCapacity', label: 'Cape route capacity', unit: 't/day' },
    { key: 'capeExtraDays', label: 'Extra days via the Cape', unit: 'days', source: imf },
  ] },
  { group: 'Disruption at Bab el-Mandeb', items: [
    { key: 'shockStart', label: 'Starts on day', unit: 'day' },
    { key: 'shockDays', label: 'Lasts', unit: 'days' },
    { key: 'retainedPct', label: 'Capacity retained', unit: '%' },
    { key: 'rampDays', label: 'Recovery ramp', unit: 'days' },
  ] },
  { group: 'Substitute supplier', items: [
    { key: 'substituteStart', label: 'Available from day', unit: 'day' },
    { key: 'substitutePerDay', label: 'Supply', unit: 't/day' },
    { key: 'substituteMax', label: 'Total available', unit: 't' },
  ] },
  { group: 'Reporting', items: [
    { key: 'horizon', label: 'Horizon', unit: 'days' },
    { key: 'serviceWindow', label: 'Normal service means demand met for', unit: 'days' },
  ] },
];

/** The four runs for one set of assumptions. Throws with a readable message on bad input. */
export function scenarios(a: Assumptions, release: string | null = null) {
  const base: Omit<Scenario, 'strategy'> = {
    horizon: a.horizon, openingStock: a.openingStock, demand: a.demand, localSupply: 0,
    serviceWindow: a.serviceWindow, release,
    legs: [
      { id: 'origin', transitDays: 5, capacity: null },
      { id: 'bab', transitDays: 1, capacity: a.redSeaCapacity },
      { id: 'suez', transitDays: 1, capacity: a.redSeaCapacity },
      { id: 'cape', transitDays: 2 + a.capeExtraDays, capacity: a.capeCapacity },
      { id: 'final', transitDays: 3, capacity: null },
    ],
    // Each day's cargo is split by booking: the Red Sea share, and the rest booked via the Cape.
    shipments: Array.from({ length: a.horizon }, (_, day) => [
      { id: 'r' + day, tonnes: a.shipment * a.redSeaShare / 100, ready: day, route: ['origin', 'bab', 'suez', 'final'] },
      { id: 'c' + day, tonnes: a.shipment * (1 - a.redSeaShare / 100), ready: day, route: ['origin', 'cape', 'final'] },
    ]).flat().filter(s => s.tonnes > 0),
    shock: { leg: 'bab', start: a.shockStart, duration: a.shockDays, retained: a.retainedPct / 100, rampDays: a.rampDays },
  };
  return compare(base, ['origin', 'cape', 'final'],
    { start: a.substituteStart, tonnesPerDay: a.substitutePerDay, maxTonnes: a.substituteMax });
}

/** Assumptions plus model version and input release, for replay. */
export function exported(a: Assumptions, release: string | null) {
  return { model: MODEL_VERSION, release, assumptions: a, note: 'Scenario labels are invented unless a source is listed in the app.' };
}

/** Read an exported file back; unknown keys are ignored and missing ones keep their defaults. */
export function imported(text: string): Assumptions {
  const raw = JSON.parse(text)?.assumptions;
  if (!raw || typeof raw !== 'object') throw new Error('No assumptions in this file');
  const out = { ...defaults };
  for (const { items } of fields) for (const f of items) {
    const v = raw[f.key];
    if (v === null && f.optional) (out as Record<string, number | null>)[f.key] = null;
    else if (typeof v === 'number' && Number.isFinite(v)) (out as Record<string, number | null>)[f.key] = v;
    else if (v !== undefined) throw new Error(`${f.label} is not a number`);
  }
  return out;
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
  { key: 'redSeaShare', label: 'Cargo booked via the Red Sea', max: 100 },
  { key: 'shockDays', label: 'Disruption length', whole: true },
  { key: 'capeExtraDays', label: 'Extra days via the Cape', whole: true },
  { key: 'openingStock', label: 'Usable reserve at start' },
] as const;

/**
 * Low and high values are the central value times (1 - spread) and (1 + spread), clamped to
 * the field's range and rounded to whole days where the field counts days. Each row varies one
 * assumption and keeps the rest central. No probability is attached to the range.
 */
export function sensitivity(a: Assumptions, spreadPct: number, release: string | null = null) {
  const central = ranking(scenarios(a, release));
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
      const all = scenarios({ ...a, [v.key]: value }, release);
      const order = ranking(all);
      rows.push({
        key: v.key, label: v.label, level, value,
        order, changed: !same(order, central),
        unmet: Object.fromEntries(responses.map(r => [r, all[r].cumulativeUnmet])) as Record<Response, number | null>,
        late: Object.fromEntries(responses.map(r => [r, all[r].lateTonnes])) as Record<Response, number>,
      });
    }
  }
  return { central, rows, basis: a.openingStock === null || a.demand === null ? 'late tonnes (shortages hidden)' : 'unmet demand, then late tonnes' };
}
