// Deterministic daily stress test for one commodity at one destination.
// Units: tonnes, tonnes per day and days. Pure: the same input gives the same output.
//
// Named simplifications:
// - A dispatch uses capacity on every leg of its route on the dispatch day.
// - At a bottleneck, each leg grants the same fraction of every request that uses it,
//   and a shipment receives the smallest fraction across its legs. This never exceeds
//   capacity but can leave some capacity unused on a day.
// - Each day: dispatch, then arrivals, then local and substitute supply, then demand.
// - Substitute supply is due at the destination from its start day. The exposed share ships
//   on its own route early enough to arrive on its due day when nothing is disrupted, and
//   competes for capacity; the rest arrives on its due day.
//
// stress-2 adds that exposed share; with none, results equal stress-1.

export const MODEL_VERSION = 'stress-2';

export type Leg = { id: string; transitDays: number; capacity: number | null };
export type Shipment = { id: string; tonnes: number; ready: number; route: string[] };
export type Shock = {
  leg: string; start: number; duration: number;
  retained: number; // share of capacity left during the shock, 0..1
  rampDays: number; // linear return to full capacity after the shock
};
export type Strategy =
  | { kind: 'none' }
  | { kind: 'wait' }
  | { kind: 'divert'; route: string[] }
  | { kind: 'substitute'; start: number; tonnesPerDay: number; maxTonnes: number;
      exposed?: { share: number; route: string[] } }; // share 0..1 shipped via route
export type Scenario = {
  horizon: number;
  openingStock: number | null; // usable reserve; null when unknown
  demand: number | null; // tonnes per day; null when unknown
  localSupply: number; // tonnes per day from outside the modelled routes
  serviceWindow: number; // days of fully met demand that count as normal service
  legs: Leg[];
  shipments: Shipment[];
  shock: Shock | null;
  strategy: Strategy;
  release?: string | null; // input data release, recorded for replay
};

export type Parcel = { shipment: string; tonnes: number; dispatched: number; arrives: number; scheduled: number; route: string[] };
export type Day = {
  day: number; dispatched: number; arrivals: number; supply: number;
  consumed: number | null; unmet: number | null; stock: number | null;
};
export type Result = {
  model: string; release: string | null; settings: Scenario;
  days: Day[]; parcels: Parcel[];
  legUse: Record<string, number[]>;
  delivered: number; inTransit: number; queued: number;
  substituted: number; // substitute tonnes due by the horizon, wherever they are
  lateTonnes: number; medianDelay: number | null;
  firstUnmetDay: number | null; cumulativeUnmet: number | null;
  // First day of a full window of met demand after the first unmet day. Null when demand
  // was never unmet, or when service had not resumed by the horizon (see `interrupted`).
  serviceResumes: number | null;
  interrupted: boolean;
  shortageSuppressed: string | null;
};

const EPS = 1e-9;

