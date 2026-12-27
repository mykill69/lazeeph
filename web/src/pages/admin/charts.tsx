import { useState } from 'react'

export const money = (n: number) => `₱${Math.round(n).toLocaleString()}`
export const BAR = '#34D399' // one hue for magnitude; passes contrast on the console surface

type Row = { key: string; label: string } & Record<string, number | string>
export type Metric = { k: string; label: string; money?: boolean }

/**
 * Single-series bar chart for the console: one measure at a time (switch with the tabs, never two axes),
 * hover tooltip, recessive grid, and a table view of every measure.
 */
export function BarChart({ title, series, metrics, extra }: { title: string; series: Row[]; metrics: Metric[]; extra?: (r: Row) => string }) {
  const [mk, setMk] = useState(metrics[0].k)
  const [hover, setHover] = useState<number | null>(null)
  const [asTable, setAsTable] = useState(false)
  const m = metrics.find((x) => x.k === mk) ?? metrics[0]
  const val = (r: Row) => Number(r[m.k] ?? 0)
  const fmt = (v: number, mm: Metric = m) => (mm.money ? money(v) : v.toLocaleString())
  const nice = niceMax(Math.max(1, ...series.map(val)))
  const H = 170, W = 640, L = 46, bw = (W - L) / Math.max(1, series.length), gap = Math.min(6, bw * 0.25)
  const labelEvery = Math.ceil(series.length / 8)
  const tick = (t: number) => (m.money ? (t >= 1000 ? `₱${+(t / 1000).toFixed(1)}k` : `₱${Math.round(t)}`) : t >= 1000 ? `${+(t / 1000).toFixed(1)}k` : String(Math.round(t)))
  return (
    <section className="c-panel p-4" aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-white">{m.label} <span className="font-normal text-console-mute">· {title}</span></h2>
        <div className="flex flex-wrap items-center gap-1">
          {metrics.length > 1 && metrics.map((x) => <button key={x.k} className={`c-tab ${mk === x.k ? 'c-tab-on' : ''}`} onClick={() => setMk(x.k)}>{x.label}</button>)}
          <button className="ml-2 text-xs text-console-link hover:underline" onClick={() => setAsTable((t) => !t)}>{asTable ? 'Chart' : 'Table'}</button>
        </div>
      </div>
      {asTable ? (
        <div className="mt-3 max-h-[260px] overflow-auto">
          <table className="w-full text-sm"><thead><tr className="text-xs text-console-mute"><th className="py-1 text-left font-medium">Period</th>{metrics.map((x) => <th key={x.k} className="text-right font-medium">{x.label}</th>)}</tr></thead>
            <tbody>{series.map((r) => <tr key={r.key} className="border-t border-console-line"><td className="py-1.5">{r.label}</td>{metrics.map((x) => <td key={x.k} className="text-right tabular-nums">{fmt(Number(r[x.k] ?? 0), x)}</td>)}</tr>)}</tbody></table>
        </div>
      ) : (
        <div className="relative mt-3">
          <svg viewBox={`0 0 ${W} ${H + 22}`} className="w-full" role="img" aria-label={`${m.label} per period, bar chart`} onMouseLeave={() => setHover(null)}>
            {[0, 0.5, 1].map((t) => {
              const y = H - t * (H - 8)
              return <g key={t}><line x1={L} x2={W} y1={y} y2={y} stroke="#382B22" strokeDasharray={t === 0 ? undefined : '3 4'} /><text x={L - 6} y={y + 3} textAnchor="end" fontSize="10" fill="#A8988B">{tick(t * nice)}</text></g>
            })}
            {series.map((r, i) => {
              const h = (val(r) / nice) * (H - 8)
              const x = L + i * bw + gap / 2, w = Math.max(1, bw - gap)
              return (
                <g key={r.key} onMouseEnter={() => setHover(i)}>
                  <rect x={L + i * bw} y={0} width={bw} height={H} fill="transparent" />
                  {h > 0 && <path d={roundTop(x, H - h, w, h, Math.min(4, w / 2))} fill={BAR} opacity={hover == null || hover === i ? 1 : 0.4} />}
                  {i % labelEvery === 0 && <text x={x + w / 2} y={H + 15} textAnchor="middle" fontSize="10" fill="#A8988B">{String(r.label).replace('Wk of ', '')}</text>}
                </g>
              )
            })}
          </svg>
          {hover != null && series[hover] && (
            <div className="pointer-events-none absolute top-0 rounded-lg border border-console-line bg-console-bg px-2.5 py-1.5 text-xs text-white shadow-xl"
              style={{ left: `${Math.min(72, Math.max(6, ((L + (hover + 0.5) * bw) / W) * 100))}%` }}>
              <p className="font-semibold">{series[hover].label}</p>
              <p className="tabular-nums">{m.label}: {fmt(val(series[hover]))}</p>
              {extra && <p className="tabular-nums text-console-mute">{extra(series[hover])}</p>}
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function niceMax(v: number) { const p = 10 ** Math.floor(Math.log10(v)); return Math.ceil(v / p) * p }
/** Bar with a rounded top, square at the baseline. */
function roundTop(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, h)
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`
}

/** Change against the previous equal-length period. */
export function Delta({ now, before }: { now: number; before: number }) {
  if (!(before > 0)) return null
  const pct = Math.round(((now - before) / before) * 100)
  return <span className={`font-semibold ${pct >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>{pct >= 0 ? '▲' : '▼'} {Math.abs(pct)}%</span>
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const day = (y: number, m: number, d: number) => new Date(y, m, d)
export const PRESETS: { k: string; label: string; range: () => [string, string] }[] = [
  { k: 'today', label: 'Today', range: () => [iso(new Date()), iso(new Date())] },
  { k: '7d', label: '7 days', range: () => { const t = new Date(); return [iso(day(t.getFullYear(), t.getMonth(), t.getDate() - 6)), iso(t)] } },
  { k: '30d', label: '30 days', range: () => { const t = new Date(); return [iso(day(t.getFullYear(), t.getMonth(), t.getDate() - 29)), iso(t)] } },
  { k: 'month', label: 'This month', range: () => { const t = new Date(); return [iso(day(t.getFullYear(), t.getMonth(), 1)), iso(t)] } },
  { k: 'last', label: 'Last month', range: () => { const t = new Date(); return [iso(day(t.getFullYear(), t.getMonth() - 1, 1)), iso(day(t.getFullYear(), t.getMonth(), 0))] } },
  { k: '12m', label: '12 months', range: () => { const t = new Date(); return [iso(day(t.getFullYear() - 1, t.getMonth(), t.getDate() + 1)), iso(t)] } },
]

export type By = 'auto' | 'day' | 'week' | 'month'
/** Date range presets + Daily/Weekly/Monthly, one row. */
export function RangeBar({ preset, setPreset, by, setBy, children, from, to }: { preset: string; setPreset: (k: string) => void; by: By; setBy: (b: By) => void; children?: React.ReactNode; from: string; to: string }) {
  return (
    <div className="mb-5 flex flex-wrap items-center gap-2">
      <div className="flex flex-wrap gap-1 rounded-xl border border-console-line p-1" role="group" aria-label="Date range">
        {PRESETS.map((p) => <button key={p.k} className={`c-tab ${preset === p.k ? 'c-tab-on' : ''}`} onClick={() => setPreset(p.k)}>{p.label}</button>)}
      </div>
      <div className="flex gap-1 rounded-xl border border-console-line p-1" role="group" aria-label="Group by">
        {(['auto', 'day', 'week', 'month'] as const).map((b) => <button key={b} className={`c-tab ${by === b ? 'c-tab-on' : ''}`} onClick={() => setBy(b)}>{{ auto: 'Auto', day: 'Daily', week: 'Weekly', month: 'Monthly' }[b]}</button>)}
      </div>
      {children}
      <span className="ml-auto text-xs text-console-mute tabular-nums">{from} to {to}</span>
    </div>
  )
}
