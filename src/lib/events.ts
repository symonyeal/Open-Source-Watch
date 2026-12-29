// One event list for the monitor. The strikes, conflicts and regional-alerts
// routes search overlapping news, so one story used to appear in three panels.
// merge() keeps each story once, with the union of its tags and sources.
//
// INPUT  strikes   : /api/strikes rows       (category, severity, country)
//        conflicts : /api/conflicts rows     (type, location)
//        regional  : /api/regional-alerts    (country, severity)
// OUTPUT Event[], newest first; t is epoch ms, NaN dates dropped.

export type Severity = 'critical' | 'high' | 'medium' | 'low';

export interface Event {
  key: string;        // normalised title, the identity of a story
  title: string;
  t: number;          // publication time, epoch ms
  url: string;
  sources: string[];  // outlets that carried it
  tags: string[];     // STRIKE, MISSILE, DRONE, REPORT, ... in first-seen order
  place: string;      // country or location named by the route, '' if none
  severity: Severity | null;
}

interface Strike { date: string; category: string; severity: Severity; title: string; source: string; url: string; country: string }
interface Conflict { date: string; type: string; location: string; description: string; source: string; url?: string }
interface Country { name: string; events: { title: string; source: string; time: string; url: string; severity: Severity }[] }

const RANK: Record<Severity, number> = { critical: 3, high: 2, medium: 1, low: 0 };

/** Lower case, letters and digits only, first 60 characters: outlets differ in quotes and dashes. */
export function storyKey(title: string): string {
  return title.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 60);
}

export function merge(strikes: Strike[] = [], conflicts: Conflict[] = [], regional: Country[] = []): Event[] {
  const rows = [
    ...strikes.map(s => ({ title: s.title, date: s.date, url: s.url, source: s.source, tag: s.category, place: s.country, severity: s.severity })),
    ...conflicts.map(c => ({ title: c.description, date: c.date, url: c.url ?? '', source: c.source, tag: c.type, place: c.location, severity: null })),
    ...regional.flatMap(c => c.events.map(e => ({ title: e.title, date: e.time, url: e.url, source: e.source, tag: 'REPORT', place: c.name, severity: e.severity }))),
  ];
  const out = new Map<string, Event>();
  for (const r of rows) {
    const t = Date.parse(r.date);
    const key = storyKey(r.title);
    if (Number.isNaN(t) || !key) continue;
    const e = out.get(key);
    if (!e) {
      out.set(key, { key, title: r.title, t, url: r.url, sources: [r.source], tags: [r.tag], place: r.place, severity: r.severity });
      continue;
    }
    if (!e.sources.includes(r.source)) e.sources.push(r.source);
    if (!e.tags.includes(r.tag)) e.tags.push(r.tag);
    if (!e.url) e.url = r.url;
    if (!e.place) e.place = r.place;
    e.t = Math.min(e.t, t);
    if (r.severity && (!e.severity || RANK[r.severity] > RANK[e.severity])) e.severity = r.severity;
  }
  // A specific tag says more than REPORT, so it leads.
  for (const e of out.values()) e.tags.sort((a, b) => Number(a === 'REPORT') - Number(b === 'REPORT'));
  return [...out.values()].sort((a, b) => b.t - a.t);
}

/** Events in the window (t0, t1]. */
export function within(E: Event[], t1: number, hours: number): Event[] {
  const t0 = t1 - hours * 3600e3;
  return E.filter(e => e.t > t0 && e.t <= t1);
}

/** Counts per UTC day for the d days ending at t1 (oldest first). */
export function daily(E: Event[], t1: number, d: number): { day: string; n: number }[] {
  const end = Date.UTC(new Date(t1).getUTCFullYear(), new Date(t1).getUTCMonth(), new Date(t1).getUTCDate());
  const days = Array.from({ length: d }, (_, i) => new Date(end - (d - 1 - i) * 86400e3).toISOString().slice(0, 10));
  const n = new Map(days.map(x => [x, 0]));
  for (const e of E) {
    const x = new Date(e.t).toISOString().slice(0, 10);
    if (n.has(x)) n.set(x, n.get(x)! + 1);
  }
  return days.map(day => ({ day, n: n.get(day)! }));
}
