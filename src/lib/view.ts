// Page state carried in the URL, so every view can be bookmarked and shared.
// ?region=<key>&view=monitor|corridors|stress&tab=<drawer tab>&window=<hours>&day=<YYYY-MM-DD>
// Before the shell (2026-12-29) Energy & trade, Disruption signals and Supporting
// reports were views (view=context|signals|reports); they are now drawer tabs of
// the monitor, and those links resolve there.

export const VIEWS = { monitor: 'Monitor', corridors: 'Shipping corridors', stress: 'Stress test' } as const;
export const TABS = {
  events: 'Events', reports: 'Reports', sensors: 'Sensors', signals: 'Signals', energy: 'Energy', sources: 'Sources',
} as const;
export const WINDOWS = [24, 72, 168] as const;

export type View = keyof typeof VIEWS;
export type Tab = keyof typeof TABS;
export interface PageState { view: View; tab: Tab; window: number; day: string; place: string; asOf: string }

const LEGACY: Record<string, Tab> = { context: 'energy', signals: 'signals', reports: 'reports' };

export function parse(search: string): PageState {
  const q = new URLSearchParams(search);
  const v = q.get('view') ?? '';
  const t = q.get('tab') ?? '';
  const w = Number(q.get('window'));
  const day = q.get('day') ?? '';
  return {
    view: Object.hasOwn(VIEWS, v) ? v as View : 'monitor',
    tab: Object.hasOwn(TABS, t) ? t as Tab : LEGACY[v] ?? 'events',
    window: (WINDOWS as readonly number[]).includes(w) ? w : 72,
    day: /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : '',
    place: q.get('place') ?? '',
    asOf: q.get('as_of') ?? '',
  };
}

/** Write s into the query of url, leaving other parameters (region) alone; defaults are omitted. */
export function write(url: URL, s: PageState): URL {
  const p = url.searchParams;
  const put = (k: string, v: string, d: string) => (v && v !== d ? p.set(k, v) : p.delete(k));
  put('view', s.view, 'monitor');
  put('tab', s.tab, 'events');
  put('window', String(s.window), '72');
  put('day', s.day, '');
  put('place', s.place, '');
  return url;
}
