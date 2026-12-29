'use client';

// Key measures: one card per priority intelligence requirement (PIR) of the
// region, coloured by its worst indicator, with the leading indicator's value.
// A card opens a table of all its indicators and the competing hypotheses.
// Thresholds and windows come from region.toml; the engine computes the values.
// INTSUM / SITREP open the engine's written product; a flagged area opens its own.
import { useEffect, useRef, useState } from 'react';
import { flaggedAreas } from '@/lib/areas';
import { useConflict } from '@/lib/conflicts/context';
import { useConflictFeed } from '@/lib/hooks';
import { apiUrl } from '@/lib/snapshot';

interface Indicator {
  id: string; name: string; status: string; count: number | null;
  metric?: string;
  window_h?: number; watch?: number; trigger?: number; z?: number | null;
  date?: string | null; band?: string; median?: number | null; n_prior?: number;
  window_days?: number; covered?: number; areas?: { area: string; count: number }[];
}
interface Hypothesis { id: string; text: string; inconsistent: string[] }
interface Pir { pir: string; question: string; status: 'answered' | 'open' | 'gap'; indicators: Indicator[]; hypotheses: Hypothesis[] }

const ORDER = ['triggered', 'watch', 'observed', 'inactive', 'gap'] as const;
type Worst = typeof ORDER[number];
const COLOR: Record<Worst, string> = { triggered: 'var(--red)', watch: 'var(--amber)', observed: 'var(--blue)', inactive: 'var(--green)', gap: 'var(--text-secondary)' };
const WORD: Record<Worst, string> = { triggered: 'Triggered', watch: 'Watch', observed: 'Observed', inactive: 'Inactive', gap: 'Collection gap' };

const of = (s: string): Worst => s === 'triggered' || s === 'watch' || s === 'observed' || s === 'inactive' ? s : 'gap';
const worst = (p: Pir): Worst => p.status === 'gap' && !p.indicators.some(i => of(i.status) !== 'gap')
  ? 'gap' : ORDER.find(w => p.indicators.some(i => of(i.status) === w)) ?? 'gap';

const areas = (i: Indicator) => i.areas?.length ? `: ${i.areas.slice(0, 3).map(a => `${a.area} ${a.count}`).join(', ')}` : '';

const value = (i: Indicator) => i.metric === 'unusual'
  ? `${i.count} oblasts unusual in ${i.window_h} h against ${i.covered} of ${i.window_days} days before${areas(i)}`
  : i.metric === 'gnss'
  ? `${i.count} cells ${i.band} on ${i.date ?? 'no day'} (gpsjam.org; descriptive, no threshold)`
  : i.metric === 'official'
  ? `${i.date ? `${i.count ?? 'not stated'} on ${i.date}` : 'no recent report'}, median ${i.median ?? 'n/a'} over ${i.n_prior} reports (a party's claim)`
  : i.window_h !== undefined
  ? `${i.count} in ${i.window_h} h (${i.metric === 'event_count' ? 'reporting count; no calibrated threshold' : `watch ${i.watch}, trigger ${i.trigger}`})${areas(i)}`
  : `${i.count} observed AIS crossings, z ${i.z ?? 'n/a'}`;

/** The headline: the worst indicator with a value, else the first. */
const lead = (p: Pir) => p.indicators.find(i => of(i.status) === worst(p) && i.count !== null) ?? p.indicators[0];

