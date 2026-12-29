// Reader words for a source's collection state. The engine reports
// ok | stale | failed | unknown (cycle::health); "unknown" means no run in the
// look-back horizon, which on a snapshot is "not collected", not a fault.
// A provider notice (src/lib/notices.ts) marks a known pause.

export type Health = 'ok' | 'stale' | 'failed' | 'unknown';
export type Status = 'ok' | 'stale' | 'failed' | 'not collected' | 'provider paused';

export const STATUS_COLOR: Record<Status, string> = {
  ok: 'var(--green)', stale: 'var(--amber)', failed: 'var(--red)',
  'not collected': 'var(--text-secondary)', 'provider paused': 'var(--purple)',
};

export function status(h: Health, paused = false): Status {
  if (paused && h !== 'ok') return 'provider paused';
  return h === 'unknown' ? 'not collected' : h;
}

/** Count per status, in a fixed order, omitting zeros. */
export function tally(S: Status[]): [Status, number][] {
  const order: Status[] = ['ok', 'stale', 'failed', 'provider paused', 'not collected'];
  return order.map(s => [s, S.filter(x => x === s).length] as [Status, number]).filter(([, n]) => n > 0);
}
