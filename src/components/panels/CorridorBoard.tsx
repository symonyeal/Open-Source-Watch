'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import { useConflictFeed, useDataFeed } from '@/lib/hooks';
import { SNAPSHOT } from '@/lib/snapshot';
import { noticesFor } from '@/lib/notices';
import '../corridor/corridor.css';

const MapView = dynamic(() => import('../corridor/CorridorMap'), { ssr: false });

type Measure = 'value' | 'tanker';
type Week = { end: string; value: number | null; tanker: number | null };
type Series = {
  code: string; name: string; kind: string; unit: string; weeks?: Week[];
  source: string; source_url: string; health: string; fetched_at: string; raw_id: string;
  latest?: { date: string };
  reconstructions?: { start: string; end: string; raw_id: string; fetched_at: string }[];
};
type Props = { selection?: string; onSelect?: (code: string) => void; asOf?: string };

const crossing = ['chokepoint1', 'chokepoint4', 'chokepoint7'];
const names = ['Suez', 'Bab el-Mandeb', 'Cape of Good Hope'];

function shift(end: string, days: number) {
  return new Date(Date.parse(end) + days * 86400000).toISOString().slice(0, 10);
}

function amount(series: Series, day: string, measure: Measure) {
  const week = series.weeks?.find(w => w.end === day);
  return week?.[measure] ?? null;
}

function median(series: Series, end: string, measure: Measure) {
  const values = [7, 14, 21, 28].map(days => amount(series, shift(end, -days), measure))
    .filter((v): v is number => v !== null).sort((a, b) => a - b);
  return values.length === 4 ? (values[1] + values[2]) / 2 : null;
}

// Change against the fixed reference, or null below five vessels where one ship moves the share by over 20%.
function change(series: Series, end: string, base: string, measure: Measure) {
  const now = amount(series, end, measure);
  const then = base < end ? amount(series, base, measure) : null;
  return now === null || then === null || then < 5 ? null : { now, then, pct: 100 * (now - then) / then };
}

function Reference({ current, base }: { current: number | null; base: number | null }) {
  if (base === null) return <td>Gap</td>;
  const delta = current === null ? null : current - base;
  return <td>{base}
    {delta !== null && <small>{delta > 0 ? '+' : ''}{delta}
      {base >= 5 && <span className="block">{(100 * delta / base).toFixed(1)}%</span>}
    </small>}
  </td>;
}

function Timeline({ rows, measure, end, choose }: {
  rows: Series[]; measure: Measure; end: string; choose: (date: string) => void;
}) {
  const dates = Array.from({ length: 12 }, (_, i) => shift(end, (i - 11) * 7));
  const grid = rows.map(row => dates.map(day => amount(row, day, measure)));
  const peak = Math.max(1, ...grid.flat().map(v => v ?? 0));
  return <div className="mt-4">
    <h3>12 weeks ending {end}</h3>
    <p>Same scale across rows · 0 to {peak}. Select a bar to move to that week. × marks a gap.</p>
    {rows.map(({ code, name }, j) => <div key={code} className="mt-2">
      <p>{name}</p>
      <div className="grid grid-cols-12 gap-0.5">
        {grid[j].map((v, i) => {
          const label = name + ' · ' + dates[i] + ' · ' + (v ?? 'gap');
          return <button key={dates[i]} title={label} aria-label={label} onClick={() => choose(dates[i])}
            style={{ height: 54, padding: 0, display: 'flex', alignItems: 'end', justifyContent: 'center' }}>
            {v ? <span style={{ width: '100%', height: 100 * v / peak + '%',
              background: i === 11 ? 'var(--text-accent)' : 'var(--text-secondary)' }} /> : v ?? '×'}
          </button>;
        })}
      </div>
    </div>)}
    <p className="flex justify-between"><span>{dates[0]}</span><span>{end}</span></p>
    <details><summary>Read weekly counts</summary>
      {dates.map((date, i) => <p key={date}>{date} · {rows.map((r,j) => r.name + ' ' + (grid[j][i] ?? 'gap')).join(' · ')}</p>)}
    </details>
  </div>;
}

// Link to the stress test for a corridor, keeping the region and other query values.
function stress(corridor: string) {
  if (typeof window === 'undefined') return '?view=stress&corridor=' + corridor;
  const q = new URLSearchParams(window.location.search);
  q.set('view', 'stress');
  q.set('corridor', corridor);
  q.delete('week');
  return '?' + q;
}

function initialWeek() {
  if (typeof window === 'undefined') return '';
  const date = new URLSearchParams(window.location.search).get('week') ?? '';
  return /^\d{4}-\d\d-\d\d$/.test(date) && new Date(date).getUTCDay() === 0 && shift(date, 0) === date ? date : '';
}

