'use client';

import { useMemo, useState } from 'react';
import { weekly, MODEL_VERSION, type Result } from '@/lib/stress.ts';
import { defaults, fields, scenarios, exported, imported, sensitivity, type Assumptions, type Response } from '@/lib/scenario.ts';
import { SNAPSHOT } from '@/lib/snapshot';
import '../corridor/corridor.css';

const strategies = [
  ['none', 'No disruption'],
  ['wait', 'Wait for the crossing'],
  ['divert', 'Divert via the Cape'],
  ['substitute', 'Wait, plus substitute supplier'],
] as const;
type Draft = Record<keyof Assumptions, string>;
const named = Object.fromEntries(strategies) as Record<string, string>;
const order = (groups: Response[][]) => groups.map(g => g.map(r => named[r]).join(' = ')).join(' > ');

const toDraft = (a: Assumptions) =>
  Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v === null ? '' : String(v)])) as Draft;
const fmt = (n: number | null) => n === null ? '–' : (Math.round(n * 10) / 10).toLocaleString('en');

function parse(draft: Draft): Assumptions | string {
  const out = { ...defaults };
  for (const { items } of fields) for (const f of items) {
    const text = draft[f.key].trim();
    if (text === '' && f.optional) { (out as Record<string, number | null>)[f.key] = null; continue; }
    const v = Number(text);
    if (text === '' || !Number.isFinite(v)) return `${f.label} needs a number`;
    (out as Record<string, number | null>)[f.key] = v;
  }
  if (!Number.isInteger(out.horizon) || out.horizon < 1 || out.horizon > 730) return 'Horizon must be a whole number of days from 1 to 730';
  if (out.retainedPct < 0 || out.retainedPct > 100) return 'Capacity retained must be between 0 and 100%';
  if (out.redSeaShare < 0 || out.redSeaShare > 100) return 'Cargo booked via the Red Sea must be between 0 and 100%';
  return out;
}

function service(r: Result) {
  if (r.shortageSuppressed) return 'Not shown · ' + r.shortageSuppressed.toLowerCase();
  if (!r.interrupted) return 'Not interrupted';
  return r.serviceResumes === null ? 'Beyond the horizon' : 'Day ' + r.serviceResumes;
}

