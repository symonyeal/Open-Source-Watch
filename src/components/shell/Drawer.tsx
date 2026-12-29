'use client';

// The analytics drawer: every detail table of the region in one place, beside the
// map. Wide mode gives the long tables (Energy & trade, Signals, Sources) room;
// on narrow screens the drawer sits below the map.
import { useRef } from 'react';
import dynamic from 'next/dynamic';
import AlertsPanel from '@/components/panels/AlertsPanel';
import FlightsPanel from '@/components/panels/FlightsPanel';
import NavalPanel from '@/components/panels/NavalPanel';
import SatellitePanel from '@/components/panels/SatellitePanel';
import NewsFeed from '@/components/panels/NewsFeed';
import TelegramPanel from '@/components/panels/TelegramPanel';
import { TABS, type Tab } from '@/lib/view';
import EventList from './EventList';
import Sources from './Sources';
import { useMonitor } from './data';
import { useConflict } from '@/lib/conflicts/context';

const ContextBoard = dynamic(() => import('@/components/panels/ContextBoard'), { ssr: false });
const SignalsBoard = dynamic(() => import('@/components/panels/SignalsBoard'), { ssr: false });

const PANEL: Record<string, React.ComponentType> = { alerts: AlertsPanel, air: FlightsPanel, naval: NavalPanel, fires: SatellitePanel };

function Sensors() {
  const { sensors } = useMonitor();
  const notes = useConflict().config.client.layerNotes ?? {};
  const live = sensors.filter(s => s.n === null || s.n > 0);
  const empty = sensors.filter(s => s.n === 0);
  return (
    <div className="h-full overflow-y-auto p-2 space-y-2">
      {!!empty.length && (
        <div className="flex flex-wrap gap-1" aria-label="Sensors with nothing to show">
          {empty.map(s => <span key={s.id} className="px-2 py-0.5 rounded border border-[var(--border-color)] text-[11px] text-[var(--text-secondary)]">{s.label}: {s.empty}</span>)}
        </div>
      )}
      {sensors.filter(s => notes[s.id]).map(s => <p key={s.id} className="text-[11px] text-[var(--amber)]">{s.label}: {notes[s.id]}</p>)}
      {live.map(s => { const P = PANEL[s.id]; return <div key={s.id} className="h-72"><P /></div>; })}
    </div>
  );
}

function Reports() {
  return (
    <div className="h-full flex flex-col gap-2 p-2 overflow-y-auto">
      <p className="text-[11px] text-[var(--text-secondary)]">Reports are leads and competing accounts. Repeated coverage is not independent confirmation; Telegram channels are unverified.</p>
      <div className="h-96 shrink-0"><NewsFeed /></div>
      <div className="h-96 shrink-0"><TelegramPanel /></div>
    </div>
  );
}

export default function Drawer({ tab, setTab, wide, setWide, close, inspect, cutoff }: {
  tab: Tab; setTab: (t: Tab) => void; wide: boolean; setWide: (w: boolean) => void; close: () => void;
  inspect: (code?: string) => void; cutoff: string;
}) {
  const keys = Object.keys(TABS) as Tab[];
  const list = useRef<HTMLDivElement>(null);
  // Arrow keys move between tabs (WAI-ARIA tabs pattern).
  const onKey = (e: React.KeyboardEvent) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    const next = keys[(keys.indexOf(tab) + d + keys.length) % keys.length];
    setTab(next);
    list.current?.querySelector<HTMLButtonElement>(`[data-tab="${next}"]`)?.focus();
  };
  return (
    <aside aria-label="Analytics" className="flex flex-col min-h-0 h-full bg-[var(--bg-secondary)] border-l border-[var(--border-color)]">
      <div className="flex items-center border-b border-[var(--border-color)]">
        <div ref={list} role="tablist" aria-label="Analytics tables" onKeyDown={onKey} className="flex flex-1 overflow-x-auto">
          {keys.map(k => (
            <button key={k} role="tab" data-tab={k} aria-selected={tab === k} tabIndex={tab === k ? 0 : -1} onClick={() => setTab(k)}
              className={`shrink-0 px-3 py-2 text-[11px] border-b-2 ${tab === k ? 'border-[var(--cyan)] text-[var(--cyan)]' : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>
              {TABS[k]}
            </button>
          ))}
        </div>
        <button onClick={() => setWide(!wide)} className="hidden lg:block px-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]" title={wide ? 'Narrow the drawer' : 'Widen the drawer'} aria-label={wide ? 'Narrow the drawer' : 'Widen the drawer'}>{wide ? '⇥' : '⇤'}</button>
        <button onClick={close} className="hidden lg:block px-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]" title="Close the drawer" aria-label="Close the drawer">✕</button>
      </div>
      <div role="tabpanel" aria-label={TABS[tab]} className={`flex-1 min-h-0 ${tab === 'energy' || tab === 'signals' ? 'overflow-auto p-2' : ''}`}>
        {tab === 'events' ? <EventList />
          : tab === 'reports' ? <Reports />
          : tab === 'sensors' ? <Sensors />
          : tab === 'signals' ? <SignalsBoard inspect={() => inspect()} />
          : tab === 'energy' ? <ContextBoard cutoff={cutoff} onInspect={code => inspect(code)} />
          : <Sources />}
      </div>
    </aside>
  );
}
