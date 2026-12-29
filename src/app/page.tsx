'use client';

// One shell for every view: header (title, freshness, view switch, region tabs),
// key measures, then the view, then the timeline and source state. The monitor is
// the map with the analytics drawer; Shipping corridors and Stress test keep the
// same header and footer. Page state lives in the URL (src/lib/view.ts).
import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import RegionTabs from '@/components/shell/RegionTabs';
import KpiStrip from '@/components/shell/KpiStrip';
import Drawer from '@/components/shell/Drawer';
import Timeline from '@/components/shell/Timeline';
import { SourceTally } from '@/components/shell/Sources';
import { MonitorProvider } from '@/components/shell/data';
import { SNAPSHOT } from '@/lib/snapshot';
import { useConflict } from '@/lib/conflicts/context';
import { parse, write, VIEWS, type PageState, type Tab, type View } from '@/lib/view';

const ConflictMap = dynamic(() => import('@/components/map/ConflictMap'), {
  ssr: false,
  loading: () => <div className="h-full loading-shimmer" aria-label="Loading theater map" />,
});
const CorridorBoard = dynamic(() => import('@/components/panels/CorridorBoard'), { ssr: false });
const ScenarioPanel = dynamic(() => import('@/components/panels/ScenarioPanel'), { ssr: false });

/** "2 h old" relative to the viewer's clock, and whether it is past the 12 h refresh target. */
function useAge(): [string, boolean] {
  const [age, setAge] = useState('');
  const [stale, setStale] = useState(false);
  useEffect(() => {
    if (!SNAPSHOT) return;
    const tick = () => {
      const h = Math.floor((Date.now() - Date.parse(SNAPSHOT)) / 3600e3);
      setAge(!Number.isFinite(h) || h < 0 ? 'age unknown' : h < 48 ? `${h} h old` : `${Math.floor(h / 24)} days old`);
      setStale(h > 12);
    };
    tick();
    const id = setInterval(tick, 60000);
    return () => clearInterval(id);
  }, []);
  return [age, stale];
}