function capacity(leg: Leg, day: number, shock: Shock | null): number {
  const full = leg.capacity ?? Infinity;
  if (!shock || shock.leg !== leg.id || day < shock.start) return full;
  const end = shock.start + shock.duration;
  if (day < end) return full * shock.retained;
  if (shock.rampDays > 0 && day < end + shock.rampDays) {
    const share = shock.retained + (1 - shock.retained) * (day - end + 1) / (shock.rampDays + 1);
    return full * share;
  }
  return full;
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Validate before running; returns the first problem or null. */
export function problem(sc: Scenario): string | null {
  const legs = new Map(sc.legs.map(l => [l.id, l]));
  if (!Number.isInteger(sc.horizon) || sc.horizon < 1) return 'Horizon must be a positive whole number of days';
  for (const l of sc.legs) {
    if (!(l.transitDays >= 0) || (l.capacity !== null && !(l.capacity >= 0))) return `Leg ${l.id} has an invalid transit or capacity`;
  }
  const routes = [...sc.shipments.map(s => s.route), ...(sc.strategy.kind === 'divert' ? [sc.strategy.route] : []),
    ...(sc.strategy.kind === 'substitute' && sc.strategy.exposed ? [sc.strategy.exposed.route] : [])];
  for (const r of routes) {
    if (!r.length) return 'A route needs at least one leg';
    for (const id of r) if (!legs.has(id)) return `Unknown leg ${id}`;
    if (new Set(r).size !== r.length) return 'A route lists a leg twice';
  }
  for (const s of sc.shipments) if (!(s.tonnes >= 0) || !Number.isInteger(s.ready)) return `Shipment ${s.id} is invalid`;
  if (sc.shock && !(sc.shock.retained >= 0 && sc.shock.retained <= 1)) return 'Retained capacity must be between 0 and 1';
  if (sc.strategy.kind === 'substitute' && sc.strategy.exposed && !(sc.strategy.exposed.share >= 0 && sc.strategy.exposed.share <= 1)) return 'Exposed substitute share must be between 0 and 1';
  if (sc.openingStock !== null && sc.openingStock < 0) return 'Stock cannot be negative';
  if (sc.demand !== null && sc.demand < 0) return 'Demand cannot be negative';
  return null;
}

export function run(sc: Scenario): Result {
  const bad = problem(sc);
  if (bad) throw new Error(bad);
  const legs = new Map(sc.legs.map(l => [l.id, l]));
  const transit = (route: string[]) => route.reduce((n, id) => n + legs.get(id)!.transitDays, 0);
  const shock = sc.strategy.kind === 'none' ? null : sc.shock;
  const shocked = (route: string[]) => !!shock && route.includes(shock.leg);
  // A shipment is queued once, on one route. Diversion moves it; it is never copied.
  const queue = sc.shipments.map(s => {
    const divert = sc.strategy.kind === 'divert' && shocked(s.route) &&
      s.ready < shock!.start + shock!.duration + shock!.rampDays;
    return { ...s, route: divert ? (sc.strategy as { route: string[] }).route : s.route,
      scheduled: s.ready + transit(s.route), left: s.tonnes };
  });
  const sub = sc.strategy.kind === 'substitute' ? sc.strategy : null;
  // Substitute tonnes due on day d: the daily rate until the total is used.
  const due = (d: number) => !sub || d < sub.start ? 0
    : Math.max(0, Math.min(sub.tonnesPerDay, sub.maxTonnes - sub.tonnesPerDay * (d - sub.start)));
  const share = sub?.exposed?.share ?? 0;
  if (sub?.exposed && share > 0) {
    const T = transit(sub.exposed.route);
    for (let d = sub.start; d < sc.horizon; d++) {
      const tonnes = due(d) * share;
      if (tonnes > EPS) queue.push({ id: 's' + d, tonnes, ready: Math.max(0, d - T), route: sub.exposed.route, scheduled: d, left: tonnes });
    }
  }
  const parcels: Parcel[] = [];
  const legUse: Record<string, number[]> = Object.fromEntries(sc.legs.map(l => [l.id, Array(sc.horizon).fill(0)]));
  const days: Day[] = [];
  const known = sc.openingStock !== null && sc.demand !== null;
  let stock = sc.openingStock ?? 0;

  for (let day = 0; day < sc.horizon; day++) {
    const waiting = queue.filter(s => s.ready <= day && s.left > EPS);
    const requested = new Map<string, number>();
    for (const s of waiting) for (const id of s.route) requested.set(id, (requested.get(id) ?? 0) + s.left);
    const grant = new Map<string, number>();
    for (const [id, want] of requested) grant.set(id, Math.min(1, capacity(legs.get(id)!, day, shock) / want));
    let dispatched = 0;
    for (const s of waiting) {
      const tonnes = s.left * Math.min(...s.route.map(id => grant.get(id)!));
      if (tonnes <= EPS) continue;
      s.left -= tonnes;
      dispatched += tonnes;
      for (const id of s.route) legUse[id][day] += tonnes;
      parcels.push({ shipment: s.id, tonnes, dispatched: day, arrives: day + transit(s.route), scheduled: s.scheduled, route: s.route });
    }
    const arrivals = parcels.filter(p => p.arrives === day).reduce((n, p) => n + p.tonnes, 0);
    const supply = sc.localSupply + due(day) * (1 - share);
    stock += arrivals + supply;
    let consumed: number | null = null, unmet: number | null = null;
    if (sc.demand !== null) {
      consumed = Math.min(sc.demand, stock);
      unmet = sc.demand - consumed;
      stock -= consumed;
    }
    days.push({ day, dispatched, arrivals, supply, consumed, unmet: known ? unmet : null, stock: sc.openingStock === null ? null : stock });
  }

  const delivered = parcels.filter(p => p.arrives < sc.horizon);
  const late = delivered.filter(p => p.arrives > p.scheduled);
  const unmetDays = known ? days.filter(d => d.unmet! > EPS) : [];
  let serviceResumes: number | null = null;
  if (known && unmetDays.length) {
    const from = unmetDays[0].day + 1;
    for (let d = from; d + sc.serviceWindow <= sc.horizon; d++) {
      if (days.slice(d, d + sc.serviceWindow).every(x => x.unmet! <= EPS)) { serviceResumes = d; break; }
    }
  }
  return {
    model: MODEL_VERSION, release: sc.release ?? null, settings: sc, days, parcels, legUse,
    delivered: delivered.reduce((n, p) => n + p.tonnes, 0),
    inTransit: parcels.filter(p => p.arrives >= sc.horizon).reduce((n, p) => n + p.tonnes, 0),
    queued: queue.reduce((n, s) => n + s.left, 0),
    substituted: Array.from({ length: sc.horizon }, (_, d) => due(d)).reduce((n, x) => n + x, 0),
    lateTonnes: late.reduce((n, p) => n + p.tonnes, 0),
    medianDelay: median(delivered.map(p => p.arrives - p.scheduled)),
    firstUnmetDay: known ? unmetDays[0]?.day ?? null : null,
    cumulativeUnmet: known ? days.reduce((n, d) => n + d.unmet!, 0) : null,
    serviceResumes,
    interrupted: unmetDays.length > 0,
    shortageSuppressed: known ? null : sc.openingStock === null ? 'Stock unknown' : 'Demand unknown',
  };
}

/** The same scenario under no shock, waiting, diversion and a constrained substitute. */
export function compare(base: Omit<Scenario, 'strategy'>, divert: string[], substitute: Omit<Extract<Strategy, { kind: 'substitute' }>, 'kind'>) {
  return {
    none: run({ ...base, strategy: { kind: 'none' } }),
    wait: run({ ...base, strategy: { kind: 'wait' } }),
    divert: run({ ...base, strategy: { kind: 'divert', route: divert } }),
    substitute: run({ ...base, strategy: { kind: 'substitute', ...substitute } }),
  };
}

/** Daily rows summed to weeks for display; stock is the closing value. */
export function weekly(days: Day[]) {
  const out = [];
  for (let i = 0; i < days.length; i += 7) {
    const w = days.slice(i, i + 7);
    const sum = (k: 'arrivals' | 'unmet') => w.some(d => d[k] === null) ? null : w.reduce((n, d) => n + (d[k] ?? 0), 0);
    out.push({ week: i / 7 + 1, arrivals: sum('arrivals'), unmet: sum('unmet'), stock: w.at(-1)!.stock });
  }
  return out;
}