export default function KpiStrip() {
  const { key } = useConflict();
  const { data } = useConflictFeed<Pir[]>('/api/indicators', 60000);
  const [open, setOpen] = useState<string | null>(null);
  const [product, setProduct] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(null); setProduct(null); } };
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(null); };
    addEventListener('keydown', esc);
    addEventListener('mousedown', away);
    return () => { removeEventListener('keydown', esc); removeEventListener('mousedown', away); };
  }, []);

  const read = async (kind: 'intsum' | 'sitrep', area?: string) => {
    setProduct('Loading…');
    const a = area ? `&area=${encodeURIComponent(area)}` : '';
    try {
      const res = await fetch(apiUrl(`/api/products?conflict=${key}&kind=${kind}${a}`), { cache: 'no-store' });
      setProduct((await res.json())?.text ?? 'No product: the engine did not answer.');
    } catch {
      setProduct('No product: the engine did not answer.');
    }
  };

  if (!data?.length) return <div className="px-4 py-2 text-[11px] text-[var(--text-secondary)]">No indicator board for this region in this snapshot.</div>;
  const pir = data.find(p => p.pir === open);

  return (
    <div ref={box} className="relative flex items-stretch gap-2 px-3 py-1.5 overflow-x-auto">
      {data.map(p => {
        const w = worst(p);
        const i = lead(p);
        return (
          <button key={p.pir} onClick={() => setOpen(open === p.pir ? null : p.pir)} aria-expanded={open === p.pir} aria-haspopup="dialog"
            className={`text-left shrink-0 w-56 px-2.5 py-1 rounded border-l-2 bg-[var(--bg-panel)] hover:bg-[var(--bg-panel-header)] ${open === p.pir ? 'ring-1 ring-[var(--cyan)]' : ''}`}
            style={{ borderLeftColor: COLOR[w] }}>
            <div className="flex items-baseline gap-2 text-[11px]">
              <span className="num text-[var(--text-secondary)]">{p.pir}</span>
              <span style={{ color: COLOR[w] }}>{WORD[w]}</span>
              {i?.count !== null && i?.count !== undefined && <span className="ml-auto num text-[13px] text-[var(--text-primary)]">{i.count}{i.window_h ? <span className="text-[11px] text-[var(--text-secondary)]"> / {i.window_h} h</span> : null}</span>}
            </div>
            <div className="text-[11px] leading-tight text-[var(--text-primary)] line-clamp-2" title={p.question}>{p.question}</div>
          </button>
        );
      })}
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {flaggedAreas(data).map(a => (
          <button key={a} onClick={() => read('intsum', a)} title={`INTSUM of ${a}`} className="px-2 py-1 text-[11px] rounded border border-[var(--border-color)]">{a}</button>
        ))}
        {(['intsum', 'sitrep'] as const).map(k => (
          <button key={k} onClick={() => read(k)} className="px-2 py-1 text-[11px] rounded border border-[var(--border-color)] text-[var(--cyan)]">{k.toUpperCase()}</button>
        ))}
      </div>
      {pir && (
        <div role="dialog" aria-label={`${pir.pir} indicators`} className="fixed left-3 right-3 sm:left-auto sm:right-auto sm:absolute sm:top-full sm:left-3 z-[1500] mt-1 w-auto sm:w-[40rem] max-h-[60vh] overflow-auto panel p-3 text-[11px] shadow-2xl">
          <div className="flex gap-2 mb-2">
            <span className="text-[13px] text-[var(--text-primary)]">{pir.question}</span>
            <button onClick={() => setOpen(null)} className="ml-auto text-[var(--text-secondary)]" aria-label="Close">✕</button>
          </div>
          <table className="w-full">
            <thead className="text-left text-[var(--text-secondary)]"><tr><th className="font-normal pr-2">Indicator</th><th className="font-normal pr-2">Value against thresholds</th><th className="font-normal">Status</th></tr></thead>
            <tbody>
              {pir.indicators.map(i => (
                <tr key={i.id} className="border-t border-[var(--border-color)] align-top">
                  <td className="py-1 pr-2"><span className="num text-[var(--text-secondary)]">{i.id}</span> {i.name}</td>
                  <td className="py-1 pr-2">{value(i)}</td>
                  <td className="py-1" style={{ color: COLOR[of(i.status)] }}>{i.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!!pir.hypotheses.length && (
            <div className="mt-3">
              <div className="text-[var(--text-secondary)] mb-1">Competing hypotheses, fewest inconsistent indicators first</div>
              {pir.hypotheses.map(h => <div key={h.id}><span className="num">{h.inconsistent.length}</span> inconsistent · {h.text}</div>)}
            </div>
          )}
        </div>
      )}
      {product !== null && (
        <div className="fixed inset-0 z-[2000] bg-black/70 flex items-center justify-center" onClick={() => setProduct(null)}>
          <pre role="dialog" className="panel max-w-3xl max-h-[80vh] overflow-auto p-4 text-[12px] whitespace-pre-wrap text-[var(--text-primary)]" onClick={e => e.stopPropagation()}>
            {product}
          </pre>
        </div>
      )}
    </div>
  );
}