export default function Dashboard() {
  const { key: region, ready } = useConflict();
  const [s, setS] = useState<PageState>(() => parse(''));
  const [drawer, setDrawer] = useState(true);
  // Wide by default for the tabs whose boards need columns; the toggle overrides.
  const [widened, setWide] = useState<boolean | null>(null);
  const wide = widened ?? (s.tab === 'energy' || s.tab === 'signals');
  const [copied, setCopied] = useState(false);
  const [age, stale] = useAge();

  // eslint-disable-next-line react-hooks/set-state-in-effect -- read the URL after hydration
  useEffect(() => setS(parse(location.search)), []);
  useEffect(() => {
    if (!ready) return;
    const url = write(new URL(location.href), s);
    url.searchParams.set('region', region);
    history.replaceState(history.state, '', url);
  }, [s, region, ready]);

  const set = (p: Partial<PageState>) => setS(x => ({ ...x, ...p }));
  const go = (view: View, place = s.place) => set({ view, place });
  const tab = (t: Tab) => { set({ view: 'monitor', tab: t }); setDrawer(true); };
  const share = async () => {
    try { await navigator.clipboard.writeText(location.href); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* no clipboard */ }
  };

  return (
    <MonitorProvider window={s.window} setWindow={w => set({ window: w })} day={s.day} setDay={d => set({ day: d })}>
      {/* Wide screens fit one screen and scroll inside panels; phones scroll the whole page. */}
      <div className="min-h-screen lg:h-screen flex flex-col lg:overflow-hidden">
        <a href="#evidence" className="sr-only focus:not-sr-only focus:p-3">Skip to evidence</a>
        <header className="shrink-0 border-b border-[var(--border-color)] bg-[var(--bg-secondary)]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 pt-2">
            <h1 className="text-sm font-bold tracking-wide text-[var(--cyan)]">Open-Source-Watch</h1>
            <span className={`text-[11px] px-2 py-0.5 rounded border ${stale ? 'border-[var(--amber)] text-[var(--amber)]' : 'border-[var(--border-color)] text-[var(--text-secondary)]'}`}
              title={stale ? 'Older than the 12 h refresh target' : undefined}>
              {SNAPSHOT ? <>Snapshot <span className="num">{SNAPSHOT.slice(0, 16).replace('T', ' ')}</span> UTC · {age} · not live</> : 'Live engine'}
            </span>
            <nav aria-label="View" className="ml-auto flex gap-1">
              {(Object.keys(VIEWS) as View[]).map(v => (
                <button key={v} onClick={() => go(v)} aria-pressed={s.view === v}
                  className={`px-3 py-1 rounded text-[11px] border ${s.view === v ? 'border-[var(--cyan)] text-[var(--cyan)]' : 'border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>
                  {VIEWS[v]}
                </button>
              ))}
            </nav>
            {s.view === 'monitor' && (
              <button onClick={() => setDrawer(!drawer)} aria-expanded={drawer} className="hidden lg:block px-3 py-1 rounded text-[11px] border border-[var(--border-color)] text-[var(--text-primary)]">
                Analytics {drawer ? '▸' : '◂'}
              </button>
            )}
            <button onClick={share} className="px-3 py-1 rounded text-[11px] border border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]" title="Copy a link to this view">
              {copied ? 'Link copied' : 'Share'}
            </button>
          </div>
          {/* The stress test is a scenario, not a region's data. */}
          {s.view !== 'stress' && <div className="px-2 py-1.5 flex items-center gap-3">
            <RegionTabs />
          </div>}
          {s.view === 'monitor' && <div className="border-t border-[var(--border-color)]"><KpiStrip /></div>}
        </header>

        <main id="evidence" aria-label={VIEWS[s.view]} className="flex-1 lg:min-h-0 lg:overflow-hidden">
          {s.view === 'monitor' ? (
            <div className="flex flex-col lg:flex-row lg:h-full">
              <div className={`h-[60vh] lg:h-full min-w-0 ${drawer && wide ? 'lg:w-[35%]' : 'lg:flex-1'}`}>
                <ConflictMap key={region} className="h-full" />
              </div>
              <div className={`${drawer ? 'lg:block' : 'lg:hidden'} h-[80vh] lg:h-full ${wide ? 'lg:w-[65%]' : 'lg:w-[27rem]'} shrink-0`}>
                <Drawer tab={s.tab} setTab={t => { set({ tab: t }); setWide(null); }} wide={wide} setWide={setWide} close={() => setDrawer(false)}
                  inspect={code => go('corridors', code ?? '')} cutoff={s.asOf} />
              </div>
            </div>
          ) : (
            <div className="lg:h-full lg:overflow-auto p-3">
              {s.view === 'corridors'
                ? <CorridorBoard selection={s.place} onSelect={place => set({ place })} asOf={s.asOf || undefined} />
                : <ScenarioPanel />}
            </div>
          )}
        </main>

        <footer className="shrink-0 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[var(--border-color)] bg-[var(--bg-secondary)] px-3 py-1.5 text-[11px] text-[var(--text-secondary)]">
          {s.view === 'monitor' ? <Timeline /> : <span>{s.view === 'corridors' ? 'Observed crossings; vessel counts are not cargo volume.' : 'Scenario: assumptions you set, not a forecast.'}</span>}
          <span className="ml-auto flex flex-wrap items-center gap-x-4">
            <SourceTally onOpen={() => tab('sources')} />
            {SNAPSHOT && <a href={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/weekly/`} className="text-[var(--cyan)] hover:underline">Weekly summaries</a>}
            <a href="https://github.com/symonyeal/Open-Source-Watch/blob/main/docs/DATA-CONTEXT.md" className="text-[var(--cyan)] hover:underline">Sources &amp; methods</a>
          </span>
        </footer>
      </div>
    </MonitorProvider>
  );
}
