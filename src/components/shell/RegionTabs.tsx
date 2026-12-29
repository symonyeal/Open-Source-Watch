'use client';

// Region switch: tabs on wide screens, a menu on narrow ones. Replaces the
// upstream two-theater toggle; regions come from regions/*/region.toml.
import { useConflict } from '@/lib/conflicts/context';
import { CONFLICT_KEYS, CONFLICTS } from '@/lib/conflicts';

export default function RegionTabs() {
  const { key, setConflict } = useConflict();
  return (
    <>
      <nav aria-label="Region" className="hidden md:flex gap-1 overflow-x-auto">
        {CONFLICT_KEYS.map(k => (
          <button key={k} onClick={() => setConflict(k)} aria-pressed={key === k}
            className={`shrink-0 px-2.5 py-1 rounded text-[11px] tracking-wide border ${key === k ? 'border-[var(--cyan)] text-[var(--cyan)] bg-[rgba(0,212,255,0.08)]' : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>
            {CONFLICTS[k].label}
          </button>
        ))}
      </nav>
      <label className="md:hidden flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
        Region
        <select value={key} onChange={e => setConflict(e.target.value)}
          className="min-h-9 px-2 rounded border border-[var(--border-color)] bg-[var(--bg-secondary)] text-[var(--cyan)]">
          {CONFLICT_KEYS.map(k => <option key={k} value={k}>{CONFLICTS[k].label}</option>)}
        </select>
      </label>
    </>
  );
}
