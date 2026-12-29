'use client';

// One owner for the monitor's shared state: the event list (merged once from three
// routes), the sensor counts that decide which layers are empty, the window and
// selected day, and the selected story. Map, drawer, timeline and KPI strip read
// it, so they always agree on what is shown.
import { createContext, useContext, useMemo, useState } from 'react';
import { useConflictFeed } from '@/lib/hooks';
import { merge, within, type Event } from '@/lib/events';
import { refTime } from '@/lib/snapshot';
import type { AlertData, FlightData, NavalData, RegionalData, StrikeEvent } from '@/lib/types/api';
import type { ConflictEvent } from '@/types';
import type { Health } from '@/lib/health';

export interface Source { id: string; reliability: string; owner: string; health: Health; last_status: string | null; last_run: string | null; url: string }
interface Fires { total: number; highIntensity: number; events: unknown[] }

export interface Sensor { id: string; label: string; n: number | null; empty: string }

interface Monitor {
  events: Event[];          // every merged story
  shown: Event[];           // in the window (or on the selected day)
  loading: boolean;
  t1: number;               // window end: snapshot time or now
  window: number; setWindow: (h: number) => void;
  day: string; setDay: (d: string) => void;
  selected: string; select: (key: string) => void;
  sensors: Sensor[];
  sources: Source[] | null;
}

const Ctx = createContext<Monitor | null>(null);

export function useMonitor(): Monitor {
  const m = useContext(Ctx);
  if (!m) throw new Error('useMonitor outside MonitorProvider');
  return m;
}

export function MonitorProvider({ window, setWindow, day, setDay, children }: {
  window: number; setWindow: (h: number) => void; day: string; setDay: (d: string) => void; children: React.ReactNode;
}) {
  const strikes = useConflictFeed<StrikeEvent[]>('/api/strikes', 120000);
  const conflicts = useConflictFeed<ConflictEvent[]>('/api/conflicts', 180000);
  const regional = useConflictFeed<RegionalData>('/api/regional-alerts', 60000);
  const { data: flights } = useConflictFeed<FlightData>('/api/flights', 180000);
  const { data: ships } = useConflictFeed<NavalData>('/api/ships', 300000);
  const { data: fires } = useConflictFeed<Fires>('/api/fires', 600000);
  const { data: alerts } = useConflictFeed<AlertData>('/api/alerts', 15000);
  const { data: sources } = useConflictFeed<Source[]>('/api/sources', 60000);
  const [selected, select] = useState('');
  const t1 = refTime();

  const events = useMemo(
    () => merge(strikes.data ?? [], conflicts.data ?? [], regional.data?.alerts ?? []),
    [strikes.data, conflicts.data, regional.data],
  );
  const shown = useMemo(() => day
    ? events.filter(e => new Date(e.t).toISOString().slice(0, 10) === day)
    : within(events, t1, window), [events, t1, window, day]);

  // A sensor with nothing to show becomes a chip with its reason, not a full panel.
  const sensors: Sensor[] = [
    { id: 'alerts', label: 'Alerts', n: alerts ? alerts.activeCount : null,
      empty: alerts?.status === 'UNAVAILABLE' ? 'no public alert feed' : alerts?.status === 'UNKNOWN' ? 'status unknown' : 'none active' },
    { id: 'air', label: 'Military air', n: flights ? flights.military : null, empty: 'none seen on ADS-B' },
    { id: 'naval', label: 'Naval', n: ships ? ships.ships.length : null, empty: ships?.note ? 'no dated positions' : 'none' },
    { id: 'fires', label: 'Thermal', n: fires ? fires.total : null, empty: 'no detections' },
  ];

  const value: Monitor = {
    events, shown, loading: strikes.loading || conflicts.loading || regional.loading, t1,
    window, setWindow, day, setDay, selected, select, sensors, sources,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