export default function CorridorBoard({ selection, onSelect, asOf }: Props) {
  const cut = asOf && !SNAPSHOT ? '?as_of=' + encodeURIComponent(asOf) : '';
  // Regional ports come with the region's context; crossing history is global and fetched once.
  const regional = useConflictFeed<{ series: Series[] }>('/api/context' + cut, 300000);
  const shared = useDataFeed<{ series: Series[] }>('/api/corridors' + cut, 300000);
  const loading = regional.loading || shared.loading;
  const error = regional.error || shared.error;
  const data = regional.data && shared.data ? { series: [
    ...shared.data.series, ...regional.data.series.filter(s => s.kind === 'port')] } : null;
  const [measure, setMeasure] = useState<Measure>('value');
  const [requested, setRequested] = useState(initialWeek);
  const [frozen, setFrozen] = useState('2023-10-01');
  if (!data) return loading ? <p role="status">Reading stored shipping observations…</p> : <p role="status">
    Shipping observations unavailable{error ? ' (' + error + ')' : ''}.{' '}
    <button className="underline" onClick={() => { regional.refetch(); shared.refetch(); }}>Try again</button></p>;
  const all = data.series.filter(s => s.kind === 'port' || s.kind === 'chokepoint');
  if (!all.some(s => s.weeks?.length)) return <p role="status">This release has no weekly traffic. See Energy &amp; trade for recorded series.</p>;
  const selected = all.find(row => row.code === selection);
  const index = crossing.indexOf(selected?.code ?? crossing[0]);
  const redSea = index >= 0;
  const rows = redSea ? crossing.map(code => all.find(row => row.code === code)).filter((s): s is Series => !!s) : [selected!];
  const current = selected ?? rows[0];
  if (!current) return <p>Red Sea crossings unavailable in this release.</p>;
  const days = [...new Set(rows.flatMap(s => s.weeks?.map(w => w.end) ?? []))].sort().reverse();
  const available = rows.filter(s => s.weeks?.some(w => w[measure] != null));
  const latest = available.length ? days.find(day => available.every(s => amount(s, day, measure) !== null)) : undefined;
  const end = requested || latest || days[0];
  if (!end) return <p>No weekly records for {current.name}.</p>;
  const choose = (date: string) => {
    setRequested(date);
    const url = new URL(window.location.href);
    if (date) url.searchParams.set('week', date);
    else url.searchParams.delete('week');
    window.history.replaceState(window.history.state, '', url);
  };
  const year = shift(end, -364);
  // Largest change against the fixed reference first; rows without a comparable count last.
  const moved = rows.map(s => ({ s, c: change(s, end, frozen, measure) }))
    .sort((a, b) => Math.abs(b.c?.pct ?? -1) - Math.abs(a.c?.pct ?? -1));
  const ranked = moved.map(m => m.s);
  const units = current.kind === 'port' ? 'port calls' : 'transits';
  return <section className="corridor" aria-label="Shipping comparison">
    <h3>Observed · {redSea ? 'Red Sea and Cape routes' : current.name}</h3>
    {noticesFor('context:PortWatch').map(n => <p key={n.url} role="note">
      {n.provider} notice, read {n.read}: {n.text} <a href={n.url}>Source</a></p>)}
    {error && <p role="alert">Refresh failed. Showing the last response.</p>}
    {moved.some(m => m.c) && <p className="corridor-finding" aria-live="polite">
      Week ending {end} against {frozen}: {moved.filter(m => m.c).map(({ s, c }) =>
        `${s.name} ${c!.pct > 0 ? '+' : ''}${c!.pct.toFixed(0)}% (${c!.then} to ${c!.now})`).join(' · ')}.
      Largest change first.
    </p>}
    <div className="flex flex-wrap gap-3 my-3 items-end">
      <label>Crossing or port
        <select value={current.code} onChange={e => onSelect?.(e.target.value)}>
          {all.map(s => <option key={s.code} value={s.code}>{s.name}</option>)}
        </select>
      </label>
      <label>Vessels
        <select value={measure} onChange={e => setMeasure(e.target.value as Measure)}>
          <option value="value">All vessels</option><option value="tanker">Tankers only</option>
        </select>
      </label>
      <label>Week ending Sunday
        <select value={end} onChange={e => choose(e.target.value)}>
          {[...new Set([end, ...days])].map(d => <option key={d}>{d}</option>)}
        </select>
      </label>
      <label>Fixed reference week (pre-crisis default)
        <select value={frozen} onChange={e => setFrozen(e.target.value)}>
          {[...new Set([frozen, ...days.filter(day => day < end)])].map(d => <option key={d}>{d}</option>)}
        </select>
      </label>
    </div>
    <div className="flex flex-wrap gap-2">
      <button onClick={() => choose('')}>Latest shared week</button>
      {redSea && <>
        <button onClick={() => choose('2023-11-12')}>Before disruption</button>
        <button onClick={() => choose('2024-01-14')}>January diversion</button>
      </>}
      <button onClick={() => choose(shift(end, -7))} disabled={end <= days.at(-1)!}>Previous week</button>
      <button onClick={() => choose(shift(end, 7))} disabled={end >= days[0]}>Next week</button>
    </div>
    <div className="corridor-body">
      <div>
        <h3>{shift(end, -6)} – {end} · weekly {units}</h3>
        <p>{latest ? 'Latest complete week across available rows ends ' + latest : 'No common complete week'}.
          Each count requires seven daily observations.</p>
        {redSea && crossing.map((code, i) => !available.some(s => s.code === code) &&
          <p key={code}>{names[i]} unavailable. Diversion cannot be confirmed from these counts.</p>)}
        <table className="corridor-table">
          <thead><tr><th scope="col">Location</th><td>Week</td><td>Median</td><td>364d ago</td><td>Fixed</td></tr></thead>
          <tbody>{ranked.map(s => {
            const value = amount(s, end, measure);
            return <tr key={s.code}>
              <th scope="row"><button aria-pressed={current.code === s.code} onClick={() => onSelect?.(s.code)}>{s.name}</button></th>
              <td>{value ?? 'Gap'}</td>
              <Reference current={value} base={median(s, end, measure)} />
              <Reference current={value} base={amount(s, year, measure)} />
              <Reference current={value} base={frozen < end ? amount(s, frozen, measure) : null} />
            </tr>;
          })}</tbody>
        </table>
        <p>Each reference shows its count and the change since then. Below five, only the absolute change is shown.
          Median of four weeks from {shift(end, -34)} to {shift(end, -7)} · Prior year ends {year}.</p>
        {frozen >= end && <p>Choose a fixed reference before the selected week.</p>}
        <Timeline rows={ranked} measure={measure} end={end} choose={choose} />
      </div>

      <aside className="space-y-3">
        {redSea && <>
          {end >= '2024-01-05' && <p>
            <a href="https://www.maersk.com/news/articles/2023/12/15/maersk-operations-through-red-sea-gulf-of-aden">
              Maersk notice · 5 Jan 2024 · update 07</a><br />
            Maersk said all its vessels due to transit the Red Sea or Gulf of Aden would go around the Cape for the foreseeable future. The notice gave no end date.
            This historical announcement describes one carrier’s plans.
          </p>}
          {end >= '2024-03-07' && <p>
            <a href="https://www.imf.org/en/Blogs/Articles/2024/03/07/red-sea-attacks-disrupt-global-trade">IMF · 7 Mar 2024</a>
            {' '}reported that diversions around the Cape added 10 days or more to delivery times on average. Its analysis also uses PortWatch.
          </p>}
          <MapView active={index} />
          <p>Suez and Bab el-Mandeb are consecutive crossings. A vessel can appear at both.
            More Cape transits alone cannot identify diverted ships or tonnes delayed.</p>
        </>}
        {current.code === 'chokepoint2' && <p>
          <a href="https://www.freightwaves.com/news/panama-canal-new-capacity-cuts-put-us-ports-on-notice">FreightWaves · Nov 2023</a>
          {' '}reported the canal authority&apos;s drought schedule: reservation slots cut to 22 a day from 1 Dec 2023, with the draft held at 44 feet.
          Fewer slots limit vessels; the draft limit also cuts what each vessel carries, which transit counts do not show.
          {' '}<a href={stress('panama')}>Stress test this crossing</a>
        </p>}
        {current.code === 'chokepoint3' && <p>
          <a href="https://www.ungeneva.org/en/news-media/press-release/2023/07/operational-update-office-un-coordinator-black-sea-grain">UN · 15 Jul 2023</a>
          {' '}reported 32.8 million tonnes of grain and foodstuffs exported from three Ukrainian ports under the Black Sea Grain Initiative.
          Bosporus counts include every vessel in both directions, so they cannot isolate grain.
          {' '}<a href={stress('black-sea')}>Stress test Black Sea grain</a>
        </p>}
        {(current.code === 'chokepoint22' || current.code === 'chokepoint23') && <p>
          The Yucatan Channel and the Windward Passage are the western and eastern sea routes past Cuba.
          Counts include every vessel in both directions; they cannot show cargo bound for Cuba or vessels avoiding it.
        </p>}
        {redSea && <p><a href={stress('red-sea')}>Stress test the Red Sea</a></p>}
        <details open>
          <summary>Evidence · {current.name}</summary>
          <p><a href={current.source_url}>{current.source}</a> · {current.unit} · {current.health}</p>
          <p>Latest daily observation {current.latest?.date ?? 'unknown'} · Retrieved {current.fetched_at}</p>
          <p>Release {current.raw_id}</p>
          {!!current.reconstructions?.length && <p>Revised history · Later releases can change historical counts.
            These weeks do not establish what was known at the time.</p>}
          {current.reconstructions?.map(r => <p key={r.raw_id + r.start}>{r.start} – {r.end} · Retrieved {r.fetched_at} · {r.raw_id}</p>)}
          {rows.map(s => <p key={s.code}>{s.name} · Last complete week for this measure ends {
            days.find(d => amount(s, d, measure) !== null) ?? 'unavailable'
          }</p>)}
        </details>
      </aside>
    </div>
  </section>;
}