export default function ScenarioPanel() {
  const [draft, setDraft] = useState<Draft>(() => toDraft(defaults));
  const [shown, setShown] = useState<'unmet' | 'stock'>('unmet');
  const [note, setNote] = useState('');
  const [spread, setSpread] = useState('50');
  const release = SNAPSHOT || null;
  const parsed = useMemo(() => parse(draft), [draft]);
  const outcome = useMemo(() => {
    if (typeof parsed === 'string') return parsed;
    try { return scenarios(parsed, release); } catch (e) { return (e as Error).message; }
  }, [parsed, release]);
  const a = typeof parsed === 'string' ? null : parsed;
  const spreadPct = Number(spread);
  const range = useMemo(() => {
    if (!a || typeof outcome === 'string' || !(spreadPct >= 0 && spreadPct <= 100) || spread.trim() === '') return null;
    try { return sensitivity(a, spreadPct, release); } catch { return null; }
  }, [a, outcome, spread, spreadPct, release]);

  const save = () => {
    if (!a) return;
    const blob = new Blob([JSON.stringify(exported(a, release), null, 2)], { type: 'application/json' });
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `stress-scenario-${MODEL_VERSION}.json` });
    link.click();
    URL.revokeObjectURL(link.href);
  };
  const load = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      setDraft(toDraft(imported(text)));
      const model = JSON.parse(text).model;
      setNote(model === MODEL_VERSION ? 'Loaded ' + file.name : `Loaded ${file.name}, saved with ${model ?? 'an unknown model'}; results use ${MODEL_VERSION}.`);
    } catch (e) { setNote('Could not load ' + file.name + ': ' + (e as Error).message); }
  };

  const weeks = typeof outcome === 'string' ? [] : strategies.map(([k]) => weekly(outcome[k].days));
  const peak = Math.max(1, ...weeks.flat().map(w => w[shown] ?? 0));

  return <section className="corridor" aria-label="Stress test">
    <h3>Stress test · Red Sea crossing, one commodity, one destination</h3>
    <p className="corridor-finding">Invented quantities. This explores how waiting, diverting or a second supplier play out under the assumptions below. It is not a forecast and does not use observed vessel counts as capacity.</p>

    <form className="scenario-form" onSubmit={e => e.preventDefault()}>
      {fields.map(({ group, items }) => <fieldset key={group}>
        <legend>{group}</legend>
        {items.map(f => <label key={f.key}>
          <span>{f.label} <small>({f.unit})</small></span>
          <input type="number" inputMode="decimal" min={0} step="any" value={draft[f.key]}
            placeholder={f.optional ? 'Unknown' : ''}
            onChange={e => setDraft({ ...draft, [f.key]: e.target.value })} />
          <small>{f.source ? <a href={f.source.url}>{f.source.text}</a> : 'Scenario label' + (f.optional ? ' · blank means unknown' : '')}</small>
        </label>)}
      </fieldset>)}
    </form>
    <div className="flex flex-wrap gap-2 my-3 items-center">
      <button onClick={() => { setDraft(toDraft(defaults)); setNote('Defaults restored'); }}>Restore defaults</button>
      <button onClick={save} disabled={!a}>Export assumptions</button>
      <label className="scenario-file">Load assumptions
        <input type="file" accept="application/json,.json" onChange={e => { load(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
      <span role="status">{note}</span>
    </div>
    <p>Model {MODEL_VERSION} · Input release {release ?? 'none (local)'} · Days count from the start of the scenario.</p>

    {typeof outcome === 'string' ? <p role="alert">{outcome}</p> : <>
      <div className="scenario-scroll" tabIndex={0} aria-label="Outcomes table, scrolls sideways"><table className="corridor-table scenario-table">
        <caption>Outcomes by day {a!.horizon}</caption>
        <thead><tr><th scope="col">Response</th><td>Delivered (t)</td><td>Late (t)</td><td>Median delay (days)</td>
          <td>First unmet day</td><td>Unmet demand (t)</td><td>Normal service resumes</td><td>Still in transit or waiting (t)</td></tr></thead>
        <tbody>{strategies.map(([k, label]) => {
          const r = outcome[k];
          return <tr key={k}>
            <th scope="row">{label}</th>
            <td>{fmt(r.delivered)}</td><td>{fmt(r.lateTonnes)}</td><td>{fmt(r.medianDelay)}</td>
            <td>{r.shortageSuppressed ? '–' : r.firstUnmetDay === null ? 'None' : 'Day ' + r.firstUnmetDay}</td>
            <td>{fmt(r.cumulativeUnmet)}</td><td>{service(r)}</td><td>{fmt(r.inTransit + r.queued)}</td>
          </tr>;
        })}</tbody>
      </table></div>
      <p>Late means arriving after the date the original route would have delivered it; late cargo is not lost.
        Normal service means demand met on {a!.serviceWindow} consecutive days after the first shortfall.</p>

      <div className="flex flex-wrap gap-3 mt-4 items-end">
        <h3>Week by week</h3>
        <label>Show
          <select value={shown} onChange={e => setShown(e.target.value as 'unmet' | 'stock')}>
            <option value="unmet">Unmet demand in the week (t)</option>
            <option value="stock">Stock at the end of the week (t)</option>
          </select>
        </label>
      </div>
      {weeks[0].every(w => w[shown] === null)
        ? <p>{outcome.wait.shortageSuppressed}: weekly {shown === 'unmet' ? 'shortfalls' : 'stock'} are not shown.</p>
        : <div className="scenario-scroll" tabIndex={0} aria-label="Weekly table, scrolls sideways"><table className="corridor-table scenario-weeks">
          <thead><tr><th scope="col">Week</th>{strategies.map(([k, label]) => <td key={k}>{label}</td>)}</tr></thead>
          <tbody>{weeks[0].map((w, i) => <tr key={w.week}>
            <th scope="row">{w.week} <small>days {i * 7}–{Math.min(i * 7 + 6, a!.horizon - 1)}</small></th>
            {weeks.map((rows, j) => {
              const v = rows[i][shown];
              return <td key={j}>{fmt(v)}
                <span className="scenario-bar" style={{ width: 100 * (v ?? 0) / peak + '%' }} /></td>;
            })}
          </tr>)}</tbody>
        </table></div>}
      <p>Bars share one scale, 0 to {fmt(peak)} t.</p>
    </>}

    {range && <>
      <div className="flex flex-wrap gap-3 mt-6 items-end">
        <h3>Does the ranking hold?</h3>
        <label>Low and high are central minus and plus <small>(%)</small>
          <input className="scenario-spread" type="number" min={0} max={100} step="any" value={spread} onChange={e => setSpread(e.target.value)} />
        </label>
      </div>
      <p>With every assumption central: <strong>{order(range.central)}</strong>. Ranked by {range.basis}; equal outcomes share a place.
        Each row changes one assumption and keeps the rest central. Day counts are rounded and the booking share stops at 100%.
        No probability is attached to the low or high values.</p>
      <div className="scenario-scroll" tabIndex={0} aria-label="Ranking table, scrolls sideways"><table className="corridor-table scenario-table">
        <thead><tr><th scope="col">Assumption</th><td>Value</td><td style={{ textAlign: 'left' }}>Best first</td>
          {strategies.slice(1).map(([k, label]) => <td key={k}>{label}: unmet (t)</td>)}</tr></thead>
        <tbody>{range.rows.filter(r => r.level !== 'central').map(r => <tr key={r.key + r.level}>
          <th scope="row">{r.label} · {r.level}</th>
          <td>{r.value === null ? 'Unknown' : fmt(r.value)}</td>
          <td style={{ textAlign: 'left' }}>{r.changed ? <strong>Changes: {order(r.order)}</strong> : 'Same order'}</td>
          {strategies.slice(1).map(([k]) => <td key={k}>{fmt(r.unmet[k as Response])}</td>)}
        </tr>)}</tbody>
      </table></div>
      {range.rows.some(r => r.changed) || <p>No single change in this range alters the order.</p>}
    </>}

    <details>
      <summary>How the model works</summary>
      <p>Each day cargo ready to ship is dispatched up to the capacity of every leg it uses, then arrivals and substitute supply are added to stock, then demand is met from stock.
        Suez and Bab el-Mandeb are consecutive legs of one route, so a tonne uses both and is counted once.
        Diversion moves cargo that would be ready before the crossing fully recovers onto the Cape route; it is never copied.
        When stock or demand is unknown, shortage dates are not shown.</p>
      <p><a href="https://github.com/symonyeal/Open-Source-Watch/blob/main/docs/DATA-CONTEXT.md">Model notes and tests</a></p>
    </details>
  </section>;
}
