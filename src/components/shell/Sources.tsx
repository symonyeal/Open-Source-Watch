'use client';

// Collection state of the region's sources: a one-line tally for the footer and
// the full table for the drawer's Sources tab. Grades come from region.toml.
import { status, tally, STATUS_COLOR, type Status } from '@/lib/health';
import { inEffect, noticesFor } from '@/lib/notices';
import { useMonitor, type Source } from './data';

const word = (s: Source, t: number): Status => status(s.health, noticesFor(s.id).some(n => inEffect(n, t)));

export function SourceTally({ onOpen }: { onOpen: () => void }) {
  const { sources, t1 } = useMonitor();
  if (!sources?.length) return null;
  return (
    <button onClick={onOpen} className="flex items-center gap-2 hover:underline" title="Open the Sources tab">
      <span>Sources</span>
      {tally(sources.map(s => word(s, t1))).map(([s, n]) => <span key={s} className="num" style={{ color: STATUS_COLOR[s] }}>{n} {s}</span>)}
      <span className="num">of {sources.length}</span>
    </button>
  );
}

export default function Sources() {
  const { sources, t1 } = useMonitor();
  if (!sources) return <p className="p-4 text-xs text-[var(--text-secondary)]">No source table: the engine did not answer.</p>;
  const rank: Record<Status, number> = { failed: 0, stale: 1, 'provider paused': 2, 'not collected': 3, ok: 4 };
  const rows = [...sources].sort((a, b) => rank[word(a, t1)] - rank[word(b, t1)] || a.id.localeCompare(b.id));
  return (
    <div className="h-full overflow-auto">
      <p className="px-3 py-2 text-[11px] text-[var(--text-secondary)] border-b border-[var(--border-color)]">
        Stale: the last run is older than the source’s polling interval at snapshot time. Not collected: no run in the look-back window. Grades A–F are set per source in the region file.
      </p>
      {[...new Map(rows.flatMap(s => noticesFor(s.id)).map(n => [n.url, n])).values()].map(n =>
        <p key={n.url} role="note" className="px-3 py-2 text-[11px] text-[var(--purple)] border-b border-[var(--border-color)]">
          {n.text} <a href={n.url} className="underline">{n.provider}</a>, read {n.read}. Marked † below.
        </p>)}
      <table className="w-full text-[11px]">
        <thead className="sticky top-0 bg-[var(--bg-panel-header)] text-[var(--text-secondary)] text-left">
          <tr><th className="px-3 py-1 font-normal">Source</th><th className="px-1 font-normal">Grade</th><th className="px-1 font-normal">Status</th><th className="px-3 font-normal">Last run</th></tr>
        </thead>
        <tbody>
          {rows.map(s => {
            const w = word(s, t1);
            const notes = noticesFor(s.id);
            return (
              <tr key={s.id} className="border-t border-[var(--border-color)] align-top">
                <td className="px-3 py-1">
                  <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-[var(--text-primary)] hover:underline break-all">{s.id}</a>
                  {notes.length > 0 && <span className="text-[var(--purple)]" title={notes.map(n => n.text).join(' ')}> †</span>}
                  {s.last_status && w !== 'ok' && <div className="text-[11px] text-[var(--text-secondary)]">{s.last_status}</div>}
                </td>
                <td className="px-1 py-1 num">{s.reliability}</td>
                <td className="px-1 py-1 whitespace-nowrap" style={{ color: STATUS_COLOR[w] }}>{w}</td>
                <td className="px-3 py-1 num whitespace-nowrap text-[var(--text-secondary)]">{s.last_run ? s.last_run.slice(0, 16).replace('T', ' ') : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
