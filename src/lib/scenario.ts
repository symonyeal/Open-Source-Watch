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
  redSeaCapacity: number; capeCapacity: number; capeExtraDays: number;
  shockStart: number; shockDays: number; retainedPct: number; rampDays: number;
  substituteStart: number; substitutePerDay: number; substituteMax: number; serviceWindow: number;
};

export const defaults: Assumptions = {
  horizon: 60, openingStock: 300, demand: 20, shipment: 20,
  redSeaCapacity: 40, capeCapacity: 25, capeExtraDays: 10,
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
    shipments: Array.from({ length: a.horizon }, (_, day) =>
      ({ id: 's' + day, tonnes: a.shipment, ready: day, route: ['origin', 'bab', 'suez', 'final'] })),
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
