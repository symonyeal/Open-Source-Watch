'use client';

// Bottom strip: the window chips, daily story counts for the past 14 days (a bar
// selects that day; again clears it), and the sentence that says what is shown.
import { daily } from '@/lib/events';
import { WINDOWS } from '@/lib/view';
import { useMonitor } from './data';

const D = 14;

export default function Timeline() {
  const { events, shown, t1, window, setWindow, day, setDay } = useMonitor();
  const bars = daily(events, t1, D);
  const top = Math.max(1, ...bars.map(b => b.n));
  const fmt = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
      <div role="group" aria-label="Time window" className="flex gap-1">
        {WINDOWS.map(h => (
          <button key={h} onClick={() => { setDay(''); setWindow(h); }} aria-pressed={!day && window === h}
            className={`px-2 py-0.5 rounded border ${!day && window === h ? 'border-[var(--cyan)] text-[var(--cyan)]' : 'border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>
            {h < 168 ? `${h} h` : '7 d'}
          </button>
        ))}
      </div>
      <div role="group" aria-label={`Stories per day, past ${D} days`} className="flex items-end gap-[2px] h-6">
        {bars.map(b => (
          <button key={b.day} onClick={() => setDay(day === b.day ? '' : b.day)} aria-pressed={day === b.day}
            title={`${b.day}: ${b.n} stories`} aria-label={`${b.day}, ${b.n} stories`}
            className="w-2.5 h-full flex items-end focus-visible:outline focus-visible:outline-1 focus-visible:outline-[var(--cyan)]">
            <span className="w-full rounded-sm" style={{
              height: `${Math.max(8, (100 * b.n) / top)}%`,
              background: day === b.day ? 'var(--cyan)' : b.n ? 'var(--blue)' : 'var(--border-color)',
              opacity: day && day !== b.day ? 0.4 : 1,
            }} />
          </button>
        ))}
      </div>
      <span className="text-[var(--text-secondary)]">
        Showing {shown.length} {shown.length === 1 ? 'story' : 'stories'} {day ? `on ${day}` : `from ${fmt(t1 - window * 3600e3)} to ${fmt(t1)} UTC`}
      </span>
    </div>
  );
}
