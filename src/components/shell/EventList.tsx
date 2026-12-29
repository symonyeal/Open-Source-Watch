'use client';

// Drawer tab "Events": each story once, newest first, with its tags, place and
// outlets. Focus or hover selects the story, which the map highlights.
import { timeAgo, useTick } from '@/lib/hooks';
import { tagStyle } from '@/lib/tags';
import { useMonitor } from './data';

const SEVERITY: Record<string, string> = { critical: 'var(--red)', high: '#ff6600', medium: 'var(--amber)', low: 'var(--text-secondary)' };

export default function EventList() {
  const { shown, events, loading, window, day, selected, select } = useMonitor();
  useTick(30000);
  if (loading && !events.length) return <div className="p-3 space-y-2">{[0, 1, 2, 3].map(i => <div key={i} className="loading-shimmer h-12 rounded" />)}</div>;

  // Tag counts lead, as a compact index of what the window holds.
  const counts = new Map<string, number>();
  for (const e of shown) counts.set(e.tags[0], (counts.get(e.tags[0]) ?? 0) + 1);

  return (
    <div className="flex flex-col min-h-0 h-full">
      <div className="flex flex-wrap gap-x-3 gap-y-1 px-3 py-2 border-b border-[var(--border-color)] text-[11px]">
        <span className="text-[var(--text-secondary)]">{shown.length} of {events.length} stories {day ? `on ${day}` : `in the past ${window} h`}</span>
        {[...counts].map(([t, n]) => <span key={t} style={{ color: tagStyle(t).color }}>{tagStyle(t).icon} {t.toLowerCase()} {n}</span>)}
      </div>
      {!shown.length ? (
        <p className="p-4 text-xs text-[var(--text-secondary)]">
          No stories {day ? 'on this day' : 'in this window'}. {events.length ? 'Widen the window below.' : 'The news searches returned nothing for this snapshot.'}
        </p>
      ) : (
        <ol className="flex-1 overflow-y-auto" aria-label="Events">
          {shown.map(e => (
            <li key={e.key}>
              <a href={e.url || undefined} target="_blank" rel="noopener noreferrer"
                onMouseEnter={() => select(e.key)} onFocus={() => select(e.key)}
                aria-current={selected === e.key ? 'true' : undefined}
                className={`block px-3 py-2 border-b border-[var(--border-color)] hover:bg-[rgba(0,212,255,0.05)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--cyan)] ${selected === e.key ? 'bg-[rgba(0,212,255,0.08)]' : ''}`}>
                <div className="flex items-center gap-2 text-[10px]">
                  {e.tags.map(t => <span key={t} style={{ color: tagStyle(t).color }}>{tagStyle(t).icon} {t.toLowerCase()}</span>)}
                  {e.severity && <span style={{ color: SEVERITY[e.severity] }}>{e.severity}</span>}
                  <span className="ml-auto num text-[var(--text-secondary)]" title={new Date(e.t).toISOString()}>{timeAgo(new Date(e.t))}</span>
                </div>
                <div className="mt-0.5 text-[13px] leading-snug text-[var(--text-primary)]">{e.title}</div>
                <div className="mt-0.5 text-[10px] text-[var(--text-secondary)]">
                  {[e.place, e.sources.join(', ')].filter(Boolean).join(' · ')}
                  {e.sources.length > 1 && <span> · {e.sources.length} outlets (not independent confirmation)</span>}
                </div>
              </a>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
